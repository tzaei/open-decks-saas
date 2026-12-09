import { CALL_TIME } from "@/lib/knockout-bracket";
import type { LaterRound } from "@/lib/later-rounds-data";
import type { SemiSeed } from "@/lib/semi-final";
import { BracketMatch, Competitor, SurvivorSetsList, type BracketDj } from "./KnockoutBracket";

/**
 * A knockout night after October 7, at the top of the page.
 *
 * The same cards as every round. Each DJ's line says how they got here and
 * the score that seeded them. Once the night is published, everybody going on
 * gets their own card above the matches, and saves appear under them.
 */


export function LaterRoundBracket({
  round,
  setLength,
  id = "knockouts",
}: {
  round: LaterRound | null;
  /** "20 minutes", for the intro. */
  setLength: string;
  id?: string;
}) {
  if (!round || round.matches.length === 0) return null;

  const bySeed = new Map([...round.seeds, ...round.deferred].map((s) => [s.id, s]));
  const metaFor = (dj: BracketDj) => {
    const s = bySeed.get(dj.id) as SemiSeed | undefined;
    if (!s) return "";
    return `${s.how === "saved" ? "Saved" : "Won"} ${round.fromShort} · ${s.total}`;
  };

  const through = round.seeds
    .filter((s) => round.throughIds.includes(s.id))
    .sort((a, b) => (round.results[b.id]?.total ?? 0) - (round.results[a.id]?.total ?? 0));
  const saved = round.seeds.filter((s) => round.results[s.id]?.saved === true);
  const nextShort = round.nextOn?.replace(/^\w+, /, "") ?? "the next round";

  return (
    <section id={id} className="relative mx-auto w-full max-w-5xl px-5 py-12 sm:py-16">
      <p className="label-mono text-center text-gold">
        {round.name} &middot; {round.matches.length} matches
      </p>

      <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
        The Knockouts
      </h2>

      <p className="mx-auto mt-5 max-w-[62ch] text-center text-sm leading-relaxed text-bone-dim">
        Seeded on their last scores, highest against lowest and meeting in
        the middle. Head to head, {setLength} each. Win your match and you are
        through to <span className="text-bone">{nextShort}</span>.
      </p>

      <div className="mt-8 flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 border-t border-smoke-2 pt-8">
        <h3 className="font-display text-[clamp(1.5rem,5vw,2.1rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
          {round.label}
        </h3>
        <p className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-gold">{round.when}</p>
      </div>

      {through.length === 0 ? (
        <p className="mt-3 flex justify-center">
          <span className="rounded-full border border-gold/45 bg-gold/[0.08] px-4 py-1.5 font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] text-gold">
            DJs, please arrive by {CALL_TIME}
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
                <Competitor dj={dj} result={round.results[dj.id]} meta={metaFor(dj)} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {round.deferred.length > 0 && (
        <div className="mx-auto mt-8 max-w-xl rounded-xl border border-gold/40 bg-gold/[0.05] p-4">
          <p className="font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-gold">
            Still in &middot; playing {nextShort}
          </p>
          <ul className="mt-3 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
            {round.deferred.map((dj) => (
              <li key={dj.id}>
                <Competitor dj={dj} meta={metaFor(dj)} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[0.78rem] leading-relaxed text-bone-dim">
            {round.deferred.map((d) => d.stageName).join(", ").replace(/, ([^,]*)$/, " and $1")} are
            excused for prior bookings on {round.label.replace(/^\w+, /, "")}. They are still in, and
            they play the points night on {nextShort} with everybody else.
          </p>
        </div>
      )}

      <ol className="mt-10 grid gap-x-8 gap-y-5 lg:grid-cols-2">
        {round.matches.map((m) => (
          <BracketMatch key={m.number} match={m} results={round.results} metaFor={metaFor} />
        ))}
      </ol>

      <SurvivorSetsList survivors={saved} results={round.results} metaFor={metaFor} />
    </section>
  );
}
