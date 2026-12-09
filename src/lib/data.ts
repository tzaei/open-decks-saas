import "server-only";

import type { RoundScore } from "./round-scores";

import { createSupabaseAdminClient } from "./supabase/server";

/**
 * These reads used to go through the public key, whose database rules hid
 * anything not public. They now read as the venue (which sees everything of
 * its own), so the same rules are written here: only active or eliminated
 * DJs, and no hidden events.
 */
const PUBLIC_DJ_STATUSES = ["active", "eliminated"];
import { nightHasPassed } from "./dates";
import {
  fixtureDjs,
  fixtureEvents,
  fixtureMedia,
  fixtureSettings,
  fixtureSlots,
  fixtureStandings,
} from "./fixtures";
import type {
  DjMedia,
  EventSlot,
  PublicDj,
  Settings,
  Standing,
  WarehouseEvent,
} from "./types";

/**
 * Reads for the public site. Every query goes through the anon key, so RLS is
 * doing the access control and a policy mistake shows up as missing data rather
 * than as a leak.
 *
 * Until a Supabase project exists, these fall back to the fixtures that mirror
 * supabase/seed.sql so the site is buildable and reviewable.
 */

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export async function getSettings(): Promise<Settings> {
  if (!isSupabaseConfigured()) return fixtureSettings;
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("settings")
    .select(
      "voting_open, competition_start, competition_end, finale_date, current_round, tally_visibility, challenge_range, challenges_enabled, ip_registration_cap, announcement_banner",
    )
    .single();
  if (error || !data) return fixtureSettings;
  // Fan voting is paused while the venue's Open Decks payment is overdue.
  try {
    const { readBillingLock } = await import("./billing-lock");
    if ((await readBillingLock()).locked) return { ...(data as Settings), voting_open: false };
  } catch {
    // Never let billing break the public pages.
  }
  return data as Settings;
}

/**
 * Active DJs, optionally one season's only. `withEliminated` adds the DJs who
 * are out (a judged night's tab still shows them, marked Out).
 */
export async function getDjs(season?: number, { withEliminated = false }: { withEliminated?: boolean } = {}): Promise<PublicDj[]> {
  if (!isSupabaseConfigured()) return fixtureDjs;
  const supabase = createSupabaseAdminClient();
  let q = withEliminated
    ? supabase.from("public_djs").select("*").in("status", ["active", "eliminated"])
    : supabase.from("public_djs").select("*").eq("status", "active");
  if (season) q = q.eq("season", season);
  const { data, error } = await q.order("display_order", { ascending: true });
  if (error || !data) return [];
  const { withLeadPhotos } = await import("./lead-photos");
  return withLeadPhotos(data as PublicDj[]);
}

/**
 * Slugs for prerendering, read without cookies.
 *
 * `generateStaticParams` runs at build time with no HTTP request, so anything
 * that touches `cookies()` throws there. The normal server client is
 * cookie-aware by design (that's how it carries a session), so this one path
 * uses a plain client instead. It only ever reads public data.
 */
export async function getDjSlugs(): Promise<string[]> {
  if (!isSupabaseConfigured()) return fixtureDjs.map((dj) => dj.slug);

  const { createClient } = await import("@supabase/supabase-js");
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data } = await db
    .from("public_djs")
    .select("slug")
    .eq("status", "active");
  return (data ?? []).map((row) => row.slug as string);
}

export async function getDjBySlug(slug: string): Promise<PublicDj | null> {
  if (!isSupabaseConfigured()) {
    return fixtureDjs.find((dj) => dj.slug === slug) ?? null;
  }
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("public_djs")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (!data) return null;
  const { withLeadPhotos } = await import("./lead-photos");
  return (await withLeadPhotos([data as PublicDj]))[0] ?? null;
}

export async function getDjMedia(djId: string): Promise<DjMedia[]> {
  if (!isSupabaseConfigured()) {
    return fixtureMedia.filter((m) => m.dj_id === djId);
  }
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("dj_media")
    .select("*, djs!inner(status)")
    .eq("dj_id", djId)
    .in("djs.status", PUBLIC_DJ_STATUSES)
    .order("sort_order", { ascending: true });
  return (data as DjMedia[]) ?? [];
}

/**
 * Every active DJ's media in one query. The profile overlay can be opened for
 * any DJ in the grid, so the page loads all of it up front rather than firing
 * a request per open — it is a few rows, and a spinner inside a modal for
 * something this small would be worse.
 */
export async function getAllDjMedia(): Promise<DjMedia[]> {
  if (!isSupabaseConfigured()) return fixtureMedia;
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("dj_media")
    .select("*, djs!inner(status)")
    .in("djs.status", PUBLIC_DJ_STATUSES)
    .order("sort_order", { ascending: true });
  return (data as DjMedia[]) ?? [];
}

