/**
 * The Knockout night emails ("challenger" internally), sent by themselves
 * from the hourly check.
 *
 *   challenger_battle   "Your Knockout battle": once the schedule is
 *                       confirmed, to each DJ in a battle: the day and date,
 *                       when to be there, the venue, their opponent and both
 *                       seeds, how it's decided. The three-way battle (an odd
 *                       field's three lowest seeds) names both opponents and
 *                       says only one of the three goes through. A bye row
 *                       (none are made since migration 0052) would get
 *                       "You're straight through to the Quarter Finals".
 *   challenger_moved    "Your battle moved": when a confirmed battle changes
 *                       night or opponent, the corrected details, saying it
 *                       replaces the earlier email.
 *   challenger_reminder "Knockout night reminder": 10 AM Denver on their
 *                       battle day.
 *   challenger_result   "Knockout result": an hour after their night's
 *                       results are published, to everyone who played. The
 *                       winner hears they're through to the Quarter Finals
 *                       (with its date when it's on the calendar) and that
 *                       being there is mandatory; the rest get a thank-you.
 *                       Worked out at send time from the published battle,
 *                       only while it stays published, once per DJ (seq 1).
 *
 * Who: only DJs in a battle of a CONFIRMED schedule, still in (status
 * active), whose battle isn't published yet; and, for the result, everyone
 * in a published battle (the losers are marked out by then). Nobody else, ever.
 *
 * Nothing is scheduled ahead: every tick works out from the battles and the
 * `auto_emails` log what each DJ is owed (s2-challengers.ts: battleStages,
 * battleDecisions) and claims a row before it sends, so nothing goes twice.
 * Each row keeps `ref`, what the email was about, which is how a change after
 * the confirm is noticed. Respects the master pause (auto.all) and each
 * email's own switch.
 */

import type { createSupabaseAdminClient } from "./supabase/server";
import {
  BATTLE_KINDS,
  BATTLE_SKIP,
  battleDecisions,
  battlePlanned,
  battleStages,
  assignmentRef,
  knockoutResult,
  savesOf,
  type Assignment,
  type BattleDj,
  type BattleRecorded,
  type BattleStage,
  type ScoreRow,
} from "./s2-challengers.ts";
import {
  challengerBattleS2,
  challengerByeS2,
  challengerOutS2,
  challengerReminderS2,
  challengerResultS2,
  challengerWaitingS2,
  type S2Email,
} from "./email-s2.ts";
import { readAutoSettings, type AutoSettings, type UpNext } from "./voting-mail.ts";

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

const PACE_MS = 550;
const BUDGET_MS = 90_000;

// ------------------------------------------------------------------ the letter

export type BattleEmailInput = {
  stageName: string;
  seed: number;
  /** Null for a (legacy) bye. */
  opponent: { name: string; seed: number } | null;
  /** The three-way battle only: their other opponent. */
  secondOpponent?: { name: string; seed: number } | null;
  startsAt: string | null;
  doorsAt: string | null;
  /** The first Quarter / Semi Final night, for a (legacy) bye. */
  knockoutStartsAt: string | null;
  /** challenger_result: how their published battle went. Null before publish. */
  result?: BattleResult | null;
  /** challenger_result: the Quarter Finals night, when it's on the calendar. */
  quarterFinal?: { startsAt: string; doorsAt: string | null } | null;
  /** Off every battle: marked out ("out") or on the waiting list ("waiting"). */
  standing?: "out" | "waiting" | null;
  /** "out": the night of the battle they missed, when known. */
  missedStartsAt?: string | null;
  headerUrl?: string;
};

/** One DJ's published battle result, as the result email needs it. */
export type BattleResult = {
  through: boolean;
  /** They lost and the judges saved them: through to the Quarter Finals too. */
  saved?: boolean;
  winnerName: string;
  scores: string[];
  rows?: ScoreRow[];
};

/** One DJ in a battle row, with their judges' total and door tickets. */
export type ResultSide = { id: string; name: string; seed: number; judges: number | null; tickets: number | null };

