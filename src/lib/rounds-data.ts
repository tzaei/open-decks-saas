import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";
import { hasAnyScore, type NightRow, type Round, type RoundKind } from "./rounds";

/**
 * Reading season rounds and a night's sheet.
 *
 * Built so the admin keeps working before migration 0037 is applied: a
 * missing table or column comes back as `ready: false`, and pages say
 * "Rounds aren't switched on yet" instead of throwing.
 */

export const ROUNDS_OFF_MESSAGE =
  "Rounds aren't switched on yet. The database updates (migrations 0037_season_rounds.sql and 0038_rounds_safety.sql) need applying first. Everything else in the admin works as normal.";

/** Postgres "no such table/column", or PostgREST's schema-cache equivalent. */
export function isMissingSchema(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205", "PGRST200"].includes(error.code ?? "")) return true;
  return /schema cache|does not exist|could not find the/i.test(error.message ?? "");
}

const ROUND_COLUMNS =
  "id, season, position, name, kind, judges, judge_max, crowd_max, vote_points_max, advance_mode, advance_count, min_score, saves_max, notes";

type RoundDb = {
  id: string;
  season: number;
  position: number;
  name: string;
  kind: RoundKind;
  judges: number | null;
  judge_max: number | null;
  crowd_max: number | null;
  vote_points_max: number | null;
  advance_mode: "top_n" | "min_score" | null;
  advance_count: number | null;
  min_score: number | string | null;
  saves_max: number | null;
  notes: string | null;
};

export function toRound(r: RoundDb): Round {
  return {
    id: r.id,
    season: r.season,
    position: r.position,
    name: r.name,
    kind: r.kind,
    judges: r.judges,
    judgeMax: r.judge_max,
    crowdMax: r.crowd_max ?? 0,
    votePointsMax: r.vote_points_max ?? 0,
    advanceMode: r.advance_mode,
    advanceCount: r.advance_count,
    minScore: r.min_score === null ? null : Number(r.min_score),
    savesMax: r.saves_max ?? 0,
    notes: r.notes,
  };
}

/** Rules in, database columns out. */
export function roundColumns(r: Omit<Round, "id" | "season" | "position">) {
  return {
    name: r.name,
    kind: r.kind,
    judges: r.judges,
    judge_max: r.judgeMax,
    crowd_max: r.crowdMax,
    vote_points_max: r.votePointsMax,
    advance_mode: r.advanceMode,
    advance_count: r.advanceCount,
    min_score: r.minScore,
    saves_max: r.savesMax,
    notes: r.notes,
  };
}

export type RoundsResult =
  | { ready: true; rounds: Round[] }
  | { ready: false; rounds: []; error: string };

export async function listRounds(season: number): Promise<RoundsResult> {
  const { data, error } = await createSupabaseAdminClient()
    .from("season_rounds")
    .select(ROUND_COLUMNS)
    .eq("season", season)
    .order("position");
  if (error) {
    return { ready: false, rounds: [], error: isMissingSchema(error) ? ROUNDS_OFF_MESSAGE : error.message };
  }
  return { ready: true, rounds: ((data ?? []) as RoundDb[]).map(toRound) };
}

