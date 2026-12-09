import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { campaignHtml } from "@/lib/email";
import { parseBody } from "@/lib/email-blocks";
import {
  knockoutResultsPlan,
  type KnockoutNightNumber,
} from "@/lib/knockout-results-data";
import type { KnockoutOutcome } from "@/lib/knockout-results-email";
import { AdminPage, Panel } from "../../Chrome";
import { SendKnockoutResults } from "../SendKnockoutResults";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Knockout letters", robots: { index: false } };

/**
 * Every letter for a knockout night, before any of them is sent.
 *
 * Four different pieces of news go out of one night, and two of them end
 * somebody's competition. Thirty emails is too many to read as thirty pages
 * and far too consequential to check by sampling, so the page opens one of
 * each kind by default and lists everybody with the outcome their letter
 * carries. Any name opens their own copy, rendered by the same function that
 * would send it.
 *
 * Read live on every visit. A call corrected after publishing has to reach the
 * letters without anyone remembering to come back here.
 */

const NIGHTS: { key: KnockoutNightNumber; label: string }[] = [
  { key: 1, label: "Knockout Round One" },
  { key: 2, label: "Knockout Round Two" },
];

const OUTCOME_LABEL: Record<KnockoutOutcome, string> = {
  through: "Won the match",
  saved: "Saved",
  out: "Knocked out",
  no_show: "Did not show",
};

const OUTCOME_TONE: Record<KnockoutOutcome, string> = {
  through: "text-acid",
  saved: "text-gold",
  out: "text-bone-dim",
  no_show: "text-haze",
};

const ORDER: KnockoutOutcome[] = ["through", "saved", "out", "no_show"];

const here = (night: KnockoutNightNumber, dj?: string) =>
  `/admin/knockouts/results?night=${night}${dj ? `&dj=${encodeURIComponent(dj)}` : ""}`;

