"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { addDoorVotes } from "../actions";

/**
 * Guests at the door, entered as a number rather than tapped one at a time.
 *
 * A group of six arriving for the same DJ was six taps on a phone in a dark
 * doorway, with no way to tell a mis-tap from a real one and no way to undo.
 * Typing the number is one action, and it says what actually happened — six
 * people showed up for this DJ — with the doubling left to the machine.
 *
 * Whoever is working the door is not looking at the screen when they press
 * this; they are looking at the person in front of them. So the confirmation
 * has to survive a glance taken a second later: the card says what it counted,
 * in words, until it is replaced by the next one.
 */
export function DoorButton({
  djId,
  djName,
}: {
  djId: string;
  djName: string;
}) {
  const [pending, start] = useTransition();
  const [guests, setGuests] = useState("");
  const [flash, setFlash] = useState<{ guests: number; votes: number; n: number } | null>(
    null,
  );
  const seq = useRef(0);

  const parsed = Number(guests);
  const valid = Number.isInteger(parsed) && parsed > 0 && parsed <= 200;

  // Clear the confirmation on its own, but never while another one is landing
  // — a second add restarts the clock rather than inheriting the first's.
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => {
      setFlash((f) => (f && f.n === flash.n ? null : f));
    }, 6000);
    return () => clearTimeout(id);
  }, [flash]);

  function submit() {
    if (!valid || pending) return;
    const fd = new FormData();
    fd.set("dj_id", djId);
    fd.set("guests", String(parsed));
    start(async () => {
      await addDoorVotes(fd);
      seq.current += 1;
      setFlash({ guests: parsed, votes: parsed * 2, n: seq.current });
      setGuests("");
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {/* Keyed on the sequence number so adding again re-runs the animation
          rather than leaving a stale banner sitting there. */}
      {flash && (
        <p
          key={flash.n}
          role="status"
          className="door-flash flex flex-wrap items-center gap-x-2 rounded-lg border border-acid/50 bg-acid/[0.12] px-3 py-2 text-sm text-acid font-medium"
        >
          <span aria-hidden="true">✓</span>
          <span className="font-bold">
            {flash.guests} guest{flash.guests === 1 ? "" : "s"}
          </span>
          <span className="opacity-70">·</span>
          <span className="font-bold">+{flash.votes} votes</span>
          <span className="opacity-70">counted for {djName}</span>
        </p>
      )}

      <label className="text-sm text-bone-dim font-medium">
        Guests here for {djName}
      </label>
      <div className="flex gap-2">
        <input
          type="number"
          inputMode="numeric"
          // Zero, not one. With a floor of 1 the stepper's down arrow clamps
          // there, so a number typed by mistake could not be walked back to
          // nothing without reloading the page.
          min={0}
          max={200}
          value={guests}
          onChange={(e) => setGuests(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="0"
          aria-label={`Number of guests here for ${djName}`}
          className="w-20 shrink-0 rounded-xl border border-bone/20 bg-basement px-3 py-3 text-center font-mono text-lg font-bold text-bone outline-none focus:border-acid"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!valid || pending}
          className="flex-1 rounded-xl border border-acid/40 bg-acid/[0.08] px-4 py-3 text-sm font-semibold text-acid transition-all active:scale-95 disabled:opacity-40"
        >
          {pending
            ? "Adding…"
            : valid
              ? `Add ${parsed} guest${parsed === 1 ? "" : "s"} · +${parsed * 2} votes`
              : "Add guests"}
        </button>
      </div>
    </div>
  );
}
