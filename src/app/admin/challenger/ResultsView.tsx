import Link from "next/link";

import {
  challengerResultsPlan,
  type ChallengerNightNumber,
} from "@/lib/challenger-results-data";
import { RANK_SHOWN_TO } from "@/lib/challenger-results-email";
import { campaignHtml } from "@/lib/email";
import { parseBody } from "@/lib/email-blocks";
import { Panel } from "../Chrome";
import { SendResults } from "./SendResults";

/**
 * Every result letter for a challenger night, before any of them is sent.
 *
 * The second half of the challenger page, and deliberately the same shape as
 * the first: the roster is the page. Twenty emails is too many to read as
 * twenty pages and too consequential to check by sampling — each one carries
 * that person's own numbers, and a wrong number in one letter is a dispute
 * nobody can settle afterwards. So every competitor is listed with what their
 * letter will say, and any name opens their own copy, rendered by the function
 * that would send it.
 *
 * Read live on every visit. A score corrected after publishing has to reach
 * the letters without anyone remembering to come back here.
 */

const NIGHTS: { key: ChallengerNightNumber; label: string }[] = [
  { key: 1, label: "Challenger Week 1" },
  { key: 2, label: "Challenger Week 2" },
];

const here = (night: ChallengerNightNumber, dj?: string) =>
  `/admin/challenger?view=results&night=${night}${dj ? `&dj=${encodeURIComponent(dj)}` : ""}`;

export async function ResultsView({
  night,
  wanted,
  origin,
}: {
  night: ChallengerNightNumber;
  /** One competitor's own copy, when a name has been clicked. */
  wanted: string | null;
  origin: string;
}) {
  const plan = await challengerResultsPlan(night);

  /*
   * The winner and the first one below the cut, by default.
   *
   * The two letters that differ: one names a placing, one deliberately does
   * not. Checking the rest is a matter of checking numbers, which the roster
   * below does at a glance.
   */
  const shown = wanted
    ? plan.letters.filter((l) => l.slug === wanted)
    : [plan.letters[0], plan.letters[RANK_SHOWN_TO]].filter(
        (l): l is (typeof plan.letters)[number] => Boolean(l),
      );

  const waiting = plan.letters.filter(
    (l) => l.to && !plan.alreadySent.has(l.to.trim().toLowerCase()),
  ).length;

  return (
    <>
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
        </div>
      </Panel>

      {plan.unscored ? (
        <Panel>
          <p className="text-sm text-bone-dim">
            Nothing is scored for {plan.label}{" "}yet. Enter the judges&rsquo;
            numbers on the Scores page and this fills in.
          </p>
        </Panel>
      ) : (
        <>
          <Panel title="What these letters say">
            <div className="flex flex-wrap gap-x-10 gap-y-4">
              <Stat label="Letters" value={plan.letters.length} tone="text-haze" />
              <Stat
                label="Placing named"
                value={Math.min(RANK_SHOWN_TO, plan.letters.length)}
                tone="text-gold"
              />
              <Stat label="Waiting to send" value={waiting} tone="text-acid" />
              <Stat
                label="Already sent"
                value={plan.letters.length - waiting - plan.missing.length}
                tone="text-bone-dim"
              />
            </div>

            <div className="mt-6 space-y-2 border-t border-bone/10 pt-4 text-sm text-bone-dim">
              <p>
                Only the top {RANK_SHOWN_TO} are told where they finished.
                Everybody else gets their score and the link, so a letter never
                opens by telling somebody still in the competition that they are
                losing it.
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
                  The night is published, so the board these letters point at is
                  showing these numbers.
                </p>
              ) : (
                <p className="text-gold">
                  This night is not published. The letters point at a public
                  board that would show dashes.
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
                  : `${open.place} · what it looks like`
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
                  ← Back to the roster
                </Link>
              )}
            </Panel>
          ))}

          <Panel
            title="The field"
            hint={`${plan.letters.length} competitors, in finishing order`}
          >
            <ol className="grid gap-x-8 sm:grid-cols-2">
              {plan.letters.map((letter, i) => {
                const row = plan.ranked[i]!;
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
                        className={`w-6 shrink-0 text-right font-mono text-[0.7rem] tabular-nums ${
                          row.place <= RANK_SHOWN_TO
                            ? "font-bold text-gold"
                            : "text-bone-dim"
                        }`}
                      >
                        {row.place}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {letter.stageName}
                      </span>
                      <span className="text-sm text-bone-dim font-medium">
                        {row.judged} + {row.doorPoints} door ={" "}
                        <span className="text-bone">{row.total}</span>
                      </span>
                      {!letter.to && (
                        <span className="text-sm text-gold font-medium">
                          no address
                        </span>
                      )}
                      {done && (
                        <span className="text-sm text-acid font-medium">
                          sent
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ol>
          </Panel>

          <Panel title={`Send ${plan.label} results`}>
            <SendResults
              night={night}
              label={plan.label}
              waiting={waiting}
              blocked={
                plan.published
                  ? null
                  : "Publish the night on the Scores page first — these letters point at the public board."
              }
            />
          </Panel>
        </>
      )}
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div>
      <p className="text-sm text-bone-dim font-medium">
        {label}
      </p>
      <p className={`font-display text-[2.4rem] font-extrabold leading-none ${tone}`}>
        {value}
      </p>
    </div>
  );
}