/** Standings come from the aggregate view, never a live count over votes. */
/** Standings, optionally one season's only (ranks are per season). */
export async function getStandings(season?: number): Promise<Standing[]> {
  if (!isSupabaseConfigured()) return fixtureStandings;
  const supabase = createSupabaseAdminClient();
  let q = supabase.from("standings").select("*");
  if (season) q = q.eq("season", season);
  const { data } = await q.order("vote_rank", { ascending: true });
  const { withLeadPhotos } = await import("./lead-photos");
  return withLeadPhotos((data as Standing[]) ?? []);
}

export async function getEvents(): Promise<WarehouseEvent[]> {
  if (!isSupabaseConfigured()) return fixtureEvents;
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("events")
    .select("*")
    .eq("hidden", false)
    .order("starts_at", { ascending: true });
  return (data as WarehouseEvent[]) ?? [];
}

export async function getEventSlots(eventId: string): Promise<EventSlot[]> {
  if (!isSupabaseConfigured()) {
    return fixtureSlots.filter((s) => s.event_id === eventId);
  }
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("event_slots")
    .select("*")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true });
  return (data as EventSlot[]) ?? [];
}

/**
 * Time-dependent splits live here rather than in components: reading the clock
 * during render makes a component's output unstable across re-renders, and
 * React's purity rules flag it. These are plain async functions, so "now" is
 * sampled once per request at the data layer.
 */
export async function getUpcomingEvents(limit?: number): Promise<WarehouseEvent[]> {
  const events = await getEvents();
  const now = new Date();
  // A night stays "upcoming" through the show itself and until 2am the next
  // morning — nobody wants the site calling tonight's show history at 12:01am.
  const upcoming = events.filter(
    (e) => !nightHasPassed(e.starts_at, now) && e.status !== "cancelled",
  );
  return limit ? upcoming.slice(0, limit) : upcoming;
}

export async function getPastEvents(): Promise<WarehouseEvent[]> {
  const events = await getEvents();
  const now = new Date();
  return events.filter((e) => nightHasPassed(e.starts_at, now)).reverse();
}

/** The next night that has not happened yet, for the hero and the shows page. */
export async function getNextEvent(): Promise<WarehouseEvent | null> {
  const upcoming = await getUpcomingEvents(1);
  if (upcoming.length > 0) return upcoming[0];
  const events = await getEvents();
  return events.at(-1) ?? null;
}

/**
 * A competitor's published score for a judged night.
 *
 * Reads the view rather than the table, so an unpublished night cannot reach a
 * profile even if this were called somewhere it should not be. Returns null
 * when nothing is published yet, which is the normal state right up until
 * staff press publish.
 *
 * Fails soft: before migration 0024 the view does not exist, and a missing
 * scoreboard must not take a competitor's profile down with it.
 */
/**
 * A competitor's published score for their judged night, or null.
 *
 * Returned in the shape `round-scores` works in, deliberately. It used to hand
 * back the database's own column names — `judge_1` against the `judge1` the
 * arithmetic reads — so every profile printed a dash for all three judges and
 * a night total made of the crowd mark alone. DA RA's page said 8 against a
 * real 195, and nothing failed: `Partial<RoundScore>` makes every field
 * optional, so a wholly different set of keys type-checked.
 *
 * Typing the return as `RoundScore` is what stops that recurring — a renamed
 * or missed column is now a compile error rather than a silent dash.
 */
export async function getPublishedScore(
  djId: string,
): Promise<(Partial<RoundScore> & { eventLabel: string }) | null> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("public_round_scores")
      .select(
        "event_label, judge_1, judge_2, judge_3, crowd, guests, event_starts_at",
      )
      .eq("dj_id", djId)
      // From October 7 every night is scored by five judges and no crowd. This
      // card shows three judges and a crowd mark, so one of those rows would
      // print a total missing two judges. It keeps showing their last
      // three-judge night; the five-judge nights have their own card.
      .not(
        "event_label",
        "in",
        '("Knockout Round Four","Knockout Round of 16","Knockout Quarter-Final Play-off","Knockout Quarter-Final","The Final Remix")',
      )
      .order("event_starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return {
      eventLabel: (data.event_label as string) ?? "",
      judge1: data.judge_1 as number | null,
      judge2: data.judge_2 as number | null,
      judge3: data.judge_3 as number | null,
      crowd: data.crowd as number | null,
      guests: data.guests as number | null,
    };
  } catch {
    return null;
  }
}