/**
 * A published battle's result for one DJ in it, by the same rules as the
 * result card on their profile (knockoutResult): won or not, the winner, and
 * everyone's points when the judges' totals were entered. Null when there is
 * no winner (not published) or they aren't in it.
 */
export function battleResultFor(
  sides: ResultSide[],
  winnerId: string | null,
  djId: string,
  savedIds: string[] = [],
): BattleResult | null {
  if (!winnerId || sides.length < 2) return null;
  const dj = (s: ResultSide): BattleDj => ({
    id: s.id,
    slug: "",
    name: s.name,
    seed: s.seed,
    photoUrl: null,
    hasPressPhoto: false,
    defaultPhotoId: null,
    judges: s.judges,
    tickets: s.tickets,
  });
  const [a, b, c] = sides;
  const r = knockoutResult(
    { id: "", position: 0, a: dj(a!), b: dj(b!), c: c ? dj(c) : null, winnerId, savedIds },
    null,
    djId,
    () => "",
  );
  const winner = sides.find((s) => s.id === winnerId);
  return r && winner
    ? { through: r.through, ...(r.saved ? { saved: true } : {}), winnerName: winner.name, scores: r.scores, rows: r.rows }
    : null;
}

/** The email for one stage. Pure: the send, the test send and the preview all use it. */
export function battleEmailFor(stage: Pick<BattleStage, "kind">, input: BattleEmailInput): S2Email {
  const { stageName, seed, opponent, secondOpponent, startsAt, doorsAt, headerUrl } = input;
  if (stage.kind === "challenger_result") {
    // Never a result without a published one to tell.
    if (!input.result || !opponent || !startsAt) throw new Error("No published result for this battle");
    return challengerResultS2({
      stageName,
      through: input.result.through,
      saved: input.result.saved === true,
      opponents: [opponent.name, ...(secondOpponent ? [secondOpponent.name] : [])],
      winnerName: input.result.winnerName,
      startsAt,
      scores: input.result.scores,
      rows: input.result.rows ?? [],
      quarterFinal: input.result.through || input.result.saved ? (input.quarterFinal ?? null) : null,
      headerUrl,
    });
  }
  if (input.standing === "out") return challengerOutS2({ stageName, startsAt: input.missedStartsAt ?? null, headerUrl });
  if (input.standing === "waiting") return challengerWaitingS2({ stageName, headerUrl });
  if (!opponent || !startsAt) {
    return challengerByeS2({
      stageName,
      seed,
      knockoutStartsAt: input.knockoutStartsAt,
      moved: stage.kind === "challenger_moved",
      headerUrl,
    });
  }
  const letter = {
    stageName,
    seed,
    opponentName: opponent.name,
    opponentSeed: opponent.seed,
    secondOpponent: secondOpponent ?? null,
    startsAt,
    doorsAt,
    headerUrl,
  };
  if (stage.kind === "challenger_reminder") return challengerReminderS2(letter);
  return challengerBattleS2({ ...letter, moved: stage.kind === "challenger_moved" });
}

// ------------------------------------------------------------------ reading

type Entry = {
  djId: string;
  stageName: string;
  email: string;
  assignment: Assignment;
  input: BattleEmailInput;
  recorded: BattleRecorded[];
};

async function currentSeason(): Promise<number> {
  const { CURRENT_SEASON } = await import("./signup-terms");
  return CURRENT_SEASON;
}

/** A number from a battle row (numeric can arrive as a string), or null. */
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Everyone owed a Knockout night email: the DJs of a confirmed schedule,
 * still in, in a battle not yet published; and everyone in a published
 * battle, for their result. Empty before the confirm, and throws (caught by
 * callers) before migration 0043.
 */
