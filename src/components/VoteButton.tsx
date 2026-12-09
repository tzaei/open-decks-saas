"use client";

import { useVote } from "./VoteProvider";

/**
 * The vote control for one DJ. It knows nothing about email or verification —
 * it asks the provider to start a vote and reflects whatever state comes back.
 */
export function VoteButton({
  djId,
  djName,
  variant = "grid",
  label,
  compactLabel,
  opensAt,
  closed = false,
  look = "classic",
}: {
  djId: string;
  djName: string;
  variant?: "grid" | "profile";
  /** Accessible name. Defaults to "Vote for {djName}". */
  label?: string;
  /** Visible text when idle. Defaults to "Vote". */
  compactLabel?: string;
  /**
   * This DJ's own window start, when it is still ahead.
   *
   * It has to be per competitor. The provider carries one value — the next
   * window opening anywhere — and reading that here told every DJ on the site
   * that voting opened Friday, including week one's, whose window closed days
   * ago. A finished competitor is closed, not pending, and the two must never
   * be confused: one invites a vote that cannot be cast.
   */
  opensAt?: string | null;
  /**
   * This DJ's own window has already run.
   *
   * The global `votingOpen` flag only says whether *some* window is open. The
   * moment week two opened it became true for the whole site, and every week
   * one card — voting long finished — rendered a live "Vote for this DJ"
   * button. The API refused those votes, so the count was never wrong, but the
   * page was inviting people to cast them.
   */
  closed?: boolean;
  /** "neon" is the Season 2 card: outlined tube button, same states. */
  look?: "classic" | "neon";
}) {
  const { startVote, pendingDjId, votedDjId, votedToday, votingOpen } = useVote();

  const neon = look === "neon";
  const pill = (tone: string) =>
    neon
      ? `flex min-h-12 items-center justify-center rounded-full border px-3 text-center font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] ${tone}`
      : "";

  const isPending = pendingDjId === djId;
  const isThisDj = votedDjId === djId;

  // Their own window, before the site-wide flag. A finished week is closed
  // whatever else is running.
  if (closed) {
    return (
      <p className={neon ? pill("border-bone/15 text-bone-dim") : "rounded-full border border-smoke-2 px-4 py-2.5 text-center font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim"}>
        Voting closed
      </p>
    );
  }

  /* Their own window hasn't started: say when, whatever the site-wide switch
     says. With the switch on, a drawn DJ waiting for Friday showed a live Vote
     button that the server then refused. */
  // Callers pass opensAt only while the window is still ahead.
  if (opensAt) {
    const opens = new Date(opensAt).toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    });
    return (
      <p className={neon ? pill("border-amber/45 text-[#ffd9b0]") : "rounded-full border border-gold/45 bg-gold/[0.07] px-4 py-2.5 text-center font-mono text-[0.62rem] uppercase tracking-[0.16em] text-gold"}>
        {neon ? "Opens" : "Voting opens"} {opens.replace(":00", "")}
      </p>
    );
  }

  if (!votingOpen) {
    /* Drawn, but the week has not opened yet.
       Between the draw and the Friday these competitors are on the board with
       a window that exists and has not started. "Voting closed" is wrong for
       that in both directions — nothing closed, and it implies there is
       nothing to come back for. */
    /* Only this DJ's own pending window. `opensAt` is passed as null for a
       competitor whose week has closed, so they fall through to "closed"
       rather than borrowing another week's opening. When no per-DJ value is
       given at all there is nothing to promise, so it stays closed too. */
    if (opensAt) {
      const opens = new Date(opensAt).toLocaleString("en-US", {
        timeZone: "America/Denver",
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      });
      return (
        <p className="rounded-full border border-gold/45 bg-gold/[0.07] px-4 py-2.5 text-center font-mono text-[0.62rem] uppercase tracking-[0.16em] text-gold">
          Voting opens {opens}
        </p>
      );
    }

    return (
      <p className="rounded-full border border-smoke-2 px-4 py-2.5 text-center font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim">
        Voting closed
      </p>
    );
  }

  if (isThisDj) {
    return (
      <p className={neon ? pill("border-acid/60 bg-acid/10 text-acid") : "rounded-full border border-acid/50 bg-acid/10 px-4 py-2.5 text-center font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-acid"}>
        ✓ Your vote today
      </p>
    );
  }

  const locked = votedToday && !isThisDj;
  const visible = isPending
    ? "One sec…"
    : locked
      ? "Voted today"
      : (compactLabel ?? "Vote");

  // The accessible name has to contain the visible text, or voice control
  // ("click Vote for this DJ") can't reach the button it's looking at.
  const accessibleName = label ?? `${visible}, ${djName}`;

  return (
    <button
      type="button"
      onClick={() => startVote(djId, djName)}
      disabled={isPending || locked}
      aria-label={accessibleName}
      title={
        locked
          ? "You've used today's vote. Come back after midnight Denver time."
          : undefined
      }
      className={
        neon
          ? "neon-button flex min-h-12 w-full items-center justify-center rounded-full bg-transparent px-3 font-mono text-[0.7rem] font-extrabold uppercase tracking-[0.18em] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
          : variant === "profile"
          ? "ring-haze w-full rounded-full bg-haze px-8 py-4 font-mono text-sm font-bold uppercase tracking-[0.2em] text-basement transition-transform hover:scale-[1.02] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-smoke-2 disabled:text-bone-dim disabled:shadow-none disabled:hover:scale-100"
          : "w-full text-balance rounded-full bg-haze px-3 py-2.5 font-mono text-[0.62rem] font-bold uppercase leading-tight tracking-[0.14em] text-basement transition-transform hover:scale-[1.02] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-smoke-2 disabled:text-bone-dim disabled:hover:scale-100"
      }
    >
      {visible}
    </button>
  );
}
