import { CALL_TIME } from "@/lib/knockout-bracket";
import type { RoundThree } from "@/lib/round-three-data";
import type { RoundThreeSeed } from "@/lib/round-three";
import { BracketMatch, Competitor, SurvivorSetsList, type BracketDj } from "./KnockoutBracket";

/**
 * Knockout Round Three, at the top of the page.
 *
 * The round being played leads; the two nights that produced it fold away
 * underneath, the same way the challenger rounds did once the knockouts began.
 *
 * Drawn with the same match cards as the first round so nobody has to learn a
 * second bracket. The one new thing is the byes, which get their own card at
 * the head of the round: three names that are through without playing, and a
 * reader should see why before they go looking for them in the grid.
 */

const NIGHT_DATE: Record<1 | 2, string> = { 1: "Sep 16", 2: "Sep 23" };

export function RoundThreeBracket({
  round,
  id = "knockouts",
  past = false,
}: {
  round: RoundThree | null;
  id?: string;
  /** Folded away under a later round: no arrival call for a night that is over. */
  past?: boolean;
}) {
  if (!round || round.matches.length === 0) return null;

  // How each competitor got here, in place of the challenger placing the
  // first round showed: that placing is two rounds out of date now.
  const bySeed = new Map(round.seeds.map((s) => [s.id, s]));
  const metaFor = (dj: BracketDj) => {
    const s = bySeed.get(dj.id) as RoundThreeSeed | undefined;
    if (!s) return "";
    return `${s.how === "won" ? "Won" : "Saved"} ${NIGHT_DATE[s.night]} · ${s.total}`;
  };

  return (
    <section id={id} className="relative mx-auto w-full max-w-5xl px-5 py-12 sm:py-16">
      <p className="label-mono text-center text-gold">
        Knockout Round Three &middot; {round.matches.length} matches
      </p>

      <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
        The Knockouts
      </h2>

      <p className="mx-auto mt-5 max-w-[60ch] text-center text-sm leading-relaxed text-bone-dim">
        {round.seeds.length} DJs are still in. The top three have a bye, and
        everybody else is drawn top against bottom: fourth plays last, fifth plays
        second to last, and it works inward. Ten minutes each, scored by the
        judges and by the energy in the room.
      </p>

      <div className="mt-8 flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 border-t border-smoke-2 pt-8">
        <h3 className="font-display text-[clamp(1.5rem,5vw,2.1rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
          {round.label}
        </h3>
        <p className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-gold">{round.when}</p>
      </div>
      {!past && (
        <p className="mt-3 flex justify-center">
          <span className="rounded-full border border-gold/45 bg-gold/[0.08] px-4 py-1.5 font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] text-gold">
            DJs, please arrive by {CALL_TIME}
          </span>
        </p>
      )}

      {/* The byes, before the grid: through without playing tonight. */}
      <div className="mx-auto mt-8 max-w-xl rounded-xl border border-acid/40 bg-acid/[0.05] p-4">
        <p className="font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-acid">
          Byes &middot; straight to {round.nextOn ?? "the next round"}
        </p>
        <ul className="mt-3 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
          {round.byes.map((dj) => (
            <li key={dj.id}>
              <Competitor dj={dj} meta={`Bye · ${metaFor(dj)}`} />
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[0.78rem] leading-relaxed text-bone-dim">
          The top three across both knockout nights. They do not play on{" "}
          {round.label.replace(/^\w+, /, "")}.
        </p>
      </div>

      <ol className="mt-10 grid gap-x-8 gap-y-5 lg:grid-cols-2">
        {round.matches.map((m) => (
          <BracketMatch key={m.number} match={m} results={round.results} metaFor={metaFor} />
        ))}
      </ol>

      {/* Saves only appear once published, the same gate as the first two
          nights: round.results only carries a save whose publish stamp is set. */}
      <SurvivorSetsList
        survivors={round.matches
          .flatMap((m) => [m.top, m.bottom])
          .filter((dj) => round.results[dj.id]?.saved === true)}
        results={round.results}
        metaFor={metaFor}
      />
    </section>
  );
}
