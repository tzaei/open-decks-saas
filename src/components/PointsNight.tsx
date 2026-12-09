import { CALL_TIME } from "@/lib/knockout-bracket";
import type { LaterRound, QuarterFinal } from "@/lib/later-rounds-data";
import type { SemiSeed } from "@/lib/semi-final";
import { Competitor, type BracketDj } from "./KnockoutBracket";

/**
 * October 21: no brackets, points.
 *
 * Everybody still in plays once and is scored by the judges, and the top six
 * on points go to the Final Remix. The three excused on October 14 play the
 * same night and are ranked with everybody else; there is no play-off.
 */
export function PointsNight({
  from,
  qf,
  id = "knockouts",
}: {
  from: LaterRound | null;
  qf: QuarterFinal | null;
  /** "knockouts" while it is the live round; its own anchor once folded away. */
  id?: string;
}) {
  if (!from || from.throughIds.length === 0) return null;

  const fromShort = from.label.replace(/^\w+, /, "");
  const pointsResults = qf?.points?.results ?? {};
  const scoredLive = Object.keys(pointsResults).length > 0;
  const base = qf?.points?.field ?? from.seeds.filter((s) => from.throughIds.includes(s.id));
  const field = base
    .slice()
    .sort((a, b) =>
      scoredLive
        ? (pointsResults[b.id]?.total ?? -1) - (pointsResults[a.id]?.total ?? -1) ||
          a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" })
        : 0,
    )
    .sort((a, b) =>
      scoredLive
        ? 0
        : (from.results[b.id]?.total ?? 0) - (from.results[a.id]?.total ?? 0) ||
          a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }),
    );
  const finalists = field.filter((f) => qf?.finalistIds.includes(f.id));
  const excused = new Map(from.deferred.map((d) => [d.id, d]));
  const metaFor = (dj: BracketDj) => {
    const d = excused.get(dj.id);
    if (d) return `${d.how === "saved" ? "Saved" : "Won"} Oct 7 · excused ${fromShort}`;
    const r = from.results[dj.id];
    return `${r?.saved ? "Saved" : "Won"} ${fromShort} · ${r?.total ?? ""}`;
  };
  const on = from.nextOn ?? "Wednesday, October 21";
  const onShort = on.replace(/^\w+, /, "");

  return (
    <section id={id} className="relative mx-auto w-full max-w-5xl px-5 py-12 sm:py-16">
      <p className="label-mono text-center text-gold">Knockout Quarter-Final &middot; points night</p>

      <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
        The Knockouts
      </h2>

      <p className="mx-auto mt-5 max-w-[62ch] text-center text-sm leading-relaxed text-bone-dim">
        No brackets this week. Every DJ plays once and is scored by the judges,
        and the <span className="text-bone">top six on points</span> go through to
        the Final Remix on October 28. No saves from here. Each judge gives
        one score out of 30, with the set, the transitions and the crowd all
        built into that one number.
      </p>

      <div className="mt-8 flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 border-t border-smoke-2 pt-8">
        <h3 className="font-display text-[clamp(1.5rem,5vw,2.1rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
          {on}
        </h3>
        <p className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-gold">{onShort} · Doors 8 PM</p>
      </div>
      {/* An arrival time only means something before the night. */}
      {!scoredLive && (
        <p className="mt-3 flex justify-center">
          <span className="rounded-full border border-gold/45 bg-gold/[0.08] px-4 py-1.5 font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] text-gold">
            DJs, please arrive by {CALL_TIME}
          </span>
        </p>
      )}

      {finalists.length > 0 && (
        <div className="mx-auto mt-10 max-w-xl rounded-xl border border-acid/40 bg-acid/[0.05] p-4">
          <p className="font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-acid">
            The Final Remix six &middot; October 28
          </p>
          <ul className="mt-3 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
            {finalists.map((dj) => (
              <li key={dj.id}>
                <Competitor dj={dj as SemiSeed} result={pointsResults[dj.id]} meta={metaFor(dj)} hideSeed />
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-10 text-center font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-acid">
        {scoredLive ? "The points · highest first" : "Then · everybody plays, top six go through"}
      </p>
      <ul className="mx-auto mt-3 flex max-w-xl flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
        {field.map((dj) => (
          <li key={dj.id}>
            <Competitor dj={dj as SemiSeed} result={pointsResults[dj.id]} meta={metaFor(dj)} hideSeed />
          </li>
        ))}
      </ul>
      {!scoredLive && (
        <p className="mx-auto mt-3 max-w-xl text-center text-[0.78rem] text-bone-dim">
          Through from {fromShort}, plus the three excused that night.
        </p>
      )}
    </section>
  );
}
