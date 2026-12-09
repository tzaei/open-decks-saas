import type { SemiSeed } from "@/lib/semi-final";
import type { SemiFinal } from "@/lib/semi-final-data";
import { BracketMatch, Competitor, SurvivorSetsList, type BracketDj } from "./KnockoutBracket";

/**
 * The October 7 knockout, at the top of the page.
 *
 * Twelve head to head matches, drawn with the same cards as every knockout
 * night. The winners, and anybody the panel saves, go through to the next
 * night, and get their own card above the matches once it is published.
 * Saves are not announced ahead of time; they appear when they are made.
 */

/** Check in by this, the earlier the better; last call after which a spot is gone. */
export const SEMI_CHECK_IN = "6:30";
export const SEMI_LAST_CALL = "8:00";

export function SemiFinalBracket({ semi, id = "knockouts" }: { semi: SemiFinal | null; id?: string }) {
  if (!semi || semi.matches.length === 0) return null;

  const bySeed = new Map(semi.seeds.map((s) => [s.id, s]));
  const metaFor = (dj: BracketDj) => {
    const s = bySeed.get(dj.id) as SemiSeed | undefined;
    if (!s) return "";
    if (s.how === "bye") return `Bye · ${s.total}`;
    return `${s.how === "won" ? "Won" : "Saved"} Sep 30 · ${s.total}`;
  };

  // Everybody going on: published winners and published saves, best first.
  const through = semi.seeds
    .filter((s) => semi.secondSetIds.includes(s.id))
    .sort((a, b) => (semi.results[b.id]?.total ?? 0) - (semi.results[a.id]?.total ?? 0));
  const nextShort = semi.nextOn?.replace(/^\w+, /, "") ?? "the next round";
  const saved = semi.seeds.filter((s) => semi.results[s.id]?.saved === true);

  return (
    <section id={id} className="relative mx-auto w-full max-w-5xl px-5 py-12 sm:py-16">
      <p className="label-mono text-center text-gold">
        Knockouts &middot; {semi.seeds.length} DJs &middot; {semi.matches.length} matches
      </p>

      <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
        The Knockouts
      </h2>

      <p className="mx-auto mt-5 max-w-[62ch] text-center text-sm leading-relaxed text-bone-dim">
        {semi.seeds.length} DJs are still in. Head to head, ten minutes each,
        scored by five judges. Win your match and you are through to{" "}
        <span className="text-bone">{nextShort}</span>.
      </p>

      <div className="mt-8 flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 border-t border-smoke-2 pt-8">
        <h3 className="font-display text-[clamp(1.5rem,5vw,2.1rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
          {semi.label}
        </h3>
        <p className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-gold">{semi.when}</p>
      </div>

      {through.length === 0 ? (
        <p className="mt-3 flex justify-center">
          <span className="rounded-full border border-gold/45 bg-gold/[0.08] px-4 py-1.5 text-center font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] text-gold">
            DJs, check in by {SEMI_CHECK_IN} &middot; last call {SEMI_LAST_CALL}
          </span>
        </p>
      ) : (
        <div className="mx-auto mt-8 max-w-xl rounded-xl border border-acid/40 bg-acid/[0.05] p-4">
          <p className="font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-acid">
            The last {through.length} &middot; through to {nextShort}
          </p>
          <ul className="mt-3 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
            {through.map((dj) => (
              <li key={dj.id}>
                <Competitor dj={dj} result={semi.results[dj.id]} meta={metaFor(dj)} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol className="mt-10 grid gap-x-8 gap-y-5 lg:grid-cols-2">
        {semi.matches.map((m) => (
          <BracketMatch key={m.number} match={m} results={semi.results} metaFor={metaFor} />
        ))}
      </ol>

      <SurvivorSetsList survivors={saved} results={semi.results} metaFor={metaFor} />
    </section>
  );
}
