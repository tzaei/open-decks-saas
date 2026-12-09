import Link from "next/link";

import type { ChallengerBoardRow } from "@/lib/challenger-data";
import { thumbUrl } from "@/lib/thumb";

/**
 * The two challenger nights, one under the other.
 *
 * They used to be a tab switch, on the reasoning that forty names is a long
 * scroll and nobody is on both nights. Once the first night was scored that
 * stopped being true of the audience: the finished night is a result people
 * come back to read, and the coming one is a line-up they are looking for
 * their own name in — and a tab hid whichever of those you did not click.
 * Stacked, the page answers both without asking anyone to find their half.
 *
 * Both nights are up before either is played. The field is decided in advance,
 * and a board that only appears once the scores are in gives nobody a reason to
 * turn up — the whole round is scored on who fills the room, so the room has to
 * know who is playing.
 */

export type ChallengerNight = {
  key: "one" | "two";
  title: string;
  when: string;
  rows: ChallengerBoardRow[];
  /** Whether any score has been published for this night. */
  scored: boolean;
  /** Played, and the scores are not up yet. */
  awaitingScores?: boolean;
};

export function ChallengerBoard({ nights }: { nights: ChallengerNight[] }) {
  const showing = nights.filter((n) => n.rows.length > 0);
  if (showing.length === 0) return null;

  return (
    <section className="relative mx-auto w-full max-w-4xl px-5 py-12 sm:py-16">
      {showing.map((night, i) => (
        <div key={night.key} className={i > 0 ? "mt-16 sm:mt-20" : ""}>
          <p className="label-mono text-center text-gold">{night.when}</p>

          {/* The same treatment the week headings carried, at the same weight.
              The palette already does this job on the standings board. */}
          <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
            {night.title}
          </h2>

          {/* The gap between the last set and the scores going up is the one
              moment this page has an anxious audience. Saying so is better
              than twenty dashes that read as a result of nothing. */}
          {night.awaitingScores && (
            <p className="mt-4 flex justify-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#ff6b6b]/50 bg-[#ff6b6b]/[0.12] px-4 py-1.5 font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-[#ff6b6b]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[#ff6b6b]"
                />
                Scores will be released shortly
              </span>
            </p>
          )}

          <p className="mx-auto mt-5 max-w-[58ch] text-center text-sm leading-relaxed text-bone-dim">
            {night.scored
              ? "Three judges and the crowd each competitor brought. Totals are final for the night."
              : "Twenty DJs, ten minutes each, scored by three judges and by the crowd they bring. Nothing is scored until the night is played."}
          </p>

          {/*
            Down one column, then down the next.
            A two-column grid fills across, so first place sat top-left and
            second top-right — the eye reads a ranking downward and was being
            handed it sideways. Split into halves instead: the first ten in the
            left list, the rest in the right, and on a phone they stack in the
            same order.
          */}
          <div className="mt-7 grid gap-px overflow-hidden rounded-xl border border-smoke-2 bg-smoke-2 sm:grid-cols-2">
            {(() => {
              const half = Math.ceil(night.rows.length / 2);
              return [night.rows.slice(0, half), night.rows.slice(half)].map(
                (column, side) => (
                  <ol key={side} className="flex flex-col gap-px bg-smoke-2">
                    {column.map((row) => {
                      /*
                       * Positions count only the competitors still standing.
                       *
                       * A withdrawal or a no-show sits at the foot of the list
                       * holding no number, so the DJ under them is not pushed
                       * down a place by somebody who did not play.
                       */
                      const out = row.out;
                      const place =
                        night.rows.filter((r) => !r.out).indexOf(row) + 1;
                      // Gold for the podium, and only once a night is scored —
                      // numbering an unplayed board would invent a ranking.
                      const podium = !out && night.scored && place <= 3;
                      return (
                        <li
                          key={row.slug}
                          className={`flex items-center gap-3 px-3 py-2.5 sm:gap-3.5 sm:px-4 ${
                            out ? "bg-smoke/60" : "bg-smoke"
                          }`}
                        >
                          <span
                            className={`w-6 shrink-0 text-center font-mono tabular-nums ${
                              podium
                                ? "text-[0.95rem] font-bold text-gold"
                                : "text-[0.7rem] text-bone-dim"
                            }`}
                          >
                            {out ? "—" : night.scored ? place : "·"}
                          </span>

                          <span
                            className={`relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-basement sm:h-10 sm:w-10 ${
                              podium
                                ? "border-2 border-gold"
                                : "border border-smoke-2"
                            } ${out ? "opacity-40 grayscale" : ""}`}
                          >
                            {row.photoUrl && (
                              /*
                               * Straight from our own renderer at 120px. See
                               * `thumb`: the optimizer adds nothing here and
                               * has been intermittently 500ing, which on a
                               * forty-name board means forty missing faces.
                               *
                               * A plain img rather than `Image`, because that
                               * appends a `?dpl=` deploy stamp which changes
                               * every deploy and re-downloads every face on
                               * the page with it.
                               */
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumbUrl(row.photoUrl)!}
                                alt=""
                                width={40}
                                height={40}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover object-[50%_28%]"
                              />
                            )}
                          </span>

                          <span className="min-w-0 flex-1">
                            <Link
                              href={`/djs/${row.slug}`}
                              className={`block truncate text-[0.95rem] hover:text-gold ${
                                out
                                  ? "font-medium text-bone-dim line-through decoration-bone-dim/50"
                                  : podium
                                    ? "font-bold text-bone"
                                    : "font-medium text-bone"
                              }`}
                            >
                              {row.stageName}
                            </Link>
                            {out ? (
                              /* Said plainly rather than left as a grey row
                                 nobody can explain. They keep their place on
                                 the bill; the board says what happened. */
                              <span className="mt-1 inline-flex items-center rounded-full border border-bone/25 px-2 py-0.5 font-mono text-[0.5rem] font-bold uppercase tracking-[0.14em] text-bone-dim">
                                {out === "withdrawn" ? "Withdrawn" : "No show"}
                              </span>
                            ) : row.weekLabel && row.place && row.field ? (
                              <span className="mt-0.5 block font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
                                {row.weekLabel} &middot; {row.place} of{" "}
                                {row.field}
                              </span>
                            ) : (
                              /* Activated by the venue rather than drawn, so
                                 there is no week and no placing in one. */
                              <span className="mt-0.5 block font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
                                Wild card
                              </span>
                            )}
                          </span>

                          <span className="shrink-0 text-right">
                            <span
                              className={`block font-mono font-bold tabular-nums ${
                                out
                                  ? "text-[1.05rem] text-bone-dim/50"
                                  : podium
                                    ? "text-[1.25rem] text-gold"
                                    : "text-[1.05rem] text-gold"
                              }`}
                            >
                              {out ? "—" : (row.total ?? "—")}
                            </span>
                            {!out && (row.judges !== null || row.doorPoints !== null) && (
                              <span className="block font-mono text-[0.5rem] uppercase tracking-[0.14em] text-bone-dim">
                                {row.judges ?? 0} + {row.doorPoints ?? 0} door
                              </span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ),
              );
            })()}
          </div>
        </div>
      ))}
    </section>
  );
}
