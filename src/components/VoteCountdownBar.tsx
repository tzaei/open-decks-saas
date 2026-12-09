"use client";

import { useEffect, useState } from "react";
import { useVote } from "./VoteProvider";
import { nextVoteUnlock } from "@/lib/dates";

/**
 * The persistent vote clock. Sticks to the top of the page so the answer to
 * "can I vote right now?" is always one glance away, whether you're at the
 * hero or three sections down.
 *
 * Two states, and they say different things on purpose: before you've voted
 * it's an invitation, after you've voted it's a countdown to the next one —
 * which is the whole mechanic of a daily vote.
 */
export function VoteCountdownBar({
  banner,
  /**
   * Whether this bar sticks itself to the top.
   *
   * Off on the home page, where it shares a sticky wrapper with the nav that
   * appears under it — two elements each stuck to `top-0` land on top of one
   * another instead of stacking, so only the outer one may do the sticking.
   */
  sticky = true,
}: {
  banner?: string | null;
  sticky?: boolean;
}) {
  const { votedToday, votingOpen } = useVote();
  const [remaining, setRemaining] = useState<string | null>(null);

  useEffect(() => {
    // Client-only: the unlock depends on venue time, and rendering it on the
    // server would ship a value that is already stale when it arrives.
    const tick = () => setRemaining(untilUnlock());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  const frame = `border-b border-smoke-2 bg-basement/95 backdrop-blur-sm${
    sticky ? " sticky top-0 z-40" : ""
  }`;

  if (!votingOpen) {
    return (
      <div className={frame}>
        <p className="mx-auto max-w-6xl px-5 py-2.5 text-center font-mono text-[0.68rem] uppercase tracking-[0.16em] text-bone-dim">
          Voting is closed right now
        </p>
      </div>
    );
  }

  return (
    <div className={frame}>
      {/* One line, always — the state and its clock belong together, and a bar
          that wraps to two rows eats the top of every screen on a phone. */}
      <p className="mx-auto flex max-w-6xl items-center justify-center gap-2 px-4 py-2.5 text-center font-mono text-[0.6rem] uppercase tracking-[0.14em] sm:gap-3 sm:text-[0.68rem] sm:tracking-[0.16em]">
        {votedToday ? (
          <>
            <span className="whitespace-nowrap text-acid">✓ You voted today</span>
            <span aria-hidden="true" className="text-smoke-2">
              ·
            </span>
            <span className="whitespace-nowrap text-gold">
              Next vote {remaining ?? "-"}
            </span>
          </>
        ) : (
          <>
            <span className="whitespace-nowrap text-haze">
              You can vote today
            </span>
            <span aria-hidden="true" className="text-smoke-2">
              ·
            </span>
            <span className="whitespace-nowrap text-gold">
              Open until {remaining ?? "-"}
            </span>
          </>
        )}
      </p>

      {banner && (
        <p className="border-t border-smoke-2 bg-smoke px-5 py-2 text-center font-mono text-[0.65rem] uppercase tracking-[0.14em] text-bone-dim">
          {banner}
        </p>
      )}
    </div>
  );
}

/**
 * When the next vote actually unlocks.
 *
 * This used to count down to Denver midnight with its own hand-rolled clock —
 * a second definition of the voting day that knew nothing about the show-night
 * rule. The night the rule shipped, this bar told anyone who voted during the
 * set they could vote again in ninety minutes, when the truth was Friday. Two
 * definitions of the same thing means one of them is wrong; there is now one,
 * in `lib/dates`, and both the bar and the API answer from it.
 *
 * Past a day out the countdown stops being useful — "in 26h 12m" is arithmetic
 * homework — so it names the moment instead.
 */
function untilUnlock(now: Date = new Date()): string {
  const at = nextVoteUnlock(now);
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return "any moment";

  if (ms >= 18 * 3_600_000) {
    return at
      .toLocaleString("en-US", {
        timeZone: "America/Denver",
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      })
      .replace(":00", "");
  }

  const totalMinutes = Math.floor(ms / 60_000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