async function loadEntries(supabase: Supabase): Promise<{ confirmedAtMs: number; entries: Entry[] }> {
  const season = await currentSeason();
  const { data: rec, error } = await supabase
    .from("challenger_seasons")
    .select("confirmed_at")
    .eq("season", season)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const confirmedAtMs = rec?.confirmed_at ? Date.parse(rec.confirmed_at as string) : Number.NaN;
  if (!Number.isFinite(confirmedAtMs)) return { confirmedAtMs, entries: [] };

  // Newest columns first: before migration 0053 (door tickets) or 0052 (the
  // three-way) a column is missing, so read what there is.
  const columns = "id, event_id, seed_a, dj_a, seed_b, dj_b, published_at, winner, score_a, score_b";
  const sets = [
    `${columns}, seed_c, dj_c, score_c, tickets_a, tickets_b, tickets_c, saved`,
    `${columns}, seed_c, dj_c, score_c, tickets_a, tickets_b, tickets_c`,
    `${columns}, seed_c, dj_c, score_c`,
    columns,
  ];
  let read = await supabase.from("challenger_battles").select(sets[0]!).eq("season", season);
  for (const cols of sets.slice(1)) {
    if (!read.error || !/seed_c|dj_c|score_c|tickets_|saved|42703/.test(`${read.error.code} ${read.error.message}`)) break;
    read = (await supabase.from("challenger_battles").select(cols).eq("season", season)) as typeof read;
  }
  if (read.error) throw new Error(read.error.message);
  // A published battle without a winner has nothing true to tell.
  const battles = ((read.data ?? []) as unknown as Record<string, unknown>[]).filter(
    (b) => !b.dj_b || !b.published_at || b.winner,
  );
  if (!battles.length) return { confirmedAtMs, entries: [] };

  // Off every battle: on the waiting list, or marked out (e.g. didn't show).
  // Only someone who was told about a battle has anything to hear.
  const inBattle = new Set(battles.flatMap((b) => [b.dj_a, b.dj_b, b.dj_c]).filter(Boolean) as string[]);
  const [{ data: holds }, { data: outs }, published] = await Promise.all([
    supabase.from("challenger_holds").select("dj_id").eq("season", season),
    supabase.from("djs").select("id").eq("season", season).eq("status", "eliminated"),
    supabase.from("challenger_published").select("dj_id, ref, at").eq("season", season),
  ]);
  const waiting = new Set((holds ?? []).map((h) => h.dj_id as string));
  const offBattle = [...new Set([...waiting, ...(outs ?? []).map((d) => d.id as string)])].filter((id) => !inBattle.has(id));
  // Before migration 0070 there's no "Publish changes": the older rules apply.
  const publishedOf = published.error
    ? null
    : new Map((published.data ?? []).map((r) => [r.dj_id as string, { ref: r.ref as string, at: Date.parse(r.at as string) }]));

  const djIds = [...new Set([...inBattle, ...offBattle])];
  const [{ data: djs }, { data: signups }, { data: log, error: logError }, { firstKnockoutNight }] = await Promise.all([
    supabase.from("djs").select("id, stage_name, status, season, booking_email").in("id", djIds),
    supabase.from("signups").select("dj_id, email").in("dj_id", djIds),
    supabase.from("auto_emails").select("dj_id, kind, seq, status, attempts, ref").in("dj_id", djIds).in("kind", [...BATTLE_KINDS]),
    import("./s2-challengers-data"),
  ]);
  if (logError) throw new Error(logError.message);
  // The battles' nights, and the night each DJ off a battle was last told about.
  const toldNight = (ref: string | null) => (ref && ref.includes("|") ? ref.split("|")[0]! : null);
  const eventIds = [
    ...new Set([
      ...battles.map((b) => b.event_id as string | null),
      ...(log ?? []).map((r) => toldNight((r.ref as string | null) ?? null)),
    ]),
  ].filter((v): v is string => Boolean(v) && v !== "none");
  const { data: events } = eventIds.length
    ? await supabase.from("events").select("id, starts_at, doors_at, status, hidden").in("id", eventIds)
    : { data: [] as Record<string, unknown>[] };
  const knockout = await firstKnockoutNight(season);
  const djById = new Map((djs ?? []).map((d) => [d.id as string, d]));
  const evById = new Map((events ?? []).map((e) => [e.id as string, e]));
  const emailOf = new Map<string, string>();
  for (const s of signups ?? []) {
    const e = (s.email as string | null)?.trim();
    if (e) emailOf.set(s.dj_id as string, e);
  }
  const recordedOf = new Map<string, BattleRecorded[]>();
  for (const r of log ?? []) {
    const list = recordedOf.get(r.dj_id as string) ?? [];
    list.push({ kind: r.kind as string, seq: r.seq as number, status: r.status as string, attempts: r.attempts as number | null, ref: (r.ref as string | null) ?? null });
    recordedOf.set(r.dj_id as string, list);
  }

  const entries: Entry[] = [];
  for (const b of battles) {
    const ev = b.event_id ? evById.get(b.event_id as string) : null;
    // A battle on a cancelled or hidden night has nothing true to say.
    if (b.dj_b && (!ev || ev.status === "cancelled" || ev.hidden)) continue;
    // Everyone in the battle: two DJs, three in the three-way, one for a legacy bye.
    const everyone = (
      [
        [b.dj_a, b.seed_a, b.score_a, b.tickets_a],
        [b.dj_b, b.seed_b, b.score_b, b.tickets_b],
        [b.dj_c, b.seed_c, b.score_c, b.tickets_c],
      ] as [string | null | undefined, unknown, unknown, unknown][]
    )
      .filter(([id]) => Boolean(id))
      .map(([id, s, judges, tickets]) => ({ id: id as string, seed: Number(s ?? 0), judges: num(judges), tickets: num(tickets) ?? 0 }));
    // Published: only the result is owed, worked out from the battle as it stands now.
    const published = b.dj_b && b.published_at ? (b.published_at as string) : null;
    const sides: ResultSide[] = everyone.map((x) => ({
      ...x,
      name: (djById.get(x.id)?.stage_name as string | undefined) ?? "TBD",
    }));
    for (const { id: me, seed } of everyone) {
      const dj = djById.get(me);
      if (!dj || dj.season !== season) continue;
      // Publishing marks the losers out, so they still get their result.
      if (dj.status !== "active" && !(published && dj.status === "eliminated")) continue;
      const savedIds = savesOf({
        a: b.dj_a as string,
        b: (b.dj_b as string | null) ?? null,
        c: (b.dj_c as string | null) ?? null,
        winner: (b.winner as string | null) ?? null,
        saved: Array.isArray(b.saved) ? (b.saved as string[]) : [],
      });
      const result = published ? battleResultFor(sides, b.winner as string, me, savedIds) : null;
      // No result to tell, or a winner (or saved DJ) who is out since: nothing true to say.
      if (published && (!result || ((result.through || result.saved) && dj.status !== "active"))) continue;
      const [other, second] = everyone.filter((x) => x.id !== me);
      const opp = other ? djById.get(other.id) : null;
      const opp2 = second ? djById.get(second.id) : null;
      const startsAt = b.dj_b ? ((ev?.starts_at as string | null) ?? null) : null;
      const doorsAt = b.dj_b ? ((ev?.doors_at as string | null) ?? null) : null;
      entries.push({
        djId: me,
        stageName: dj.stage_name as string,
        email: emailOf.get(me) ?? ((dj.booking_email as string | null)?.trim() || ""),
        assignment: {
          djId: me,
          eventId: b.dj_b ? (b.event_id as string) : null,
          startsAt,
          doorsAt,
          opponentId: other?.id ?? null,
          secondOpponentId: second?.id ?? null,
          result:
            published && result
              ? { publishedAt: published, through: result.through, ...(result.saved ? { saved: true } : {}) }
              : null,
          published: publishedOf ? (publishedOf.get(me) ?? null) : undefined,
        },
        input: {
          stageName: dj.stage_name as string,
          seed,
          opponent: other && opp ? { name: opp.stage_name as string, seed: other.seed } : null,
          secondOpponent: second && opp2 ? { name: opp2.stage_name as string, seed: second.seed } : null,
          startsAt,
          doorsAt,
          knockoutStartsAt: knockout?.startsAt ?? null,
          result,
          // Only a Quarter Finals night after this battle's own night.
          quarterFinal:
            knockout && startsAt && Date.parse(knockout.startsAt) > Date.parse(startsAt)
              ? { startsAt: knockout.startsAt, doorsAt: knockout.doorsAt ?? null }
              : null,
        },
        recorded: recordedOf.get(me) ?? [],
      });
    }
  }

  for (const me of offBattle) {
    const dj = djById.get(me);
    const recorded = recordedOf.get(me) ?? [];
    const told = lastNoticeRef(recorded);
    if (!dj || dj.season !== season || told === undefined) continue;
    const standing = dj.status === "eliminated" ? "out" : dj.status === "active" && waiting.has(me) ? "waiting" : null;
    if (!standing) continue;
    const missed = toldNight(told);
    entries.push({
      djId: me,
      stageName: dj.stage_name as string,
      email: emailOf.get(me) ?? ((dj.booking_email as string | null)?.trim() || ""),
      assignment: {
        djId: me,
        eventId: null,
        startsAt: null,
        doorsAt: null,
        opponentId: null,
        standing,
        published: publishedOf ? (publishedOf.get(me) ?? null) : undefined,
      },
      input: {
        stageName: dj.stage_name as string,
        seed: 0,
        opponent: null,
        startsAt: null,
        doorsAt: null,
        knockoutStartsAt: knockout?.startsAt ?? null,
        standing,
        missedStartsAt: missed ? ((evById.get(missed)?.starts_at as string | null) ?? null) : null,
      },
      recorded,
    });
  }
  return { confirmedAtMs, entries };
}

