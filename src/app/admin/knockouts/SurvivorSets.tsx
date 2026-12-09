"use client";

import { useActionState, useOptimistic, useState, useTransition } from "react";

import { publishSaves, setSaved, type MatchResult } from "./actions";

export type SurvivorCandidate = {
  djId: string;
  stageName: string;
  matchNumber: number;
  /** False lost, null not called yet. Winners are never candidates. */
  advanced: boolean | null;
  saved: boolean;
  /** The save is on the public board. */
  live: boolean;
};

/**
 * Choosing the night's survivor sets, then putting them on the board.
 *
 * Every competitor who has not gone through is listed, and any number of them
 * can be ticked. A tick saves immediately, like a score row, and stays private
 * until the section is published. Publishing is its own press, one for the
 * whole section, because it is one announcement and it is the only control
 * here the room can see.
 */
export function SurvivorSets({
  eventId,
  candidates,
}: {
  eventId: string;
  candidates: SurvivorCandidate[];
}) {
  const [pending, startTransition] = useTransition();
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useOptimistic(
    candidates,
    (state, change: { djId: string; saved: boolean }) =>
      state.map((c) =>
        c.djId === change.djId
          ? { ...c, saved: change.saved, live: change.saved ? c.live : false }
          : c,
      ),
  );
  const [result, publish] = useActionState<MatchResult, FormData>(
    /*
     * The confirm step closes after the action has run, never before.
     *
     * It used to close in the submit button's own click handler, which
     * re-rendered the form out of the page before the browser got to submit
     * it, so pressing "Yes" did nothing at all and said nothing either.
     */
    async (prev: MatchResult, form: FormData) => {
      const outcome = await publishSaves(prev, form);
      setArmed(false);
      return outcome;
    },
    null,
  );

  const toggle = (c: SurvivorCandidate) => {
    const next = !c.saved;
    setError(null);
    startTransition(async () => {
      setOptimistic({ djId: c.djId, saved: next });
      const res = await setSaved({ eventId, djId: c.djId, saved: next });
      if (res && !res.ok) setError(res.message);
    });
  };

  const chosen = optimistic.filter((c) => c.saved);
  const allLive = chosen.length > 0 && chosen.every((c) => c.live);
  const someWaiting = chosen.some((c) => !c.live);

  return (
    <div className="space-y-5">
      {optimistic.length === 0 ? (
        <p className="text-sm text-bone-dim">
          Nobody has lost a match on this night yet. Anyone who does appears here.
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {optimistic.map((c) => (
            <li key={c.djId}>
              <label
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${
                  c.saved
                    ? "border-gold/60 bg-gold/[0.08]"
                    : "border-smoke-2 bg-smoke hover:border-bone/30"
                }`}
              >
                <input
                  type="checkbox"
                  checked={c.saved}
                  onChange={() => toggle(c)}
                  className="h-5 w-5 shrink-0 accent-[#e7b857]"
                />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${c.saved ? "font-bold text-bone" : "text-bone"}`}>
                    {c.stageName}
                  </span>
                  <span className="block text-sm text-bone-dim font-medium">
                    Match {c.matchNumber} ·{" "}
                    {c.advanced === false ? "lost" : "not called yet"}
                  </span>
                </span>
                {c.saved && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-sm font-semibold ${
                      c.live
                        ? "border border-acid/50 bg-acid/15 text-acid"
                        : "border border-gold/50 text-gold"
                    }`}
                  >
                    {c.live ? "Live" : "Saved"}
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p className="text-sm text-haze font-medium">{error}</p>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gold/35 bg-gold/[0.05] px-4 py-3">
        {!armed ? (
          <button
            type="button"
            disabled={pending || chosen.length === 0}
            onClick={() => setArmed(true)}
            className={`min-h-11 rounded-full border px-5 text-sm font-semibold transition-colors disabled:opacity-35 ${
              allLive && !someWaiting
                ? "border-bone/25 text-bone-dim hover:border-bone/50 hover:text-bone"
                : "border-gold text-gold hover:bg-gold hover:text-basement"
            }`}
          >
            {allLive && !someWaiting ? "Take survivor sets off the site" : "Publish survivor sets"}
          </button>
        ) : (
          <form action={publish} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="event_id" value={eventId} />
            <input type="hidden" name="live" value={allLive && !someWaiting ? "no" : "yes"} />
            <button
              type="submit"
                            className="min-h-11 rounded-full border border-gold bg-gold px-5 text-sm font-semibold text-basement"
            >
              {allLive && !someWaiting ? "Yes, take them down" : `Yes, publish ${chosen.length}`}
            </button>
            <button
              type="button"
              onClick={() => setArmed(false)}
              className="text-sm text-bone-dim hover:text-bone font-medium"
            >
              Cancel
            </button>
          </form>
        )}

        <span className="text-sm text-bone-dim font-medium">
          {chosen.length === 0
            ? "Nobody chosen yet"
            : someWaiting
              ? `${chosen.length} chosen, not on the site yet`
              : `${chosen.length} live on the site`}
        </span>

        {result && (
          <span
            className={`text-sm font-medium ${
              result.ok ? "text-acid" : "text-haze"
            }`}
          >
            {result.message}
          </span>
        )}
      </div>

      <p className="text-sm leading-relaxed text-bone-dim">
        A saved DJ keeps the result of their match exactly as it was played, so
        leave their match called as it is. On the site they get the gold outline
        and a Saved label on their match, and they are listed under Survivor
        Sets beneath this night. A save only shows once its own match result is
        live too, so publishing these first cannot give a result away.
        Unticking a save that is live takes it off the site straight away.
      </p>
    </div>
  );
}
