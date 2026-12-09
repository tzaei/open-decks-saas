"use client";

import Image from "next/image";
import { useActionState, useMemo, useState } from "react";
import { addDoorVotesBatch, type DoorBatchResult } from "../actions";

export type DoorDj = {
  id: string;
  stageName: string;
  photoUrl: string | null;
  totalVotes: number;
  doorGuests: number;
};

/**
 * A night's door counts, entered together.
 *
 * The door is worked with a clicker and a hand stamp, not a phone — the
 * numbers are typed up afterwards, all of them, in one sitting. A card that
 * submits on its own meant eleven round trips and eleven chances to lose track
 * of which had already gone through, on numbers nobody can reconstruct once
 * the room is empty.
 *
 * So the sheet is the unit of work: fill in whoever had guests, see the total
 * add up as you type, and commit the lot once. Blank cards are left alone
 * rather than counted as zero, and the running total is shown before it is
 * committed rather than after — there is no undo on a vote, so the last
 * chance to catch a slip has to come before the button.
 */
export function DoorSheet({ djs }: { djs: DoorDj[] }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [state, submit, pending] = useActionState<DoorBatchResult | null, FormData>(
    addDoorVotesBatch,
    null,
  );

  const filled = useMemo(
    () =>
      djs
        .map((dj) => ({ dj, n: Number(counts[dj.id]) }))
        .filter(({ n }) => Number.isInteger(n) && n > 0),
    [djs, counts],
  );

  const guests = filled.reduce((sum, f) => sum + f.n, 0);
  const votes = guests * 2;

  return (
    <form
      action={(fd) => {
        fd.set(
          "entries",
          JSON.stringify(filled.map(({ dj, n }) => ({ dj_id: dj.id, guests: n }))),
        );
        submit(fd);
        setCounts({});
      }}
      className="flex flex-col gap-4"
    >
      {state && state.djs > 0 && (
        <p
          role="status"
          className="door-flash rounded-xl border border-acid/50 bg-acid/[0.12] px-4 py-3 text-sm text-acid font-medium"
        >
          ✓ Counted <strong className="font-bold">{state.guests} guests</strong> across{" "}
          <strong className="font-bold">{state.djs} DJ{state.djs === 1 ? "" : "s"}</strong> ·{" "}
          <strong className="font-bold">+{state.votes} votes</strong> added
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2">
        {djs.map((dj) => {
          const raw = counts[dj.id] ?? "";
          const n = Number(raw);
          const active = Number.isInteger(n) && n > 0;

          return (
            <li
              key={dj.id}
              className={`rounded-xl border p-4 transition-colors ${
                active ? "border-acid/50 bg-acid/[0.05]" : "border-smoke-2 bg-smoke"
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-bone/15 bg-basement">
                  {dj.photoUrl ? (
                    <Image src={dj.photoUrl} alt="" fill sizes="48px" className="object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-sm text-bone-dim font-medium">
                      DJ
                    </span>
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-[1.1rem] font-bold text-bone">{dj.stageName}</p>
                  <p className="mt-0.5 text-sm text-bone-dim font-medium">
                    {dj.totalVotes} total votes
                    {dj.doorGuests > 0 && (
                      <span className="text-acid">
                        {" "}
                        · {dj.doorGuests} door guest{dj.doorGuests === 1 ? "" : "s"} tonight
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={200}
                    value={raw}
                    onChange={(e) =>
                      setCounts((c) => ({ ...c, [dj.id]: e.target.value }))
                    }
                    placeholder="0"
                    aria-label={`Guests for ${dj.stageName}`}
                    className={`w-16 rounded-xl border bg-basement scroll-mb-28 px-2 py-3 text-center font-mono text-lg font-bold outline-none focus:border-acid ${
                      active ? "border-acid/60 text-acid" : "border-bone/20 text-bone"
                    }`}
                  />
                  <span className="w-14 text-sm leading-tight text-bone-dim font-medium">
                    {active ? `+${n * 2} votes` : "guests"}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Sticky, because on a phone the submit is otherwise below eleven cards
          and the total it is about to commit scrolls out of sight with it. */}
      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bone/15 bg-basement/95 px-4 py-3 backdrop-blur">
        <p className="text-sm text-bone-dim font-medium">
          {filled.length === 0 ? (
            "Nothing entered yet"
          ) : (
            <>
              <span className="text-bone">{guests} guest{guests === 1 ? "" : "s"}</span> across{" "}
              {filled.length} DJ{filled.length === 1 ? "" : "s"} ·{" "}
              <span className="text-acid">+{votes} votes</span>
            </>
          )}
        </p>
        <button
          type="submit"
          disabled={filled.length === 0 || pending}
          className="min-h-11 rounded-full border border-acid/45 bg-acid/[0.1] px-6 text-sm font-semibold text-acid transition-colors hover:bg-acid hover:text-basement disabled:opacity-40"
        >
          {pending ? "Adding…" : `Submit ${filled.length === 0 ? "" : `${votes} votes`}`.trim()}
        </button>
      </div>
    </form>
  );
}
