import Link from "next/link";

import type { WarehouseEvent } from "@/lib/types";

/**
 * The strip along the top of the site, once voting is over.
 *
 * It replaced a vote clock. Through the OPEN DECKS weeks the only question
 * worth answering at a glance was "can I vote right now?", and the bar
 * answered it with a countdown. From the challenger nights on there is nothing
 * to vote on — the rounds are scored by three judges and by who fills the
 * room — so a bar reading "You can vote today" was the site inviting people to
 * do something it would refuse.
 *
 * The question that replaced it is "which Wednesday, and what happens on it",
 * so that is what this says. A server component with no clock in it: the
 * answer changes once a week, not once a second.
 */
export function NextNightBar({
  event,
  banner,
}: {
  /** The next night on the calendar, or null once the season is done. */
  event: WarehouseEvent | null;
  /** The venue's own line, when there is one set. */
  banner?: string | null;
}) {
  if (!event && !banner) return null;

  const when = event
    ? new Date(event.starts_at).toLocaleDateString("en-US", {
        timeZone: "America/Denver",
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    : null;
  const doors = event
    ? new Date(event.doors_at ?? event.starts_at).toLocaleTimeString("en-US", {
        timeZone: "America/Denver",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="border-b border-smoke-2 bg-basement">
      {event && (
        <p className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-2.5 text-center font-mono text-[0.6rem] uppercase tracking-[0.14em] sm:gap-x-3 sm:text-[0.68rem] sm:tracking-[0.16em]">
          <span className="whitespace-nowrap text-haze">Next up</span>
          <span aria-hidden="true" className="text-smoke-2">
            ·
          </span>
          <Link
            href="/shows"
            className="whitespace-nowrap text-bone underline decoration-smoke-2 underline-offset-4 hover:text-gold"
          >
            {event.label}
          </Link>
          <span aria-hidden="true" className="text-smoke-2">
            ·
          </span>
          <span className="whitespace-nowrap text-gold">
            {when}, doors {doors}
          </span>
        </p>
      )}

      {banner && (
        <p className="border-t border-smoke-2 bg-smoke px-5 py-2 text-center font-mono text-[0.65rem] uppercase tracking-[0.14em] text-bone-dim">
          {banner}
        </p>
      )}
    </div>
  );
}
