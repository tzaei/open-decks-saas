/**
 * Flag counts, in the same words on Votes, Voters and Flagged:
 * "1 flagged account · can't vote until cleared".
 */
export function flagSummary(accounts: number, votesCounting: number): string {
  if (accounts === 0) return "No flagged accounts";
  return `${accounts} flagged ${accounts === 1 ? "account" : "accounts"} · can't vote until cleared${
    votesCounting > 0 ? ` · ${votesCounting} earlier ${votesCounting === 1 ? "vote" : "votes"} on record` : ""
  }`;
}

/** The reasons staff pick from when flagging an account by hand (Voters page). */
export const FLAG_REASONS = [
  "Same person voting with several emails",
  "Fake or throwaway email address",
  "Votes look like a computer, not a person",
  "A DJ or a fan reported it",
] as const;

/**
 * What a hand flag stores: "manual review: <why>". The Flagged page shows the
 * part after the colon as the reason given.
 */
export const MANUAL_FLAG = "manual review";
