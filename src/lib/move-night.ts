import "server-only";

import { denverNightOf } from "./dates";
import { DEFAULT_VOTE_HOURS, drawNightWindow, movableNights, type MovableEvent, type MoveNight } from "./draw-night";

export { movableNights, type MoveNight };
import { clearDjVotes } from "./return-to-hat";
import type { createSupabaseAdminClient } from "./supabase/server";

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

/**
 * Moving a drawn DJ to another Open Decks night: a guaranteed second shot.
 *
 * It will happen: someone plays, then life falls apart, and they never knew
 * they were meant to rally votes. Putting them back in the hat makes them
 * hope to be drawn again; this gives them a set night instead.
 *
 * They stay drawn and on the board, now on the chosen night: its line-up, its
 * voting window. Their old votes go (a fresh start can't carry the old count),
 * and their voting emails are reset so "Voting is open", the daily reminders
 * and "Voting closed" go again for the new window. The agreement and profile
 * are untouched. Only Open Decks nights still to vote can be chosen.
 */

/** The voting emails a move resets, so they go again for the new window. */
const VOTING_KINDS = ["voting_open", "daily", "final_hours", "closed"];

export type MoveOutcome = { ok: boolean; message: string; detail: Record<string, unknown>; slug?: string };

export async function performMoveToNight(
  supabase: Supabase,
  djId: string,
  eventId: string,
  reason: string,
  nowMs: number,
  voteHours: number = DEFAULT_VOTE_HOURS,
): Promise<MoveOutcome> {
  const { data: dj } = await supabase
    .from("djs")
    .select("id, stage_name, slug, status, season, voting_opens_at, voting_closes_at")
    .eq("id", djId)
    .maybeSingle();
  if (!dj) return { ok: false, message: "That DJ is gone.", detail: {} };

  const { data: entry } = await supabase
    .from("signups")
    .select("id, drawn_event_id")
    .eq("dj_id", djId)
    .maybeSingle();
  if (!entry) return { ok: false, message: `${dj.stage_name} has no sign-up entry to move.`, detail: {} };

  const { data: events } = await supabase
    .from("events")
    .select("id, label, kind, starts_at, status, hidden, vote_opens_at, vote_closes_at")
    .eq("season", dj.season as number);
  const target = movableNights((events ?? []) as MovableEvent[], nowMs, entry.drawn_event_id as string | null).find((n) => n.id === eventId);
  if (!target) return { ok: false, message: "That night can't take a DJ: it's not an Open Decks night still to vote. Refresh and pick again.", detail: {} };
  const from = ((events ?? []) as MovableEvent[]).find((e) => e.id === entry.drawn_event_id);

  // The night's window, set the usual way if nobody has drawn on it yet.
  let opensAt = target.opensAt;
  let closesAt = target.closesAt;
  if (!opensAt || !closesAt) {
    const usual = drawNightWindow(denverNightOf(target.startsAt), voteHours);
    await supabase
      .from("events")
      .update({ vote_opens_at: usual.opensAt, vote_closes_at: usual.closesAt })
      .eq("id", target.id)
      .is("vote_opens_at", null)
      .is("vote_closes_at", null);
    const { data: fresh } = await supabase.from("events").select("vote_opens_at, vote_closes_at").eq("id", target.id).maybeSingle();
    opensAt = (fresh?.vote_opens_at as string | null) ?? usual.opensAt;
    closesAt = (fresh?.vote_closes_at as string | null) ?? usual.closesAt;
  }

  const cleared = await clearDjVotes(supabase, djId);
  if ("error" in cleared) return { ok: false, message: `Couldn't clear their old votes: ${cleared.error}`, detail: {} };

  const { error: djError } = await supabase
    .from("djs")
    .update({ status: "active", voting_opens_at: opensAt, voting_closes_at: closesAt, entered_at: new Date(nowMs).toISOString() })
    .eq("id", djId);
  if (djError) return { ok: false, message: `Couldn't move them: ${djError.message}`, detail: {} };

  const { error: entryError } = await supabase.from("signups").update({ status: "drawn", drawn_event_id: target.id }).eq("id", entry.id);
  if (entryError) return { ok: false, message: `Couldn't move their entry: ${entryError.message}`, detail: {} };

  // So the voting emails go again, for the new night's window.
  await supabase.from("auto_emails").delete().eq("dj_id", djId).in("kind", VOTING_KINDS);

  return {
    ok: true,
    slug: dj.slug as string,
    detail: {
      moved_to_night: target.label,
      moved_from_night: from?.label ?? null,
      dj: dj.stage_name,
      dj_id: djId,
      reason,
      votes_removed: cleared.voteCount,
      tally_before: cleared.totalBefore,
      previous_window: { opens: dj.voting_opens_at, closes: dj.voting_closes_at },
      new_window: { opens: opensAt, closes: closesAt },
    },
    message: `${dj.stage_name} is now on ${target.label}. ${cleared.voteCount} old ${cleared.voteCount === 1 ? "vote" : "votes"} cleared; their voting emails will go again for the new night. Reply to them so they know.`,
  };
}
