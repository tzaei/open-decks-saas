import "server-only";

import { isSupabaseConfigured } from "./data";
import { isMissingSchema } from "./rounds-data";
import {
  autoSplit,
  buildPublicChallengers,
  previewRows,
  readStoredJudgeScores,
  seedChallengers,
  simulateBattles,
  type DrawNight,
  type JudgeScores,
  type PreviewBattle,
  type PreviewSide,
  type PublicBattleRow,
  type PublicChallengers,
} from "./s2-challengers";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Reading Season 2's Knockouts (the one-battle-each stage; "challenger" internally).
 *
 * The admin reads everything with the service key: the season's row, its
 * seeds and battles (private winners and judges' totals included), and each
 * Open Decks night's final counts. The public reads only the
 * public_challenger_battles view. Built so the site keeps working before
 * migration 0043 is applied: a missing table comes back as `ready: false`,
 * and pages say so in plain words.
 */

export const CHALLENGERS_OFF_MESSAGE =
  "Knockout nights aren't switched on yet. A database update (migration 0043_challenger_nights.sql) needs applying first. Everything else works as normal.";

export type ChallengerRecord = {
  season: number;
  lockedAt: string | null;
  lockedBy: string | null;
  tieOrder: string[];
  confirmedAt: string | null;
  confirmedBy: string | null;
};

export type AdminDj = { id: string; name: string; slug: string; status: string };

export type AdminBattle = {
  id: string;
  eventId: string | null;
  position: number;
  seedA: number;
  a: string;
  seedB: number | null;
  /** Null for a bye (only from before migration 0052; none are made now). */
  b: string | null;
  /** The three-way battle (the three lowest seeds of an odd field) only. */
  seedC: number | null;
  c: string | null;
  scoreA: number | null;
  scoreB: number | null;
  scoreC: number | null;
  winner: string | null;
  publishedAt: string | null;
  loserPrior: string | null;
  losersPrior: Record<string, string> | null;
  /** Door tickets for each DJ (migration 0053; 0 before it). Private: never public. */
  ticketsA: number;
  ticketsB: number;
  ticketsC: number;
  /** Each judge's score for each DJ (migration 0056); null when only totals were saved, or before it. */
  judgeScores: JudgeScores | null;
  /** The winner was the judges' pick in a tie (migration 0058). */
  winnerPicked: boolean;
  /** Losers the judges saved (migration 0072; empty before it). */
  saved: string[];
};

const BATTLE_COLUMNS =
  "id, event_id, position, seed_a, dj_a, seed_b, dj_b, score_a, score_b, winner, published_at, loser_prior_status";
/** The three-way battle's columns, from migration 0052. */
const THREE_WAY_COLUMNS = "seed_c, dj_c, score_c, losers_prior";
/** Door tickets, from migration 0053. */
const TICKET_COLUMNS = "tickets_a, tickets_b, tickets_c";
/** Each judge's score, from migration 0056. */
const JUDGE_COLUMNS = "judge_scores, winner_picked";
/** The judges' saves, from migration 0072. */
const SAVE_COLUMNS = "saved";

export type AdminSeed = { seed: number; djId: string; eventId: string | null; place: number | null; votes: number | null };

export type AdminChallengers =
  | { ready: false; error: string }
  | {
      ready: true;
      record: ChallengerRecord | null;
      seeds: AdminSeed[];
      battles: AdminBattle[];
      djs: Map<string, AdminDj>;
    };

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The season's Knockout nights as the admin sees them. */
export async function loadAdminChallengers(season: number): Promise<AdminChallengers> {
  if (!isSupabaseConfigured()) return { ready: false, error: "Not connected to the database." };
  const supabase = createSupabaseAdminClient();
  const { data: rec, error } = await supabase
    .from("challenger_seasons")
    .select("season, locked_at, locked_by, tie_order, confirmed_at, confirmed_by")
    .eq("season", season)
    .maybeSingle();
  if (error) return { ready: false, error: isMissingSchema(error) ? CHALLENGERS_OFF_MESSAGE : error.message };
  const record: ChallengerRecord | null = rec
    ? {
        season: rec.season as number,
        lockedAt: (rec.locked_at as string | null) ?? null,
        lockedBy: (rec.locked_by as string | null) ?? null,
        tieOrder: Array.isArray(rec.tie_order) ? (rec.tie_order as unknown[]).map(String) : [],
        confirmedAt: (rec.confirmed_at as string | null) ?? null,
        confirmedBy: (rec.confirmed_by as string | null) ?? null,
      }
    : null;
  if (!record?.lockedAt) return { ready: true, record, seeds: [], battles: [], djs: new Map() };

  const [{ data: seedRows, error: seedError }, { data: battleRows, error: battleError }] = await Promise.all([
    supabase.from("challenger_seeds").select("seed, dj_id, event_id, place, votes").eq("season", season).order("seed"),
    (async () => {
      // Newest columns first; before migration 0056 (judges' scores), 0053
      // (door tickets) or 0052 (the three-way) a column is missing, so read
      // what there is.
      const sets = [
        `${BATTLE_COLUMNS}, ${THREE_WAY_COLUMNS}, ${TICKET_COLUMNS}, ${JUDGE_COLUMNS}, ${SAVE_COLUMNS}`,
        `${BATTLE_COLUMNS}, ${THREE_WAY_COLUMNS}, ${TICKET_COLUMNS}, ${JUDGE_COLUMNS}`,
        `${BATTLE_COLUMNS}, ${THREE_WAY_COLUMNS}, ${TICKET_COLUMNS}`,
        `${BATTLE_COLUMNS}, ${THREE_WAY_COLUMNS}`,
        BATTLE_COLUMNS,
      ];
      let read = await supabase.from("challenger_battles").select(sets[0]!).eq("season", season).order("seed_a");
      for (const cols of sets.slice(1)) {
        if (!read.error || !isMissingSchema(read.error)) break;
        read = await supabase.from("challenger_battles").select(cols).eq("season", season).order("seed_a");
      }
      return read;
    })(),
  ]);
  if (seedError || battleError) {
    const e = (seedError ?? battleError)!;
    return { ready: false, error: isMissingSchema(e) ? CHALLENGERS_OFF_MESSAGE : e.message };
  }
  const seeds: AdminSeed[] = (seedRows ?? []).map((s) => ({
    seed: s.seed as number,
    djId: s.dj_id as string,
    eventId: (s.event_id as string | null) ?? null,
    place: num(s.place),
    votes: num(s.votes),
  }));
  const battles: AdminBattle[] = ((battleRows ?? []) as unknown as Record<string, unknown>[]).map((b) => ({
    id: b.id as string,
    eventId: (b.event_id as string | null) ?? null,
    position: Number(b.position ?? 1),
    seedA: Number(b.seed_a),
    a: b.dj_a as string,
    seedB: num(b.seed_b),
    b: (b.dj_b as string | null) ?? null,
    seedC: num(b.seed_c),
    c: (b.dj_c as string | null) ?? null,
    scoreA: num(b.score_a),
    scoreB: num(b.score_b),
    scoreC: num(b.score_c),
    winner: (b.winner as string | null) ?? null,
    publishedAt: (b.published_at as string | null) ?? null,
    loserPrior: (b.loser_prior_status as string | null) ?? null,
    losersPrior:
      b.losers_prior && typeof b.losers_prior === "object" ? (b.losers_prior as Record<string, string>) : null,
    ticketsA: Number(b.tickets_a ?? 0) || 0,
    ticketsB: Number(b.tickets_b ?? 0) || 0,
    ticketsC: Number(b.tickets_c ?? 0) || 0,
    judgeScores: readStoredJudgeScores(b.judge_scores),
    winnerPicked: b.winner_picked === true,
    saved: Array.isArray(b.saved) ? (b.saved as string[]) : [],
  }));
  const ids = [
    ...new Set([...seeds.map((s) => s.djId), ...battles.flatMap((b) => [b.a, b.b, b.c])].filter(Boolean)),
  ] as string[];
  const { data: djRows } = ids.length
    ? await supabase.from("djs").select("id, stage_name, slug, status").in("id", ids)
    : { data: [] as Record<string, unknown>[] };
  const djs = new Map(
    (djRows ?? []).map((d) => [
      d.id as string,
      { id: d.id as string, name: d.stage_name as string, slug: d.slug as string, status: d.status as string },
    ]),
  );
  return { ready: true, record, seeds, battles, djs };
}

/** The battles on one night (ids), or none. Fails soft (empty) before migration 0043. */
export async function battlesOnNight(eventId: string): Promise<string[]> {
  try {
    const { data, error } = await createSupabaseAdminClient()
      .from("challenger_battles")
      .select("id")
      .eq("event_id", eventId)
      .limit(100);
    if (error) return [];
    return (data ?? []).map((m) => m.id as string);
  } catch {
    return [];
  }
}

/* ------------------------------------------------- the Open Decks nights */

/** An Open Decks night, for seeding: its final result and whether its voting is over. */
export type DrawNightStatus = DrawNight & {
  closesAt: string | null;
  /** Still to be held, or voting still open (or with no closing time). */
  open: boolean;
};

export type DrawResults =
  | { ready: false; error: string }
  | {
      ready: true;
      nights: DrawNightStatus[];
      /** Season DJs still in who aren't on any Open Decks night: they can't be seeded. */
      unplaced: { djId: string; stageName: string }[];
    };

type BoardRow = {
  event_id: string;
  dj_id: string;
  slug: string | null;
  stage_name: string;
  photo_url: string | null;
  status: string | null;
  voting_opens_at: string | null;
  voting_closes_at: string | null;
  votes_in_night: number | null;
};

/**
 * Every Open Decks night of the season with each DJ's votes in its window.
 *
 * From night_board (migration 0041) with the service key. The board shows a
 * night's counts once its window has closed (unless tallies are hidden
 * altogether); where it gives none, the votes inside the window are counted
 * here from the votes table, still on the server. Nothing leaves this file
 * except to the admin.
 */
export async function loadDrawResults(season: number, nowMs: number): Promise<DrawResults> {
  if (!isSupabaseConfigured()) return { ready: false, error: "Not connected to the database." };
  const supabase = createSupabaseAdminClient();
  const [{ data: events, error: eventsError }, { data: rounds }, { data: active, error: activeError }] = await Promise.all([
    supabase
      .from("events")
      .select("id, label, kind, starts_at, status, hidden, round_id, vote_opens_at, vote_closes_at")
      .eq("season", season)
      .order("starts_at"),
    supabase.from("season_rounds").select("id, kind").eq("season", season),
    supabase.from("djs").select("id, stage_name").eq("season", season).eq("status", "active"),
  ]);
  if (eventsError || activeError) return { ready: false, error: (eventsError ?? activeError)!.message };
  const kindOf = new Map((rounds ?? []).map((r) => [r.id as string, r.kind as string]));
  const draws = (events ?? []).filter(
    (e) =>
      e.status !== "cancelled" &&
      !e.hidden &&
      (e.round_id && kindOf.has(e.round_id as string) ? kindOf.get(e.round_id as string) === "draw" : e.kind === "lottery"),
  );

  const rows: BoardRow[] = [];
  if (draws.length) {
    const { data: board, error: boardError } = await supabase
      .from("night_board")
      .select("event_id, dj_id, slug, stage_name, photo_url, status, voting_opens_at, voting_closes_at, votes_in_night")
      .eq("season", season)
      .in(
        "event_id",
        draws.map((e) => e.id as string),
      );
    if (boardError) return { ready: false, error: boardError.message };
    rows.push(...((board ?? []) as BoardRow[]));
  }

  const nights: DrawNightStatus[] = [];
  for (const e of draws) {
    const mine = rows.filter((r) => r.event_id === e.id);
    const opensAt =
      (e.vote_opens_at as string | null) ??
      mine.map((r) => r.voting_opens_at).filter((x): x is string => Boolean(x)).sort()[0] ??
      null;
    const closesAt =
      (e.vote_closes_at as string | null) ??
      mine.map((r) => r.voting_closes_at).filter((x): x is string => Boolean(x)).sort().at(-1) ??
      null;
    const startsMs = Date.parse(e.starts_at as string);
    const open = startsMs > nowMs || (mine.length > 0 && (!closesAt || Date.parse(closesAt) > nowMs));
    const djs = [];
    for (const r of mine) {
      let votes = r.votes_in_night;
      if (votes === null && opensAt && closesAt) {
        const { count } = await supabase
          .from("votes")
          .select("id", { count: "exact", head: true })
          .eq("dj_id", r.dj_id)
          .gte("created_at", opensAt)
          .lt("created_at", closesAt);
        votes = count ?? 0;
      }
      djs.push({
        djId: r.dj_id,
        stageName: r.stage_name,
        status: r.status ?? "active",
        votes: Number(votes ?? 0),
        slug: r.slug,
        photoUrl: r.photo_url,
      });
    }
    nights.push({ eventId: e.id as string, label: e.label as string, startsAt: e.starts_at as string, djs, closesAt, open });
  }
  const placed = new Set(rows.map((r) => r.dj_id));
  const unplaced = (active ?? [])
    .filter((d) => !placed.has(d.id as string))
    .map((d) => ({ djId: d.id as string, stageName: d.stage_name as string }));
  return { ready: true, nights, unplaced };
}

/* ---------------------------------------------------- Challenger nights */

export type ChallengerNight = {
  id: string;
  label: string;
  startsAt: string;
  doorsAt: string | null;
  hidden: boolean;
  published: boolean;
};

/**
 * The season's Knockout nights: calendar kind "challenger", not cancelled,
 * and not run as a scored round (a Quarter / Semi Final or the Final on it). Date order.
 */
export async function loadChallengerNights(season: number): Promise<ChallengerNight[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createSupabaseAdminClient();
  const [{ data: events, error }, { data: rounds }] = await Promise.all([
    supabase
      .from("events")
      .select("id, label, starts_at, doors_at, status, hidden, round_id, results_published_at")
      .eq("season", season)
      .eq("kind", "challenger")
      .order("starts_at"),
    supabase.from("season_rounds").select("id, kind").eq("season", season),
  ]);
  if (error) return [];
  const scored = new Set((rounds ?? []).filter((r) => r.kind !== "draw").map((r) => r.id as string));
  return (events ?? [])
    .filter((e) => e.status !== "cancelled" && !(e.round_id && scored.has(e.round_id as string)))
    .map((e) => ({
      id: e.id as string,
      label: e.label as string,
      startsAt: e.starts_at as string,
      doorsAt: (e.doors_at as string | null) ?? null,
      hidden: Boolean(e.hidden),
      published: Boolean(e.results_published_at),
    }));
}

/**
 * The first Quarter / Semi Final night on the calendar (the first scored
 * round's night, so the Quarter Finals), for a (legacy) bye's email and the
 * Knockout winners' result email. A hidden or cancelled night doesn't count.
 */
export async function firstKnockoutNight(
  season: number,
): Promise<{ id: string; label: string; startsAt: string; doorsAt: string | null } | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = createSupabaseAdminClient();
    const { data: rounds } = await supabase.from("season_rounds").select("id, kind").eq("season", season).eq("kind", "scored");
    const ids = (rounds ?? []).map((r) => r.id as string);
    if (!ids.length) return null;
    const { data } = await supabase
      .from("events")
      .select("id, label, starts_at, doors_at, status, hidden")
      .eq("season", season)
      .in("round_id", ids)
      .order("starts_at")
      .limit(5);
    const e = (data ?? []).find((x) => x.status !== "cancelled" && !x.hidden);
    return e
      ? {
          id: e.id as string,
          label: e.label as string,
          startsAt: e.starts_at as string,
          doorsAt: (e.doors_at as string | null) ?? null,
        }
      : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------ public */

/**
 * The public Knockouts: pairings once locked, nights once confirmed,
 * winners once published. Null before it is locked, before migration 0043, or
 * on any error (the page then shows the explainer).
 */
export async function loadPublicChallengers(season: number): Promise<PublicChallengers | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.from("public_challenger_battles").select("*").eq("season", season);
    if (error || !data) return null;
    return buildPublicChallengers(data as PublicBattleRow[]);
  } catch {
    return null;
  }
}

