import type { createSupabaseAdminClient } from "./supabase/server.ts";
import { voteDay } from "./dates.ts";

/**
 * Catching a vote farm while it is still running.
 *
 * The "What looks off" panel finds farms after the fact, which means somebody
 * has to be reading it. The night this was built, ten brand-new accounts on
 * throwaway domains voted for one competitor from one network in ten minutes —
 * and the system recorded every one and said nothing until an admin scrolled.
 *
 * This is the in-line version of that signal: same network, same competitor,
 * same day, accounts created that day. Real crowds do not look like this —
 * opening night produced 28 distinct networks for 29 in-room votes, because
 * phones vote on cellular. Returning voters on shared wifi are exempt by the
 * freshness test, so a regular who votes from the venue every week never
 * trips it.
 *
 * The response is deliberately soft-then-hard: the triggering vote is
 * recorded but the voter is told, in plain words, that the pattern is under
 * inspection — and every account in the cluster is flagged, which the vote
 * routes already enforce as a hard stop on their next attempt. Ten slip
 * through free; the eleventh freezes the lot. A false positive costs a warning
 * and a one-click unflag, not a lost vote.
 */

/**
 * Distinct fresh voters allowed per network per DJ per day before the freeze.
 *
 * Was 3, which froze a family of five on one home wifi (Nov 2026): every
 * account email-verified, all voting for the same DJ. Throwaway addresses are
 * already stopped at sign-up (looksDisposable in the vote route), so this only
 * has to catch a crowd of real-inbox accounts from one place, and households
 * and friend groups sit well under ten.
 */
export const CLUSTER_THRESHOLD = 10;

export type ClusterVoteRow = { voter_id: string };
export type ClusterVoterRow = { id: string; created_at: string };

/**
 * The pure test: given today's same-network votes for one competitor and the
 * voters behind them, return every voter id in a fresh-account cluster bigger
 * than the threshold — or nothing.
 *
 * `dayOf` is injected so tests pin behavior without a database or a clock.
 */
export function freshAccountCluster(
  votes: ClusterVoteRow[],
  voters: ClusterVoterRow[],
  today: string,
  dayOf: (iso: string) => string = (iso) => voteDay(new Date(iso)),
  threshold: number = CLUSTER_THRESHOLD,
): string[] {
  const createdToday = new Set(
    voters.filter((v) => dayOf(v.created_at) === today).map((v) => v.id),
  );
  const fresh = [...new Set(votes.map((v) => v.voter_id))].filter((id) =>
    createdToday.has(id),
  );
  return fresh.length > threshold ? fresh : [];
}

export const CLUSTER_FLAG_REASON =
  "auto: fresh-account cluster on one network, votes under inspection";

/** What the voter is told. Shown on the vote confirmation, not buried. */
export const CLUSTER_WARNING =
  "Heads up: a voting pattern on this connection has tripped our review system. These votes are recorded but are being inspected, and votes that don't check out are removed. If this is a mistake, staff at the show can clear it.";

/**
 * Runs the check against the live tables and freezes the cluster if it finds
 * one. Returns true when the current vote is part of a detected cluster.
 *
 * Best-effort by design: this runs after a vote has already been accepted,
 * and a detection hiccup must never turn a recorded vote into an error.
 */
export async function detectAndFlagCluster(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  ipDigest: string | null,
  djId: string,
  today: string,
): Promise<boolean> {
  if (!ipDigest) return false;

  try {
    const { data: sameNetwork } = await supabase
      .from("votes")
      .select("voter_id")
      .eq("dj_id", djId)
      .eq("vote_date", today)
      .eq("ip_hash", ipDigest);
    if (!sameNetwork || sameNetwork.length <= CLUSTER_THRESHOLD) return false;

    const ids = [...new Set(sameNetwork.map((v) => v.voter_id))];
    const { data: voters } = await supabase
      .from("voters")
      .select("id, created_at")
      .in("id", ids);

    const cluster = freshAccountCluster(sameNetwork, voters ?? [], today);
    if (cluster.length === 0) return false;

    // Freeze the whole cluster, not just the newest account — the vote routes
    // refuse flagged voters, so this is what stops the fifth, sixth, seventh.
    // `flagged=false` filter keeps a manual unflag from being re-overwritten
    // only... no: re-flagging after an unflag would fight staff. Only rows not
    // currently flagged are touched, and the reason marks it as automatic.
    await supabase
      .from("voters")
      .update({ flagged: true, flag_reason: CLUSTER_FLAG_REASON })
      .in("id", cluster)
      .eq("flagged", false);

    return true;
  } catch {
    return false;
  }
}
