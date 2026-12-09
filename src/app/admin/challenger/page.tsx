import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { ownerOnly } from "../OwnerOnly";
import { isSupabaseConfigured } from "@/lib/data";
import {
  boundaryTies,
  groupCounts,
  type ChallengerGroup,
} from "@/lib/challenger-groups";
import { challengerPlan } from "@/lib/challenger-data";
import { campaignHtml } from "@/lib/email";
import { parseBody } from "@/lib/email-blocks";
import { AdminPage, Panel } from "../Chrome";
import { ResultsView } from "./ResultsView";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = {
  title: "Challenger rounds",
  robots: { index: false },
};

/**
 * Every challenger letter, before any of them is sent.
 *
 * Sixty-six emails is too many to read as sixty-six pages, and too important
 * to check by sampling: the whole risk in this send is one competitor being
 * told the wrong Wednesday. So the roster is the page — every name, their
 * group, their placing and whether they have an address — and any one of them
 * opens their own letter, rendered by the same function that would send it.
 *
 * Read live on every visit. The groups follow the standings and the standings
 * can still move.
 */

const GROUPS: {
  key: ChallengerGroup;
  label: string;
  when: string;
  accent: string;
}[] = [
  {
    key: "night1",
    label: "Challenger Week 1",
    when: "Top five of each week",
    accent: "text-haze",
  },
  {
    key: "night2",
    label: "Challenger Week 2",
    when: "Sixth through tenth of each week",
    accent: "text-gold",
  },
  {
    key: "bracket",
    label: "Straight to the knockouts",
    when: "Eleventh and below, seeded on votes",
    accent: "text-acid",
  },
];

