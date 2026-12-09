import "server-only";

import { denverNightOf } from "./dates";
import { drawTarget, type CalendarNight, type DrawTarget } from "./draw-night";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Which night a check-in or draw right now belongs to (see `drawTarget`),
 * read from the calendar. The Check-in & draw page, the check-in and the draw
 * all ask this, so they always agree. Null when the calendar can't be read.
 */
export async function loadDrawTarget(season: number, nowMs: number): Promise<DrawTarget | null> {
  const supabase = createSupabaseAdminClient();
  const [{ data: events, error }, { data: rounds }] = await Promise.all([
    supabase.from("events").select("id, label, kind, starts_at, status, round_id, vote_opens_at, vote_closes_at").eq("season", season),
    supabase.from("season_rounds").select("id").eq("season", season).eq("kind", "draw"),
  ]);
  if (error) return null;
  return drawTarget(
    (events ?? []) as CalendarNight[],
    denverNightOf(new Date(nowMs)),
    new Set((rounds ?? []).map((r) => r.id as string)),
    nowMs,
  );
}

/** "Wed, Nov 11" for a Denver YYYY-MM-DD. */
export function nightWords(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}
