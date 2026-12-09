/**
 * Whether a vote cast this second would actually be accepted.
 *
 * The `voting_open` setting is a switch staff throw; it says nothing about
 * whether any competitor's 72 hours are still running. During the OPEN DECKS
 * weeks those windows all shut at midnight, and from that moment the vote API
 * refuses everything — but the switch is still on, so the sticky clock went on
 * saying YOU CAN VOTE TODAY above a board that said voting was closed, and
 * every vote button stayed live to hand out an error.
 *
 * So the flag and the clock are combined here, once, and the three pages that
 * gate voting all ask the same question. From round five the format is
 * continuous and there are no windows, so the switch is the whole answer.
 */
export function votingIsLive(
  settings: { voting_open: boolean; current_round: number },
  standings: { voting_opens_at?: string | null; voting_closes_at?: string | null }[],
  now: number = Date.now(),
): boolean {
  if (!settings.voting_open) return false;
  if (settings.current_round > 4) return true;
  return standings.some(
    (s) =>
      s.voting_opens_at &&
      s.voting_closes_at &&
      // Open, not merely scheduled. Under the old rule `voting_opens_at` was
      // stamped at the moment of the draw, so having a value meant the window
      // was running. A week's window is set in advance and starts on the
      // Friday, so a competitor drawn on Wednesday has a start time that has
      // not arrived yet — checking only that it exists would call voting live
      // from the moment the first name came out of the hat.
      new Date(s.voting_opens_at).getTime() <= now &&
      new Date(s.voting_closes_at).getTime() > now,
  );
}


/**
 * When voting next opens, if it hasn't yet.
 *
 * Between a draw and the Friday there is a state the old format never had:
 * competitors on the board, published and shareable, with a window that exists
 * but has not started. "Voting closed" is wrong for that — nothing has closed,
 * it hasn't begun — and the room needs to be told when to come back.
 *
 * Returns the earliest start still ahead, or null when voting is live or over.
 */
export function nextVotingOpen(
  standings: { voting_opens_at?: string | null; voting_closes_at?: string | null }[],
  now: number = Date.now(),
): string | null {
  const ahead = standings
    .map((s) => s.voting_opens_at)
    .filter((o): o is string => Boolean(o) && new Date(o!).getTime() > now)
    .sort();
  return ahead[0] ?? null;
}