export default async function ChallengerPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/challenger", "Challenger letters");
  if (blocked) return blocked;

  const [params, plan, head] = await Promise.all([
    searchParams,
    challengerPlan(),
    headers(),
  ]);

  const host = head.get("host") ?? "localhost:3000";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;

  /*
   * Two halves of the same job, on one page.
   *
   * Before a night: who is on it, and the letter telling them so. After it:
   * what they scored, and the letter telling them that. They are the same
   * twenty people and the same act of checking every letter before it goes,
   * so they are one screen with a switch rather than two places to remember.
   */
  const results = params.view === "results";

  const counts = groupCounts(plan.assigned);
  const ties = boundaryTies(plan.assigned);

  const wanted = typeof params.dj === "string" ? params.dj : null;

  /*
   * All three by default, one when a name is picked.
   *
   * The page opened on a roster of sixty-six names and nothing else, so the
   * only way to read a letter was to guess that a name was a link — and
   * whichever one you clicked, you saw one of the three. There are only three
   * letters; show all three, and let a name open that competitor's own copy
   * when somebody wants to check a specific placing.
   *
   * Preferring a competitor who has a photograph, since that is what 65 of the
   * 66 will actually receive.
   */
  const shown = wanted
    ? plan.letters.filter((l) => l.slug === wanted)
    : (["night1", "night2", "bracket"] as const)
        .map(
          (g) =>
            plan.letters.find((l) => l.group === g && l.photo) ??
            plan.letters.find((l) => l.group === g),
        )
        .filter((l): l is (typeof plan.letters)[number] => Boolean(l));

  return (
    <AdminPage
      title="Every letter, before it sends"
      intro={
        results
          ? "Each competitor’s own scores, and a link to the public board. Click any name to read that person’s copy. Nothing sends until you press the button at the bottom."
          : "The three letters in full, then every competitor grouped by the night they are on. Click any name to read that person’s own copy with their placing in it. Nothing in this half sends anything."
      }
    >
      <Panel>
        <div className="flex flex-wrap gap-2">
          {[
            {
              href: "/admin/challenger",
              label: "Before the night",
              on: !results,
            },
            {
              href: "/admin/challenger?view=results",
              label: "Results letters",
              on: results,
            },
          ].map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className={`rounded-full border px-4 py-2 text-sm font-medium ${
                t.on
                  ? "border-acid bg-acid/10 text-acid"
                  : "border-bone/20 text-bone-dim hover:border-bone/40"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>
      </Panel>

      {results && (
        <ResultsView
          night={params.night === "2" ? 2 : 1}
          wanted={wanted}
          origin={origin}
        />
      )}

      {!results && !plan.ready && (
        <Panel>
          <p className="text-sm text-gold">
            The calendar needs the two Challenger Nights and the first knockout
            night before the letters can name dates. Found{" "}
            {plan.ctx ? "them" : "fewer than three rounds"}.
          </p>
        </Panel>
      )}

      {!results && (
        <Panel title="The split">
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            {GROUPS.map((g) => (
              <div key={g.key}>
                <p className="text-sm text-bone-dim font-medium">
                  {g.label}
                </p>
                <p
                  className={`font-display text-[2.4rem] font-extrabold leading-none ${g.accent}`}
                >
                  {counts[g.key]}
                </p>
                <p className="mt-1 text-sm text-bone-dim">{g.when}</p>
              </div>
            ))}
          </div>

          <div className="mt-6 space-y-2 border-t border-bone/10 pt-4 text-sm text-bone-dim">
            {plan.missing.length > 0 ? (
              <p className="text-gold">
                No address, so no letter: {plan.missing.join(", ")}.
              </p>
            ) : (
              <p>Every competitor has an address on file.</p>
            )}

            {ties.length > 0 ? (
              <div className="text-gold">
                <p>
                  A tie sits on a group boundary, so that night has one more set
                  than planned. Worth a decision before the room is booked:
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {ties.map((t) => (
                    <li key={`${t.weekLabel}-${t.at}`}>
                      {t.weekLabel}, level at {t.at}: {t.names.join(" and ")}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>No ties on a group boundary. Every placing is unambiguous.</p>
            )}

            {plan.ctx && !plan.ctx.advancement && (
              <p className="text-gold">
                No advancement rule set, so no letter claims one. They describe
                the night and stop there.
              </p>
            )}
          </div>
        </Panel>
      )}

      {!results &&
        shown.map((open) => (
          <Panel
            key={open.slug}
            title={
              wanted
                ? `${open.stageName}'s letter`
                : open.group === "night1"
                  ? "Challenger Week 1 · what all 20 get"
                  : open.group === "night2"
                    ? "Challenger Week 2 · what all 20 get"
                    : "Straight to the knockouts · what all 26 get"
            }
            hint={`As it goes to ${open.stageName}${open.to ? ` · ${open.to}` : ""}`}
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
                href="/admin/challenger"
                className="mt-4 inline-block text-sm text-bone-dim hover:text-gold font-medium"
              >
                ← Back to all three
              </Link>
            )}
          </Panel>
        ))}

      {!results &&
        GROUPS.map((g) => {
          const rows = plan.letters.filter((l) => l.group === g.key);
          if (rows.length === 0) return null;
          return (
            <Panel
              key={g.key}
              title={g.label}
              hint={`${rows.length} competitors`}
            >
              <ol className="grid gap-x-8 sm:grid-cols-2">
                {rows.map((letter) => {
                  const row = plan.assigned.find(
                    (a) => a.slug === letter.slug,
                  )!;
                  const active = letter.slug === wanted;
                  return (
                    <li
                      key={letter.slug}
                      className="border-b border-bone/[0.07] last:border-0"
                    >
                      <Link
                        href={`/admin/challenger?dj=${encodeURIComponent(letter.slug)}`}
                        className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 ${
                          active ? "text-gold" : "text-bone hover:text-gold"
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                          {letter.stageName}
                        </span>
                        <span className="text-sm text-bone-dim font-medium">
                          {row.weekLabel} · {row.tied ? "tied " : ""}
                          {row.place}
                          {"/"}
                          {row.field} · {row.votes.toLocaleString()}
                        </span>
                        {!letter.to && (
                          <span className="text-sm text-gold font-medium">
                            no address
                          </span>
                        )}
                        {!letter.photo && (
                          <span className="text-sm text-bone-dim font-medium">
                            no photo
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </Panel>
          );
        })}
    </AdminPage>
  );
}