export async function getRound(id: string): Promise<Round | null> {
  const { data } = await createSupabaseAdminClient()
    .from("season_rounds")
    .select(ROUND_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  return data ? toRound(data as RoundDb) : null;
}

export type NightEvent = {
  id: string;
  label: string;
  startsAt: string;
  roundId: string | null;
  resultsPublishedAt: string | null;
};

/** A night as Run the night reads it: its season and its own voting window too. */
export type NightDetail = NightEvent & {
  season: number | null;
  /** This night's voting window (migration 0038). Null until set. */
  voteOpensAt: string | null;
  voteClosesAt: string | null;
};

export type SheetRow = NightRow & {
  slug: string;
  status: string;
  /** The DJ's season. Run the night refuses to touch anybody not in the current one. */
  djSeason: number | null;
  priorStatus: string | null;
  votingOpensAt: string | null;
  votingClosesAt: string | null;
  publishedAt: string | null;
  /** Exactly as the database sent it, so the cut can prove the sheet hasn't changed. */
  updatedAt: string | null;
};

export type NightSheet = { event: NightDetail; round: Round; rows: SheetRow[] };

const SCORE_COLUMNS =
  "dj_id, judge_1, judge_2, judge_3, judge_4, judge_5, crowd, votes, vote_points, arrived_at, no_show, advanced, saved, published_at, prior_status, updated_at";

/**
 * One night with its round and line-up. Null when the night has no scored
 * round (or does not exist); throws only on unexpected database errors.
 */
export async function loadNight(eventId: string): Promise<NightSheet | null> {
  const supabase = createSupabaseAdminClient();
  const { data: ev, error } = await supabase
    .from("events")
    .select("id, label, starts_at, round_id, results_published_at, season, vote_opens_at, vote_closes_at")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!ev?.round_id) return null;
  const round = await getRound(ev.round_id as string);
  if (!round) return null;

  const { data: scores, error: scoreError } = await supabase
    .from("round_scores")
    .select(SCORE_COLUMNS)
    .eq("event_id", eventId);
  if (scoreError) throw new Error(scoreError.message);
  const ids = (scores ?? []).map((s) => s.dj_id as string);
  const { data: djs } = ids.length
    ? await supabase
        .from("djs")
        .select("id, stage_name, slug, status, season, voting_opens_at, voting_closes_at")
        .in("id", ids)
    : { data: [] as Record<string, unknown>[] };
  const djById = new Map((djs ?? []).map((d) => [d.id as string, d]));

  const rows: SheetRow[] = (scores ?? [])
    .map((s) => {
      const dj = djById.get(s.dj_id as string);
      return {
        djId: s.dj_id as string,
        stageName: (dj?.stage_name as string) ?? "Unknown DJ",
        slug: (dj?.slug as string) ?? "",
        status: (dj?.status as string) ?? "",
        djSeason: (dj?.season as number | null) ?? null,
        votingOpensAt: (dj?.voting_opens_at as string | null) ?? null,
        votingClosesAt: (dj?.voting_closes_at as string | null) ?? null,
        judges: [s.judge_1, s.judge_2, s.judge_3, s.judge_4, s.judge_5] as (number | null)[],
        crowd: s.crowd as number | null,
        votes: s.votes as number | null,
        votePoints: s.vote_points === null ? null : Number(s.vote_points),
        arrived: Boolean(s.arrived_at),
        noShow: Boolean(s.no_show),
        advanced: s.advanced as boolean | null,
        saved: Boolean(s.saved),
        publishedAt: s.published_at as string | null,
        priorStatus: s.prior_status as string | null,
        updatedAt: (s.updated_at as string | null) ?? null,
      };
    })
    .sort((a, b) => a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }));

  return {
    event: {
      id: ev.id as string,
      label: ev.label as string,
      startsAt: ev.starts_at as string,
      roundId: ev.round_id as string,
      resultsPublishedAt: ev.results_published_at as string | null,
      season: (ev.season as number | null) ?? null,
      voteOpensAt: (ev.vote_opens_at as string | null) ?? null,
      voteClosesAt: (ev.vote_closes_at as string | null) ?? null,
    },
    round,
    rows,
  };
}

/**
 * This season's nights that have a scored round or final, oldest first.
 * `ready: false` while rounds aren't switched on.
 */
export async function nightsWithRounds(season: number): Promise<
  { ready: false } | { ready: true; nights: (NightEvent & { round: Round })[] }
> {
  const rounds = await listRounds(season);
  if (!rounds.ready) return { ready: false };
  const playable = rounds.rounds.filter((r) => r.kind !== "draw");
  if (playable.length === 0) return { ready: true, nights: [] };
  const { data, error } = await createSupabaseAdminClient()
    .from("events")
    .select("id, label, starts_at, round_id, results_published_at")
    // Both the round and the night must be this season's.
    .eq("season", season)
    .in("round_id", playable.map((r) => r.id))
    .order("starts_at");
  if (error) return isMissingSchema(error) ? { ready: false } : { ready: true, nights: [] };
  const byId = new Map(playable.map((r) => [r.id, r]));
  return {
    ready: true,
    nights: (data ?? []).map((e) => ({
      id: e.id as string,
      label: e.label as string,
      startsAt: e.starts_at as string,
      roundId: e.round_id as string,
      resultsPublishedAt: e.results_published_at as string | null,
      round: byId.get(e.round_id as string)!,
    })),
  };
}

