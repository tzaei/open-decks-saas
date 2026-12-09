import "server-only";

import { getNightTypeNames } from "./copy";
import { isSupabaseConfigured } from "./data";
import { nightTypePublicLabelFor, type NightTypeNames } from "./night-types";
import {
  dayLabel,
  judgedResult,
  nightsFromBoard,
  splitNights,
  type BoardNightRow,
  type JudgedInfo,
  type Night,
  type NightResult,
  type NightRow,
} from "./nights";
import { createSupabaseAdminClient, createSupabaseServerClient } from "./supabase/server";

/** A DJ on a night, whichever way the nights were worked out. */
export type NightMember = NightRow & { slug?: string | null; status?: string | null };

export type SeasonNights = {
  nights: Night<NightMember>[];
  /** "calendar": from night_board. "windows": the fallback, grouped by voting window. */
  source: "calendar" | "windows";
};

// The server and admin Supabase clients have different generic types; only
// `from(...).select(...).eq(...)` is used here.
type Client = { from: (table: string) => unknown };
type Query = {
  select: (cols: string) => Query;
  eq: (col: string, value: unknown) => Query;
  then: PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>["then"];
};

/**
 * This season's nights, the one way every page and email reads them.
 *
 * From the `night_board` view (migration 0041): each calendar night with DJs
 * on it, named as staff typed it, each DJ ranked inside it by the votes cast
 * in its window. Any DJ on the board who isn't on a calendar night yet (or
 * everyone, while that view isn't there) is grouped by voting window instead,
 * as "Night 1", "Night 2", …, so nobody ever drops off the page.
 *
 * `standings` are the season's standings rows when the caller has them
 * (the front page and profiles do); otherwise they're read here.
 */
export async function loadSeasonNights(
  season: number,
  now: number,
  opts: {
    client?: Client;
    standings?: NightRow[];
    /** Staff's night type names; null to skip the type line (emails). */
    typeNames?: NightTypeNames | null;
  } = {},
): Promise<SeasonNights> {
  const fallback = async (): Promise<SeasonNights> => ({
    nights: splitNights(opts.standings ?? (await readStandings(opts.client, season)), now),
    source: "windows",
  });
  if (!isSupabaseConfigured()) return fallback();

  const client = opts.client ?? ((await createSupabaseServerClient()) as unknown as Client);
  const { data, error } = await (client.from("night_board") as Query).select("*").eq("season", season);
  if (error || !data) return fallback();
  const rows = data as BoardNightRow[];

  const [names, info] = await Promise.all([
    opts.typeNames === null ? null : (opts.typeNames ?? getNightTypeNames().catch(() => undefined)),
    judgedInfoFor([...new Set(rows.map((r) => r.event_id))]),
  ]);
  const calendar = nightsFromBoard(
    rows,
    now,
    names === null ? undefined : (kind) => nightTypePublicLabelFor(kind, season, names),
    info,
  );

  // Anyone on the board who isn't on a calendar night yet.
  const standings = opts.standings ?? (await readStandings(client, season));
  const onANight = new Set(rows.map((r) => r.dj_id));
  const loose = splitNights(
    standings.filter((s) => !onANight.has(s.id)),
    now,
  );
  if (!calendar.length && !loose.length) return { nights: [], source: "calendar" };
  if (!calendar.length) return { nights: loose, source: "windows" };

  const all: Night<NightMember>[] = [...calendar, ...loose]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.opensAt ?? "").localeCompare(b.opensAt ?? ""))
    .map((n, i) => ({ ...n, number: i + 1, dateLabel: dayLabel(n.date) }));
  return { nights: all, source: "calendar" };
}

async function readStandings(client: Client | undefined, season: number): Promise<NightRow[]> {
  if (!isSupabaseConfigured()) {
    const { fixtureStandings } = await import("./fixtures");
    return fixtureStandings;
  }
  const c = client ?? ((await createSupabaseServerClient()) as unknown as Client);
  const { data } = await (c.from("standings") as Query)
    .select("id, stage_name, vote_rank, voting_opens_at, voting_closes_at, final_votes")
    .eq("season", season);
  return (data ?? []) as NightRow[];
}

/**
 * Which of these nights are judged (by their round, when it can be read) and
 * the published results of the judged ones. Fans vote only for the draw
 * nights; every later night is judges only and shows Through / Out once its
 * results are published.
 *
 * Read on the server with the service key, because round_scores and
 * season_rounds aren't readable without signing in (and public_round_scores
 * only covers Season 1). Only what the public may see leaves here: a night's
 * kind, and each DJ's through/out for nights whose results_published_at is
 * set. Never a score, never an unpublished result. Fails soft: without it a
 * night's type decides, and no results show.
 */
async function judgedInfoFor(eventIds: string[]): Promise<JudgedInfo | undefined> {
  if (eventIds.length === 0) return undefined;
  try {
    const supabase = createSupabaseAdminClient();
    const { data: events, error } = await supabase
      .from("events")
      .select("id, season, round_id, results_published_at")
      .in("id", eventIds);
    if (error || !events) return undefined;
    const roundIds = [...new Set(events.map((e) => e.round_id as string | null).filter((id): id is string => Boolean(id)))];
    const { data: rounds } = roundIds.length
      ? await supabase.from("season_rounds").select("id, kind").in("id", roundIds)
      : { data: [] as { id: string; kind: string }[] };
    const kindOf = new Map((rounds ?? []).map((r) => [r.id as string, r.kind as string]));
    const judgedIds = new Set<string>();
    const drawIds = new Set<string>();
    for (const e of events) {
      const kind = e.round_id ? kindOf.get(e.round_id as string) : undefined;
      if (kind === "draw") drawIds.add(e.id as string);
      else if (kind === "scored" || kind === "final") judgedIds.add(e.id as string);
    }

    // Results: published Season 2 judged nights only.
    const published = events
      .filter((e) => e.results_published_at && ((e.season as number | null) ?? 1) >= 2 && judgedIds.has(e.id as string))
      .map((e) => e.id as string);
    const results = new Map<string, Map<string, NightResult>>();
    if (published.length) {
      const { data: rows, error: rowsError } = await supabase
        .from("round_scores")
        .select("event_id, dj_id, advanced, saved")
        .in("event_id", published);
      if (!rowsError) {
        for (const id of published) results.set(id, new Map());
        for (const r of rows ?? []) {
          const result = judgedResult(r.advanced as boolean | null, r.saved as boolean | null);
          if (result) results.get(r.event_id as string)?.set(r.dj_id as string, result);
        }
      }
    }
    return { judgedIds, drawIds, results };
  } catch {
    return undefined;
  }
}
