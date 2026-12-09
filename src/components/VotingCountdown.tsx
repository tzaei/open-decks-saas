"use client";

import { useEffect, useState } from "react";

/**
 * A competitor's 72 hours, ticking.
 *
 * During the OPEN DECKS rounds each name on the board has its own deadline, and
 * a static "voting closes Saturday" tells you nothing at 11pm on Friday. The
 * clock is the whole point: it turns "I'll vote later" into "I'll vote now",
 * which is the behavior the format depends on.
 *
 * Rendered client-side and only after mount. The server and the browser are in
 * different timezones and, more importantly, at different instants — printing a
 * remaining time during SSR guarantees a hydration mismatch and a number that
 * is already stale by the time anyone reads it. Nothing renders until the first
 * client tick, so the row simply has no countdown for one frame.
 *
 * The tick rate follows the urgency: once a minute normally, once a second
 * inside the final hour, where the seconds are the message.
 */
function remaining(closesAt: string): number {
  return new Date(closesAt).getTime() - Date.now();
}

export function VotingCountdown({
  closesAt,
  pending = false,
  compact = false,
}: {
  closesAt: string | null;
  /** True while the week's window is still ahead. Decided by the page. */
  pending?: boolean;
  /** Just the remaining time. For places that already show the deadline. */
  compact?: boolean;
}) {
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!closesAt) return;

    let timer: ReturnType<typeof setTimeout>;

    // The first reading is taken by the tick itself, scheduled immediately,
    // rather than by a setState in the effect body. Same value on screen, one
    // fewer cascading render — and the clock is a subscription to something
    // outside React, which is what an effect is for.
    const tick = () => {
      const ms = remaining(closesAt);
      setLeft(ms);
      if (ms <= 0) return;
      timer = setTimeout(tick, ms < 3_600_000 ? 1_000 : 30_000);
    };

    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [closesAt]);

  // Nothing once the window has passed, rather than a "voting closed" badge.
  // After the OPEN DECKS rounds the format switches to continuous voting and
  // every stored deadline is in the past — a badge would then be telling the
  // whole board that voting had stopped, on a night when it hadn't.
  // Nothing while the week is still ahead: a countdown to the close of a
  // window that has not opened tells the room to hurry for something they
  // cannot do yet.
  if (pending) return null;
  if (!closesAt || left === null || left <= 0) return null;

  const totalSeconds = Math.floor(left / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  // Under an hour the seconds are what people are reacting to; above it they
  // are noise, and a digit flickering on every row is just distracting. Past
  // half a day the minutes go too — nobody decides anything differently over
  // "75h 17m" than over "75h", and the two extra words were pushing the pill
  // wide enough to crowd everything else on the row.
  const value =
    hours >= 12
      ? `${hours}h`
      : hours >= 1
        ? `${hours}h ${minutes}m`
        : `${minutes}m ${String(seconds).padStart(2, "0")}s`;

  // The deadline itself, said out loud. It was only ever in a `title`
  // attribute, which a phone cannot show — and a phone is where this is read.
  // "47h left" tells you to hurry; "closes Sat 12:00 AM" tells you when.
  // Windows always close on the stroke of midnight, so the minutes are always
  // ":00" — three characters that say nothing. Stripped after formatting
  // rather than by checking the hour, so it stays right for a reader in a
  // half-hour-offset timezone, where the local minute isn't Denver's.
  const closesLabel = new Date(closesAt)
    .toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(":00", "");

  // The last six hours are the ones worth shouting about.
  const urgent = left < 6 * 3_600_000;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-[0.56rem] uppercase tracking-[0.14em] ${
        urgent
          ? "border-haze/50 bg-haze/[0.08] text-haze"
          : "border-acid/35 bg-acid/[0.06] text-acid"
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${urgent ? "animate-pulse bg-haze" : "bg-acid"}`}
      />
      <span className="tabular-nums">{value}</span> left
      {!compact && <> · closes {closesLabel} MT</>}
    </span>
  );
}