/** The night nearest to now (either side). */
export function nearestNight<T extends { startsAt: string }>(nights: T[], nowMs: number): T | null {
  let best: T | null = null;
  let bestGap = Infinity;
  for (const n of nights) {
    const gap = Math.abs(Date.parse(n.startsAt) - nowMs);
    if (gap < bestGap) {
      best = n;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * The next night on the calendar (tonight included, from `fromIso`), when its
 * round is scored or a final. Null otherwise, or while rounds are off.
 */
export async function nextScoredNight(
  fromIso: string,
  season: number,
): Promise<{ id: string; label: string; round: Round } | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from("events")
    .select("id, label, round_id")
    .eq("season", season)
    .gte("starts_at", fromIso)
    .eq("hidden", false)
    .order("starts_at")
    .limit(1);
  if (error || !data?.[0]?.round_id) return null;
  const round = await getRound(data[0].round_id as string);
  if (!round || round.kind === "draw" || round.season !== season) return null;
  return { id: data[0].id as string, label: data[0].label as string, round };
}

/**
 * Which of these rounds already have a night with scores (any judge or crowd
 * box, a vote count, or a called cut). Their scoring rules are locked from
 * then on; the name and note stay editable. Mirrors the database's own lock
 * (migration 0038), which is the one that can't be got round.
 */
export async function roundsWithScores(roundIds: string[]): Promise<Set<string>> {
  const locked = new Set<string>();
  if (roundIds.length === 0) return locked;
  const supabase = createSupabaseAdminClient();
  const { data: events, error } = await supabase
    .from("events")
    .select("id, round_id")
    .in("round_id", roundIds);
  if (error) throw new Error(error.message);
  const roundOf = new Map((events ?? []).map((e) => [e.id as string, e.round_id as string]));
  if (roundOf.size === 0) return locked;
  const { data: scores, error: scoreError } = await supabase
    .from("round_scores")
    .select("event_id, judge_1, judge_2, judge_3, judge_4, judge_5, crowd, votes, advanced")
    .in("event_id", [...roundOf.keys()]);
  if (scoreError) throw new Error(scoreError.message);
  for (const s of scores ?? []) {
    const judges = [s.judge_1, s.judge_2, s.judge_3, s.judge_4, s.judge_5] as (number | null)[];
    if (
      hasAnyScore({ judges, crowd: s.crowd as number | null, votes: s.votes as number | null }) ||
      s.advanced !== null
    ) {
      locked.add(roundOf.get(s.event_id as string)!);
    }
  }
  return locked;
}

/** One round of a season, or null when it isn't that season's. */
export async function getSeasonRound(id: string, season: number): Promise<Round | null> {
  const { data } = await createSupabaseAdminClient()
    .from("season_rounds")
    .select(ROUND_COLUMNS)
    .eq("id", id)
    .eq("season", season)
    .maybeSingle();
  return data ? toRound(data as RoundDb) : null;
}

/**
 * The season of a night that has none recorded (made before migration 0037,
 * or by the code that ran before rounds). Same rule as migration 0038's
 * backfill and the email audiences: on or after the first entry of `season`
 * it is that season's; earlier, it isn't.
 */
export async function unmarkedNightIsSeason(startsAt: string, season: number): Promise<boolean> {
  const { data } = await createSupabaseAdminClient()
    .from("signups")
    .select("created_at")
    .eq("season", season)
    .order("created_at", { ascending: true })
    .limit(1);
  const first = data?.[0]?.created_at as string | undefined;
  return Boolean(first && Date.parse(startsAt) >= Date.parse(first));
}
