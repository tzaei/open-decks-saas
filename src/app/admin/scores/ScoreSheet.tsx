"use client";

import { useState } from "react";

import { ScoreRow, type SavedScore } from "./ScoreRow";

/**
 * The night's list, with a way to get to one name quickly.
 *
 * Twenty competitors is more than fits on a phone, and a manager entering
 * scores is looking for the one DJ who has just come off, not reading the
 * list. Typing three letters of a name is faster than scrolling past nineteen
 * other people in a dark room.
 *
 * The filter is presentation only. Every row is still its own form and still
 * saves on its own; hiding a row does not discard anything typed into it,
 * because the rows are not unmounted — they are the same forms, and React
 * keeps their state as long as their keys hold.
 */

export type SheetRow = {
  id: string;
  stageName: string;
  score: SavedScore;
  /** Checked in at the door for this night. */
  here: boolean;
  /** On the bill and did not turn up. */
  noShow?: boolean;
};

export function ScoreSheet({
  eventId,
  rows,
}: {
  eventId: string;
  rows: SheetRow[];
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const matches = (name: string) => !needle || name.toLowerCase().includes(needle);
  const shown = rows.filter((r) => matches(r.stageName)).length;

  return (
    <div>
      {/* Said once, above the list, in the words a manager needs. The column
          header says "Guests" and the box says "heads", but the mistake this
          prevents costs a competitor double their door score, so it is worth
          a sentence as well. */}
      <p className="mb-3 rounded-lg border border-gold/25 bg-gold/[0.05] px-3.5 py-2.5 text-sm leading-relaxed text-bone">
        <strong className="text-bone">Crowd</strong>{" "}is the judges&rsquo; mark
        for working the room, scored like the other three.{" "}
        <strong className="text-gold">Guests is a head count</strong> — how many
        people came through the door for them, not the points. Each guest is
        worth <strong className="text-gold">2 points</strong> and the total does
        the doubling for you.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a DJ"
          className="min-w-0 flex-1 basis-56 rounded-lg border border-bone/15 bg-basement px-3.5 py-2.5 text-sm text-bone outline-none placeholder:text-bone-dim/50 focus:border-haze"
        />
        {needle && (
          <button
            type="button"
            onClick={() => setQ("")}
            className="rounded-full border border-bone/25 px-3.5 py-2 text-sm text-bone-dim hover:text-bone font-medium"
          >
            Clear · {shown} shown
          </button>
        )}
      </div>

      {/* The header row, so four unlabeled boxes are not four unlabeled boxes
          on the tenth competitor of the night. */}
      <div className="hidden flex-wrap items-end gap-x-3 border-b border-bone/15 pb-2 sm:flex">
        <span className="min-w-0 flex-1 basis-40 text-sm text-bone-dim font-medium">
          Competitor
        </span>
        <span className="w-[4.2rem] shrink-0 text-center text-sm text-bone-dim font-medium">
          J1
        </span>
        <span className="w-[4.2rem] shrink-0 text-center text-sm text-bone-dim font-medium">
          J2
        </span>
        <span className="w-[4.2rem] shrink-0 text-center text-sm text-bone-dim font-medium">
          J3
        </span>
        <span className="w-[4.2rem] shrink-0 text-center text-sm text-bone-dim font-medium">
          Crowd
        </span>
        <span className="w-[4.2rem] shrink-0 text-center text-sm text-gold font-medium">
          Guests ×2
        </span>
        <span className="w-[4.2rem] shrink-0 text-center text-sm text-gold font-medium">
          Total
        </span>
        <span className="w-[4.6rem] shrink-0" />
      </div>

      {rows.map((row) => (
        /* Hidden with CSS rather than removed from the tree. Unmounting a
           filtered-out row would throw away numbers somebody had typed but not
           saved, which is the one thing this page must never do. */
        <div key={row.id} hidden={!matches(row.stageName)}>
          <ScoreRow
            eventId={eventId}
            djId={row.id}
            stageName={row.stageName}
            score={row.score}
            here={row.here}
            noShow={row.noShow}
          />
        </div>
      ))}

      {shown === 0 && (
        <p className="py-6 text-center text-sm text-bone-dim">
          Nobody on this night matches “{q}”.
        </p>
      )}
    </div>
  );
}