/** The ref of the last battle notice a DJ was sent (what they were last told), or undefined if none. */
function lastNoticeRef(recorded: BattleRecorded[]): string | null | undefined {
  const last = recorded
    .filter((r) => r.kind === "challenger_battle" || r.kind === "challenger_moved")
    .sort((x, y) => (x.kind === y.kind ? x.seq - y.seq : x.kind === "challenger_battle" ? -1 : 1))
    .at(-1);
  return last ? (last.ref ?? null) : undefined;
}

// ------------------------------------------------------------------ publish changes

/** How long after "Publish changes" its emails go. */
export const PUBLISH_DELAY_MS = 3_600_000;

/** When an email due at `ms` actually goes: the hourly check at five past the hour. */
export function sendsAt(ms: number): number {
  const d = new Date(ms);
  d.setUTCMinutes(5, 0, 0);
  return d.getTime() < ms ? d.getTime() + 3_600_000 : d.getTime();
}

/** One DJ whose battle has changed since the last "Publish changes". */
export type KnockoutChange = {
  djId: string;
  stageName: string;
  /** Where they stand now, in words: "Wed, Dec 9 vs FndOut", "out", ... */
  what: string;
  /** False when it's back to what they were last told: nothing to email. */
  emailed: boolean;
};

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });

function describe(e: Entry): string {
  const a = e.assignment;
  if (a.standing === "out") return "out (didn't show)";
  if (a.standing === "waiting") return "on the waiting list for a new night";
  if (!e.input.opponent || !e.input.startsAt) return "straight through to the Quarter Finals";
  const against = [e.input.opponent.name, ...(e.input.secondOpponent ? [e.input.secondOpponent.name] : [])].join(" and ");
  return `${dayOf(e.input.startsAt)} vs ${against}`;
}

