import "server-only";

import type { createSupabaseAdminClient } from "./supabase/server";

/**
 * Putting a competitor back in the hat.
 *
 * A night can go wrong in ways that are nobody's fault: the gear fails, or
 * somebody has to leave. The only options used to be to leave them on a board
 * they never really competed on, or to delete them and lose the sign-up and
 * the signed agreement with it. Neither is what "we'll give you another shot"
 * means.
 *
 * So this unwinds the draw and leaves everything else alone. They come off the
 * board, their week's votes are removed, their window is cleared, and their
 * entry goes back to pending so the next draw can pull them like anybody else.
 *
 * Three things are deliberately kept:
 *
 *   - The sign-up row and its signature. They agreed to the terms once, and
 *     making them sign again to fix our technical problem would be absurd. The
 *     agreement is the one record that must never be rewritten.
 *   - The DJ row itself, set to `withdrawn` rather than deleted. Their photo,
 *     bio and links survive, so being redrawn restores the profile they
 *     already have rather than starting from an empty one.
 *   - Everything needed to explain the decision later, returned as `detail`
 *     for the caller to write into the audit log.
 *
 * The votes have to go. Carrying a previous week's count into a new one would
 * hand them a head start over everybody drawn alongside them, which is a
 * different unfairness from the one this is fixing.
 *
 * The database work lives here rather than in the server action so that the
 * action and any one-off correction run by hand are the same code. A repair
 * script that reimplements this is a script that forgets the tally.
 */

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

export type ReturnOutcome = {
  ok: boolean;
  message: string;
  /** For the audit log, and for the caller to revalidate the right pages. */
  detail: Record<string, unknown>;
  slug?: string;
};

/**
 * Removes every vote a DJ has, and zeroes their tally. Shared by putting a DJ
 * back in the hat and moving them to another night: either way a fresh start
 * can't carry the old count. Returns how many there were, for the log.
 */
export async function clearDjVotes(
  supabase: Supabase,
  djId: string,
): Promise<{ voteCount: number; totalBefore: number } | { error: string }> {
  // Counted before they are removed, so the log can say how many.
  const { count: voteCount } = await supabase
    .from("votes")
    .select("*", { count: "exact", head: true })
    .eq("dj_id", djId);

  const { data: tally } = await supabase
    .from("vote_tallies")
    .select("total_votes")
    .eq("dj_id", djId)
    .maybeSingle();
  const totalBefore = (tally?.total_votes as number | undefined) ?? 0;

  // Cast votes first, then the tally. The tally trigger only fires on insert,
  // so a delete leaves the total untouched and it has to be zeroed by hand —
  // the same rule that governed the week one cluster review.
  const { error: voteError } = await supabase.from("votes").delete().eq("dj_id", djId);
  if (voteError) return { error: voteError.message };

  await supabase.from("vote_tallies").update({ total_votes: 0, today_votes: 0 }).eq("dj_id", djId);
  return { voteCount: voteCount ?? 0, totalBefore };
}

export async function performReturnToHat(
  supabase: Supabase,
  djId: string,
  reason: string,
): Promise<ReturnOutcome> {
  const { data: dj } = await supabase
    .from("djs")
    .select("id, stage_name, slug, status, voting_opens_at, voting_closes_at")
    .eq("id", djId)
    .maybeSingle();
  if (!dj) return { ok: false, message: "That competitor is gone.", detail: {} };

  const cleared = await clearDjVotes(supabase, djId);
  if ("error" in cleared) {
    return { ok: false, message: `Couldn't remove their votes: ${cleared.error}`, detail: {} };
  }
  const { voteCount, totalBefore } = cleared;

  // Off the board, and off any clock. A cleared window is what lets the next
  // draw give them the new week's one — `open_week_voting_for` only writes
  // when `voting_opens_at` is null.
  const { error: djError } = await supabase
    .from("djs")
    .update({ status: "withdrawn", voting_opens_at: null, voting_closes_at: null })
    .eq("id", djId);
  if (djError) {
    return {
      ok: false,
      message: `Couldn't take them off the board: ${djError.message}`,
      detail: {},
    };
  }

  // Back in the hat. `dj_id` is cleared so the draw does not treat them as
  // already on the board, and `drawn_at` goes with it so the entry reads as
  // waiting rather than as a draw that happened.
  const { data: entry } = await supabase
    .from("signups")
    .select("id, stage_name")
    .eq("dj_id", djId)
    .maybeSingle();

  let backInHat = false;
  if (entry) {
    const { error } = await supabase
      .from("signups")
      .update({ status: "pending", dj_id: null, drawn_at: null, drawn_event_id: null })
      .eq("id", entry.id);
    backInHat = !error;
  }

  return {
    ok: true,
    slug: dj.slug as string,
    detail: {
      returned_to_hat: dj.stage_name,
      dj_id: djId,
      reason,
      votes_removed: voteCount ?? 0,
      tally_before: totalBefore,
      previous_status: dj.status,
      previous_window: {
        opens: dj.voting_opens_at,
        closes: dj.voting_closes_at,
      },
      signup_reopened: backInHat,
    },
    message: backInHat
      ? `${dj.stage_name} is back in the hat. ${voteCount ?? 0} ${
          voteCount === 1 ? "vote" : "votes"
        } removed, profile kept for when they're drawn again.`
      : `${dj.stage_name} is off the board and their ${voteCount ?? 0} votes are removed, but no sign-up entry was found to reopen — add them to the hat by hand.`,
  };
}
