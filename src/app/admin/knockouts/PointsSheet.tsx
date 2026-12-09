"use client";

import { useActionState } from "react";

import { callOnPoints, type MatchResult } from "./actions";
import { ScoreRow, type Competitor } from "./MatchSheet";

/**
 * A points stage on October 21: everybody in a list, five judges each, a
 * live ranking, and one press to call the top N. No winner buttons and no
 * saves; nothing is paired with anything.
 */
export function PointsSheet({
  eventId,
  stage,
  places,
  competitors,
}: {
  eventId: string;
  stage: "playoff" | "points" | "final";
  places: number;
  competitors: Competitor[];
}) {
  const [result, call] = useActionState<MatchResult, FormData>(callOnPoints, null);
  const totalOf = (c: Competitor) => {
    const marks = c.score ? Object.values(c.score) : [];
    return marks.some((m) => m != null) ? marks.reduce((t: number, m) => t + (m ?? 0), 0) : null;
  };
  const ranked = competitors
    .map((c) => ({ c, total: totalOf(c) }))
    .filter((r) => r.total !== null)
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0) || a.c.stageName.localeCompare(b.c.stageName));
  const unscored = competitors.length - ranked.length;
  const called = competitors.some((c) => c.advanced !== null);

  return (
    <div>
      <ol className="flex flex-col divide-y divide-smoke-2 overflow-hidden rounded-xl border border-smoke-2 bg-smoke">
        {competitors.map((c) => (
          <li key={c.djId}>
            <ScoreRow eventId={eventId} dj={c} decided={called} scoring="five_judges" />
          </li>
        ))}
      </ol>

      <h3 className="mt-8 text-sm font-semibold text-gold">
        Standings · top {places} {places === 1 ? "goes" : "go"} through
      </h3>
      <ol className="mt-2 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
        {ranked.map((r, i) => (
          <li
            key={r.c.djId}
            className={`flex items-center justify-between gap-3 px-3 py-2 text-sm ${
              i < places ? "bg-acid/[0.08]" : "bg-smoke"
            } ${i === places - 1 ? "border-b-2 border-acid/60" : ""}`}
          >
            <span className="flex items-center gap-3">
              <span className="w-6 font-mono text-[0.6rem] text-bone-dim">{i + 1}</span>
              <span className={i < places ? "text-bone" : "text-bone-dim"}>{r.c.stageName}</span>
              {r.c.advanced === true && (
                <span className="text-sm text-acid font-medium">Through</span>
              )}
            </span>
            <span className="font-mono text-sm text-bone">{r.total}</span>
          </li>
        ))}
        {ranked.length === 0 && <li className="bg-smoke px-3 py-3 text-sm text-bone-dim">No scores saved yet.</li>}
      </ol>
      <p className="mt-2 text-sm text-bone-dim font-medium">
        {ranked.length} scored{unscored ? ` · ${unscored} still to score` : ""}
      </p>

      <form action={call} className="mt-4 flex flex-wrap items-center gap-3">
        <input type="hidden" name="stage" value={stage} />
        <input type="hidden" name="clear" value={called ? "yes" : "no"} />
        <button
          type="submit"
          className={`min-h-11 rounded-full border px-5 text-sm font-semibold transition-colors ${
            called
              ? "border-bone/25 text-bone-dim hover:border-bone/50 hover:text-bone"
              : "border-acid text-acid hover:bg-acid hover:text-basement"
          }`}
        >
          {called
            ? "Undo the call"
            : stage === "final"
              ? "Call the winner"
              : stage === "playoff"
                ? "Call the play-off winner"
                : `Call the top ${places}`}
        </button>
        {result && (
          <span className={`text-sm font-medium ${result.ok ? "text-acid" : "text-haze"}`}>
            {result.message}
          </span>
        )}
      </form>
    </div>
  );
}