/* ------------------------------------------------ staff-only preview */

export type KnockoutPreview =
  | { ok: false; error: string }
  | {
      ok: true;
      /**
       * "simulated": not locked yet, worked out from the Open Decks results as
       * they stand. "locked": the real battles. "locked-spread": the real
       * battles, not on nights yet, spread the way "Spread the battles" would.
       */
      mode: "simulated" | "locked" | "locked-spread";
      /** Exactly the shape the front page gets from the public view. Null with nobody to pair. */
      data: PublicChallengers | null;
      /** Knockout nights used for the spread (upcoming, not hidden). */
      nightCount: number;
    };

/**
 * What the front page's Knockouts will look like once the battles are locked
 * and the schedule confirmed, for staff only. Read-only: nothing is written
 * and nobody is emailed.
 *
 * Not locked: everyone seeded from the Open Decks results now (ties by the
 * draw), paired top v bottom (three-way at the bottom) and spread across the
 * upcoming Knockout nights. Locked: the real battles and the real schedule;
 * winners and scores only where a night really is published.
 */
export async function loadKnockoutPreview(season: number, nowMs: number): Promise<KnockoutPreview> {
  if (!isSupabaseConfigured()) return { ok: false, error: "Not connected to the database." };
  try {
    const [state, nights] = await Promise.all([loadAdminChallengers(season), loadChallengerNights(season)]);
    if (!state.ready) return { ok: false, error: state.error };
    const upcoming = nights.filter((n) => !n.published && !n.hidden && Date.parse(n.startsAt) > nowMs - 12 * 3600_000);
    const shownNights = nights.filter((n) => !n.hidden);
    const lockedAt = state.record?.lockedAt ?? new Date(nowMs).toISOString();

    let mode: "simulated" | "locked" | "locked-spread";
    let battles: PreviewBattle[];
    if (state.record?.lockedAt) {
      const side = (id: string | null, seed: number | null): PreviewSide | null => {
        if (!id || seed === null) return null;
        const dj = state.djs.get(id);
        return { id, seed, name: dj?.name ?? "TBD", slug: dj?.slug ?? null, photoUrl: null };
      };
      battles = state.battles.map((b) => ({
        id: b.id,
        eventId: b.eventId,
        position: b.position,
        a: side(b.a, b.seedA)!,
        b: side(b.b, b.seedB),
        c: side(b.c, b.seedC),
        winnerId: b.winner,
        publishedAt: b.publishedAt,
        scoreA: b.scoreA,
        scoreB: b.scoreB,
        scoreC: b.scoreC,
        ticketsA: b.ticketsA,
        ticketsB: b.ticketsB,
        ticketsC: b.ticketsC,
        saved: b.saved,
      }));
      const played = battles.filter((b) => b.b);
      if (played.length && played.every((b) => !b.eventId && !b.publishedAt) && upcoming.length) {
        // Locked but not on nights yet: spread them as the button would.
        const order = [...played].sort((x, y) => x.a.seed - y.a.seed).map((b) => b.id);
        const slots = new Map(autoSplit(order, upcoming.map((n) => n.id)).map((s) => [s.id, s]));
        battles = battles.map((b) => (slots.has(b.id) ? { ...b, eventId: slots.get(b.id)!.eventId, position: slots.get(b.id)!.position } : b));
        mode = "locked-spread";
      } else {
        mode = "locked";
      }
    } else {
      const draws = await loadDrawResults(season, nowMs);
      if (!draws.ready) return { ok: false, error: draws.error };
      battles = simulateBattles(
        seedChallengers(draws.nights).seeds,
        upcoming.map((n) => n.id),
      );
      mode = "simulated";
    }

    // Photos as the public view gives them (a failed read just shows the stand-in portraits).
    const ids = [...new Set(battles.flatMap((b) => [b.a, b.b, b.c]).filter((x): x is PreviewSide => Boolean(x)).map((x) => x.id))];
    if (ids.length) {
      const { data: rows } = await createSupabaseAdminClient()
        .from("djs")
        .select("id, slug, photo_url, press_photo_url, default_photo_id")
        .in("id", ids);
      const look = new Map((rows ?? []).map((r) => [r.id as string, r]));
      const fill = (x: PreviewSide | null | undefined): PreviewSide | null => {
        if (!x) return null;
        const r = look.get(x.id);
        if (!r) return x;
        return {
          ...x,
          slug: x.slug ?? ((r.slug as string | null) ?? null),
          photoUrl: (r.photo_url as string | null) ?? x.photoUrl,
          hasPressPhoto: Boolean(r.press_photo_url),
          defaultPhotoId: (r.default_photo_id as string | null) ?? null,
        };
      };
      battles = battles.map((b) => ({ ...b, a: fill(b.a)!, b: fill(b.b), c: fill(b.c) }));
    }

    const rows = previewRows(battles, mode === "locked" ? shownNights : upcoming, { season, lockedAt });
    return { ok: true, mode, data: buildPublicChallengers(rows), nightCount: upcoming.length };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't read the Knockouts." };
  }
}
