"use client";

import { useOptimistic, useState, useTransition } from "react";

import { toggleArrival } from "../scores/actions";

/**
 * The door list for a judged night.
 *
 * Built for one situation: somebody standing at a door with a phone, in the
 * dark, with a queue. That rules out most of what a normal admin table does —
 * small text, precise tap targets, a save button, a page that reloads.
 *
 * So every name is one big control, the state flips the instant it is tapped
 * rather than when the server answers, and the count at the top is the number
 * the manager is actually being asked for.
 */

export type Arrival = {
  djId: string;
  stageName: string;
  weekLabel: string;
  /** Null on a knockout night, where the line carries their seed instead. */
  place: number | null;
  field: number | null;
  photoUrl: string | null;
  arrivedAt: string | null;
};

export function ArrivalList({
  eventId,
  rows,
}: {
  eventId: string;
  rows: Arrival[];
}) {
  const [q, setQ] = useState("");
  const [pending, startTransition] = useTransition();

  /*
   * Optimistic, because venue wifi is what it is.
   *
   * A tap that does nothing for two seconds gets tapped again, and the second
   * tap is the one that turns the competitor back off. The list flips
   * immediately and the server catches up; if the write fails the value snaps
   * back when the real data returns.
   */
  const [here, setHere] = useOptimistic(
    new Set(rows.filter((r) => r.arrivedAt).map((r) => r.djId)),
    (state: Set<string>, change: { djId: string; here: boolean }) => {
      const next = new Set(state);
      if (change.here) next.add(change.djId);
      else next.delete(change.djId);
      return next;
    },
  );

  const needle = q.trim().toLowerCase();
  const shown = rows.filter(
    (r) => !needle || r.stageName.toLowerCase().includes(needle),
  );

  function flip(djId: string, next: boolean) {
    startTransition(async () => {
      setHere({ djId, here: next });
      const form = new FormData();
      form.set("event_id", eventId);
      form.set("dj_id", djId);
      form.set("here", next ? "yes" : "no");
      await toggleArrival(null, form);
    });
  }

  return (
    <div>
      {/* The number somebody is going to be asked for out loud, at the size
          it can be read at arm's length. */}
      <div className="sticky top-0 z-10 -mx-5 mb-4 border-b border-bone/10 bg-basement/95 px-5 py-3 backdrop-blur">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-[2.6rem] font-extrabold leading-none text-acid">
            {here.size}
          </span>
          <span className="text-sm text-bone-dim font-medium">
            of {rows.length} here
            {pending && <span className="ml-2 text-gold">saving…</span>}
          </span>
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a DJ"
          className="mt-3 w-full rounded-lg border border-bone/15 bg-smoke px-3.5 py-3 text-base text-bone outline-none placeholder:text-bone-dim/50 focus:border-haze"
        />
      </div>

      <ul className="flex flex-col gap-2">
        {shown.map((row) => {
          const on = here.has(row.djId);
          return (
            <li key={row.djId}>
              {/* The whole row is the button. Aiming at a small toggle beside
                  a name is the thing that goes wrong at a door. */}
              <button
                type="button"
                onClick={() => flip(row.djId, !on)}
                aria-pressed={on}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${
                  on
                    ? "border-acid/60 bg-acid/10"
                    : "border-smoke-2 bg-smoke hover:border-bone/30"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 font-mono text-lg ${
                    on
                      ? "border-acid bg-acid/20 text-acid"
                      : "border-bone/25 text-bone-dim"
                  }`}
                >
                  {on ? "✓" : ""}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[1.05rem] font-medium text-bone">
                    {row.stageName}
                  </span>
                  <span className="mt-0.5 block text-sm text-bone-dim font-medium">
                    {row.weekLabel}
                    {row.place !== null && row.field !== null
                      ? ` · ${row.place} of ${row.field}`
                      : ""}
                  </span>
                </span>

                <span
                  className={`shrink-0 text-sm font-medium ${
                    on ? "text-acid" : "text-bone-dim"
                  }`}
                >
                  {on ? "Here" : "Tap"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {shown.length === 0 && (
        <p className="py-8 text-center text-sm text-bone-dim">
          Nobody on this night matches “{q}”.
        </p>
      )}
    </div>
  );
}