export default async function KnockoutResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin");

  const params = await searchParams;
  const night = (Number(params.night) === 2 ? 2 : 1) as KnockoutNightNumber;
  const wanted = typeof params.dj === "string" ? params.dj : null;

  // Banners are drawn by this server, so the preview has to fetch them from it
  // rather than from whatever is deployed to production.
  const head = await headers();
  const host = head.get("host") ?? "localhost:3000";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;

  let plan: Awaited<ReturnType<typeof knockoutResultsPlan>> | null = null;
  let problem: string | null = null;
  try {
    plan = await knockoutResultsPlan(night);
  } catch (error) {
    problem = error instanceof Error ? error.message : "Could not build the letters.";
  }

  if (!plan) {
    return (
      <AdminPage eyebrow="After the night" title="Knockout letters" width="max-w-4xl">
        <Panel>
          <p className="text-sm text-gold">{problem}</p>
        </Panel>
      </AdminPage>
    );
  }

  /*
   * One of each kind, by default.
   *
   * The four letters are genuinely different documents, and the only way to
   * know they all read right is to read all four. Checking the rest is a
   * matter of checking which bucket a name landed in, which the list does at a
   * glance.
   */
  const shown = wanted
    ? plan.letters.filter((l) => l.slug === wanted)
    : ORDER.map((o) => plan.letters.find((l) => l.outcome === o)).filter(
        (l): l is (typeof plan.letters)[number] => Boolean(l),
      );

  const waiting = plan.letters.filter(
    (l) => l.to && !plan.alreadySent.has(l.to.trim().toLowerCase()),
  ).length;

  const blocked = !plan.published
    ? "This night is not published yet, so the letters would point at a bracket that does not show these results."
    : null;

  const sorted = [...plan.letters].sort(
    (a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome),
  );

  return (
    <AdminPage
      eyebrow="After the night"
      title="Knockout letters"
      width="max-w-4xl"
      intro="Four different letters come out of one night. Read one of each before sending, because two of them tell somebody their run is over."
    >
      <Panel>
        <div className="flex flex-wrap gap-2">
          {NIGHTS.map((n) => (
            <Link
              key={n.key}
              href={here(n.key)}
              className={`rounded-full border px-4 py-2 text-sm font-medium ${
                n.key === night
                  ? "border-haze bg-haze/10 text-haze"
                  : "border-bone/20 text-bone-dim hover:border-bone/40"
              }`}
            >
              {n.label}
            </Link>
          ))}
          <Link
            href="/admin/knockouts"
            className="rounded-full border border-bone/20 px-4 py-2 text-sm text-bone-dim hover:border-bone/40 font-medium"
          >
            Back to the match sheet
          </Link>
        </div>
      </Panel>

      {plan.uncalled ? (
        <Panel>
          <p className="text-sm text-bone-dim">
            No match has been called for {plan.label} yet. Call them on the match
            sheet and this fills in.
          </p>
        </Panel>
      ) : (
        <>
          <Panel title="What is about to go out">
            <div className="flex flex-wrap gap-x-10 gap-y-4">
              {ORDER.map((o) => (
                <Stat
                  key={o}
                  label={OUTCOME_LABEL[o]}
                  value={plan.counts[o]}
                  tone={OUTCOME_TONE[o]}
                />
              ))}
              <Stat label="Waiting to send" value={waiting} tone="text-acid" />
            </div>

            <div className="mt-6 space-y-2 border-t border-bone/10 pt-4 text-sm text-bone-dim">
              <p>
                Winners and the saved are both told that the other knockout night
                is not theirs to attend, and both are given the date they are
                required. The two ending letters thank them for their time and
                say we hope to see them back, and neither invites anybody back
                to play. No letter carries a scoreline: the totals are on the
                bracket.
              </p>
              {plan.missing.length > 0 ? (
                <p className="text-gold">
                  No address, so no letter: {plan.missing.join(", ")}.
                </p>
              ) : (
                <p>Every competitor has an address on file.</p>
              )}
              {plan.published ? (
                <p>
                  The night is published, so the bracket these letters point at
                  is showing these results.
                </p>
              ) : (
                <p className="text-gold">
                  This night is not published. The letters point at a bracket
                  that would not match what they say.
                </p>
              )}
            </div>
          </Panel>

          {shown.map((open) => (
            <Panel
              key={open.slug}
              title={
                wanted
                  ? `${open.stageName}'s letter`
                  : `${OUTCOME_LABEL[open.outcome]} · what it looks like`
              }
              hint={`As it goes to ${open.stageName}${open.to ? ` · ${open.to}` : " · no address"}`}
            >
              <p className="text-sm text-bone-dim font-medium">
                Subject
              </p>
              <p className="mt-1 text-sm text-bone">{open.subject}</p>
              <p className="mt-4 text-sm text-bone-dim font-medium">
                Preview line
              </p>
              <p className="mt-1 text-sm text-bone-dim">{open.preheader}</p>

              <iframe
                title={`${open.stageName} letter`}
                srcDoc={campaignHtml({
                  subject: open.subject,
                  preheader: open.preheader,
                  blocks: parseBody(open.paragraphs.join("\n\n")),
                  cta: open.cta,
                  banner: open.banner,
                  photo: open.photo,
                  origin,
                })}
                className="mt-5 h-[1200px] w-full rounded-xl border border-bone/10 bg-black"
              />

              {wanted && (
                <Link
                  href={here(night)}
                  className="mt-4 inline-block text-sm text-bone-dim hover:text-gold font-medium"
                >
                  ← Back to the list
                </Link>
              )}
            </Panel>
          ))}

          <Panel
            title="Everybody who played"
            hint={`${plan.letters.length} letters, grouped by what they say`}
          >
            <ol className="grid gap-x-8 sm:grid-cols-2">
              {sorted.map((letter) => {
                const active = letter.slug === wanted;
                const done =
                  letter.to && plan.alreadySent.has(letter.to.trim().toLowerCase());
                return (
                  <li
                    key={letter.slug}
                    className="border-b border-bone/[0.07] last:border-0"
                  >
                    <Link
                      href={here(night, letter.slug)}
                      className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 ${
                        active ? "text-gold" : "text-bone hover:text-gold"
                      }`}
                    >
                      <span
                        className={`text-sm font-medium ${OUTCOME_TONE[letter.outcome]}`}
                      >
                        {OUTCOME_LABEL[letter.outcome]}
                      </span>
                      <span className="text-sm">{letter.stageName}</span>
                      <span className="ml-auto text-sm text-bone-dim font-medium">
                        {!letter.to ? "no address" : done ? "sent" : letter.summary}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </Panel>

          <Panel title="Send them">
            <SendKnockoutResults
              night={night}
              label={plan.label}
              waiting={waiting}
              blocked={blocked}
            />
          </Panel>
        </>
      )}
    </AdminPage>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div>
      <p className={`font-display text-3xl font-extrabold leading-none ${tone}`}>
        {value}
      </p>
      <p className="mt-1 text-sm text-bone-dim font-medium">
        {label}
      </p>
    </div>
  );
}