/**
 * The changes waiting for "Publish changes", and the published ones whose
 * email hasn't gone yet. Empty before the schedule is confirmed, and before
 * migration 0070.
 */
export async function knockoutChanges(
  supabase: Supabase,
  nowMs: number = Date.now(),
): Promise<{
  ready: boolean;
  pending: KnockoutChange[];
  going: { stageName: string; what: string; at: number }[];
  /** When the emails would go if published now. */
  publishGoesAt: number;
}> {
  const { entries } = await loadEntries(supabase);
  const pending: KnockoutChange[] = [];
  const going: { stageName: string; what: string; at: number }[] = [];
  let ready = false;
  for (const e of entries) {
    const a = e.assignment;
    if (a.published === undefined) continue;
    ready = true;
    // A published battle result has its own email and button.
    if (a.result) continue;
    const ref = assignmentRef(a);
    const told = lastNoticeRef(e.recorded);
    if (a.published?.ref !== ref) {
      pending.push({ djId: e.djId, stageName: e.stageName, what: describe(e), emailed: told !== ref });
    } else if (told !== ref && a.published.at > nowMs) {
      going.push({ stageName: e.stageName, what: describe(e), at: a.published.at });
    }
  }
  const byName = (x: { stageName: string }, y: { stageName: string }) => x.stageName.localeCompare(y.stageName);
  return {
    ready,
    pending: pending.sort(byName),
    going: going.sort((x, y) => x.at - y.at || byName(x, y)),
    publishGoesAt: sendsAt(nowMs + PUBLISH_DELAY_MS),
  };
}

