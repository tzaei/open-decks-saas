import { z } from "zod";

/**
 * Voting rules, as pure decisions.
 *
 * The route handlers do the I/O; everything that decides *whether* a vote is
 * allowed lives here so it can be tested without a database. The rules are the
 * part that must not be wrong — a bug here either lets someone vote twice or
 * turns away a real person standing in the venue.
 */

export const voteRequestSchema = z.object({
  djId: z.string().uuid("That DJ doesn't look right. Try picking again."),
  email: z.email("That email address doesn't look right.").optional(),
  turnstileToken: z.string().min(1).optional(),
  /**
   * Ticked the one consent box (CONSENT_TEXT in voter-consent.ts): a reminder
   * each day voting is open, plus OPEN DECKS and Warehouse news.
   */
  marketingOptIn: z.boolean().optional(),
});

export const verifyRequestSchema = z.object({
  email: z.email("That email address doesn't look right."),
  code: z
    .string()
    .regex(/^\d{6}$/, "The code is six digits, check the email again."),
});

export type VoteOutcome =
  | { status: "recorded" }
  | { status: "verification_sent" }
  | { status: "already_voted"; unlocksIn: string }
  | { status: "closed"; reason: string }
  | { status: "needs_email" }
  | { status: "rate_limited" };

export type VoterState = {
  exists: boolean;
  verified: boolean;
  /** The Denver date of this voter's most recent vote, if any. */
  lastVoteDate: string | null;
};

export type VotingContext = {
  votingOpen: boolean;
  /** Today in America/Denver, YYYY-MM-DD. */
  today: string;
  /** New voter registrations already seen from this IP today. */
  ipRegistrationsToday: number;
  ipRegistrationCap: number;
};

/**
 * The single source of truth for "can this vote land right now".
 *
 * Note what is deliberately *not* here: any hard block on the IP address.
 * The Warehouse's own wifi will produce dozens of legitimate votes from one
 * address on a show night, and blocking that would kill exactly the votes the
 * competition most wants. The IP only throttles how many brand-new email
 * registrations can come from one address in a day.
 */
export function decideVote(
  voter: VoterState,
  ctx: VotingContext,
  hasEmail: boolean,
): VoteOutcome {
  if (!ctx.votingOpen) {
    return {
      status: "closed",
      reason: "Voting is closed right now. Check the schedule for the next night.",
    };
  }

  // A known, verified voter never has to prove themselves again.
  if (voter.exists && voter.verified) {
    if (voter.lastVoteDate === ctx.today) {
      return { status: "already_voted", unlocksIn: "" };
    }
    return { status: "recorded" };
  }

  if (!hasEmail) return { status: "needs_email" };

  // Only *new* registrations are throttled. Returning voters are unaffected,
  // which is what keeps a packed room on one wifi voting normally.
  if (!voter.exists && ctx.ipRegistrationsToday >= ctx.ipRegistrationCap) {
    return { status: "rate_limited" };
  }

  return { status: "verification_sent" };
}

/**
 * Cap on brand-new email registrations per IP per day.
 *
 * 25 is chosen to sit above a realistic night and below a scripted one. The
 * Warehouse holds a few hundred people, but only a fraction register from
 * venue wifi on any given night, and most are returning voters who never touch
 * this limit. Anything above 25 first-time signups from a single address in one
 * day is worth a human look, so it is flagged rather than silently dropped.
 * Adjustable from settings without a deploy.
 */
export const DEFAULT_IP_REGISTRATION_CAP = 25;

/** Disposable-domain heuristic. Advisory only — it flags, it never blocks. */
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "10minutemail.com",
  "tempmail.com",
  "throwawaymail.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "temp-mail.org",
  // Seen in the wild on this competition: the Aug 6 vote farm registered ten
  // accounts on these inside ten minutes.
  "web-library.net",
  "beganment.com",
]);

export function looksDisposable(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1];
  return domain ? DISPOSABLE_DOMAINS.has(domain) : false;
}

/** Verification codes are short-lived: long enough to switch apps, not longer. */
export const CODE_TTL_MINUTES = 20;

export function codeExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + CODE_TTL_MINUTES * 60_000);
}

export function isTokenUsable(
  token: { expires_at: string; consumed_at: string | null },
  now: Date = new Date(),
): boolean {
  if (token.consumed_at) return false;
  return new Date(token.expires_at).getTime() > now.getTime();
}