/**
 * "Publish changes": every DJ's battle as it stands now becomes final, and
 * each one whose battle changed since their last email gets one, due at
 * `dueAtMs`. Returns who changed. Throws when it can't save.
 */
export async function publishKnockoutChanges(supabase: Supabase, dueAtMs: number): Promise<KnockoutChange[]> {
  const season = await currentSeason();
  const { entries } = await loadEntries(supabase);
  const rows: { season: number; dj_id: string; ref: string; at: string }[] = [];
  const changes: KnockoutChange[] = [];
  for (const e of entries) {
    const a = e.assignment;
    if (a.published === undefined || a.result) continue;
    const ref = assignmentRef(a);
    if (a.published?.ref === ref) continue;
    rows.push({ season, dj_id: e.djId, ref, at: new Date(dueAtMs).toISOString() });
    changes.push({ djId: e.djId, stageName: e.stageName, what: describe(e), emailed: lastNoticeRef(e.recorded) !== ref });
  }
  if (rows.length) {
    const { error } = await supabase.from("challenger_published").upsert(rows, { onConflict: "venue_id,season,dj_id" });
    if (error) throw new Error(error.message);
  }
  return changes;
}

// ------------------------------------------------------------------ sending

export type ChallengerMailOutcome = {
  paused: boolean;
  checked: number;
  sent: { dj: string; kind: string; seq: number }[];
  skipped: number;
  failed: { dj: string; kind: string; seq: number; error: string }[];
  deferred: number;
};

/** The hourly sweep for the Knockout night emails. Safe to run as often as you like. */
export async function runChallengerMail(
  supabase: Supabase,
  nowMs: number,
  deps: { send?: (to: string, message: S2Email) => Promise<{ sent: boolean; error?: string }> } = {},
): Promise<ChallengerMailOutcome> {
  const outcome: ChallengerMailOutcome = { paused: false, checked: 0, sent: [], skipped: 0, failed: [], deferred: 0 };
  const settings = await readAutoSettings(supabase);
  if (settings.paused) return { ...outcome, paused: true };
  const { confirmedAtMs, entries } = await loadEntries(supabase);
  outcome.checked = entries.length;
  if (!entries.length) return outcome;

  const plans = entries.map((e) => ({
    e,
    decisions: battleDecisions(battleStages(e.assignment, e.recorded, confirmedAtMs), e.recorded, nowMs, (k) => settings.on[k]),
  }));

  const skips = plans.flatMap(({ e, decisions }) =>
    decisions
      .filter((d) => d.action === "skip")
      .map((d) => ({ dj_id: e.djId, kind: d.stage.kind, seq: d.stage.seq, status: "skipped", detail: d.reason ?? null, ref: d.stage.ref })),
  );
  if (skips.length) {
    const { data } = await supabase.from("auto_emails").upsert(skips, { onConflict: "dj_id,kind,seq", ignoreDuplicates: true }).select("id");
    outcome.skipped += data?.length ?? 0;
  }

  const send =
    deps.send ??
    (async (to: string, message: S2Email) => {
      const { sendAutomaticS2 } = await import("./email");
      return sendAutomaticS2(to, message);
    });

  const started = Date.now();
  let first = true;
  for (const { e, decisions } of plans) {
    for (const d of decisions.filter((x) => x.action !== "skip")) {
      if (Date.now() - started > BUDGET_MS) {
        outcome.deferred++;
        continue;
      }
      const { stage } = d;
      const to = e.email;
      let rowId: string | null = null;
      if (d.action === "send") {
        const { data } = await supabase
          .from("auto_emails")
          .upsert(
            {
              dj_id: e.djId,
              kind: stage.kind,
              seq: stage.seq,
              status: to ? "sending" : "skipped",
              email: to || null,
              detail: to ? null : BATTLE_SKIP.noEmail,
              ref: stage.ref,
            },
            { onConflict: "dj_id,kind,seq", ignoreDuplicates: true },
          )
          .select("id");
        rowId = (data?.[0]?.id as string | undefined) ?? null;
        if (rowId && !to) {
          outcome.skipped++;
          continue;
        }
      } else {
        if (!to) continue;
        const { data } = await supabase
          .from("auto_emails")
          .update({ status: "sending", attempts: 2, email: to, ref: stage.ref, updated_at: new Date(nowMs).toISOString() })
          .eq("dj_id", e.djId)
          .eq("kind", stage.kind)
          .eq("seq", stage.seq)
          .eq("status", "failed")
          .lt("attempts", 2)
          .select("id");
        rowId = (data?.[0]?.id as string | undefined) ?? null;
      }
      if (!rowId || !to) continue;
      if (!first) await new Promise((resolve) => setTimeout(resolve, PACE_MS));
      first = false;

      let result: { sent: boolean; error?: string };
      try {
        const message = battleEmailFor(stage, e.input);
        result = await send(to, message);
        if (result.sent) {
          await supabase
            .from("auto_emails")
            .update({ status: "sent", detail: message.subject, updated_at: new Date().toISOString() })
            .eq("id", rowId);
        }
      } catch (error) {
        result = { sent: false, error: error instanceof Error ? error.message : "unknown" };
      }
      if (result.sent) {
        outcome.sent.push({ dj: e.stageName, kind: stage.kind, seq: stage.seq });
      } else {
        const error = result.error ?? "unknown error";
        await supabase
          .from("auto_emails")
          .update({ status: "failed", detail: `Didn't send: ${error}`, updated_at: new Date().toISOString() })
          .eq("id", rowId);
        outcome.failed.push({ dj: e.stageName, kind: stage.kind, seq: stage.seq, error });
      }
    }
  }
  return outcome;
}

// ------------------------------------------------------------------ for the admin pages

/** What is coming up, as rows for "Coming up" and the Scheduled list. Throws before migration 0043. */
export async function plannedChallengerEmails(
  supabase: Supabase,
  nowMs: number,
  settings?: Pick<AutoSettings, "paused" | "on">,
): Promise<UpNext[]> {
  const s = settings ?? (await readAutoSettings(supabase));
  const { confirmedAtMs, entries } = await loadEntries(supabase);
  return entries.flatMap((e) =>
    battlePlanned(battleStages(e.assignment, e.recorded, confirmedAtMs), e.recorded, nowMs, s).map((p) => ({
      djId: e.djId,
      stageName: e.stageName,
      kind: p.stage.kind,
      seq: p.stage.seq,
      at: p.stage.at,
      state: p.state,
    })),
  );
}

/** One DJ's stage, if it is real and still in the future: what skip and undo check first. */
export async function futureBattleStage(
  supabase: Supabase,
  djId: string,
  kind: string,
  seq: number,
  nowMs: number,
): Promise<{ stage: BattleStage; stageName: string } | null> {
  const { confirmedAtMs, entries } = await loadEntries(supabase);
  const e = entries.find((x) => x.djId === djId);
  if (!e) return null;
  const stage = battleStages(e.assignment, e.recorded, confirmedAtMs).find((x) => x.kind === kind && x.seq === seq);
  return stage && stage.at > nowMs ? { stage, stageName: e.stageName } : null;
}
