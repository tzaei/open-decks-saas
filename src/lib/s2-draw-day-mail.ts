/**
 * The morning-of emails for an Open Decks (draw) night, sent by themselves
 * from the hourly check at 10 AM Denver on the day:
 *
 *   hat_tonight      "Still in the hat": to every Season 2 entry still
 *                    waiting to be drawn (signed up, not drawn, not declined
 *                    or a duplicate), on every Open Decks night except the
 *                    season's first. On the last one it says so plainly.
 *                    Someone who signed up since the last Open Decks night
 *                    gets "You're in the hat" instead: it's their first.
 *   no_need_tonight  "You don't need to come tonight": to every Season 2 DJ
 *                    drawn on an earlier night and still in. Not once the
 *                    Knockout night schedule is confirmed: by then they
 *                    have their battle email instead.
 *
 * Each send is claimed first in `auto_emails` (the hat ones by signup_id,
 * the DJ ones by dj_id; seq is the night's date, 20261111), so nothing goes
 * twice. Only on the day, between 10 AM and doors: a tick that misses the
 * window sends nothing late. Respects the pause and each switch.
 */

import type { createSupabaseAdminClient } from "./supabase/server";
import { reminderMoment } from "./s2-challengers.ts";
import { newInHatS2, noNeedTonightS2, stillInHatS2, type S2Email } from "./email-s2.ts";
import { readAutoSettings, type AutoSettings, type DrawDayKind, type UpNext } from "./voting-mail.ts";

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

const PACE_MS = 550;
const BUDGET_MS = 90_000;

// ------------------------------------------------------------------ pure

export type DrawNightRow = {
  id: string;
  startsAt: string;
  doorsAt: string | null;
  status?: string | null;
  hidden?: boolean | null;
};

export type DrawMorning = {
  night: DrawNightRow;
  /** The night's date as a number, 20261111: the log's seq. */
  seq: number;
  /** 10 AM Denver on the day. */
  at: number;
  /** Doors. */
  until: number;
  /** The last Open Decks night on the calendar. */
  last: boolean;
  /** Signed up after this (the night before's end): new since then, so "You're in the hat". */
  newSince: number;
};

/** How long after an Open Decks night starts it counts as over: a door sign-up that night was in its draw. */
const NIGHT_LENGTH_MS = 6 * 3_600_000;

/**
 * The mornings these emails go on: every Open Decks night on the calendar
 * (not cancelled, not hidden) except the first, in date order, the last one
 * marked. With fewer than two nights, none.
 */
export function drawMornings(nights: DrawNightRow[]): DrawMorning[] {
  const live = nights
    .filter((n) => n.status !== "cancelled" && !n.hidden)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return live.slice(1).map((night, i, rest) => {
    const m = reminderMoment(night.startsAt, night.doorsAt);
    const newSince = Date.parse(live[i]!.startsAt) + NIGHT_LENGTH_MS;
    return { night, seq: m.seq, at: m.at, until: m.until, last: i === rest.length - 1, newSince };
  });
}

/** Signed up after the night before: their first Open Decks night. */
export function isNewSignup(createdAt: string | null | undefined, m: Pick<DrawMorning, "newSince">): boolean {
  return Boolean(createdAt) && Date.parse(createdAt!) > m.newSince;
}

/** The morning that is on now (10 AM to doors), or null. */
export function morningNow(mornings: DrawMorning[], nowMs: number): DrawMorning | null {
  return mornings.find((m) => m.at <= nowMs && nowMs <= m.until) ?? null;
}

/** The next morning to show in "Coming up": the one on now, else the next one to come. */
export function nextMorning(mornings: DrawMorning[], nowMs: number): DrawMorning | null {
  return morningNow(mornings, nowMs) ?? mornings.find((m) => m.at > nowMs) ?? null;
}

/** The email for one kind. Pure: the send, the test and the preview all use it. */
export function drawDayEmailFor(
  kind: DrawDayKind,
  input: { stageName: string; startsAt: string; doorsAt: string | null; last: boolean; headerUrl?: string; fresh?: boolean },
): S2Email {
  const { fresh, ...rest } = input;
  return kind === "hat_tonight"
    ? fresh
      ? newInHatS2(rest)
      : stillInHatS2(rest)
    : noNeedTonightS2({ stageName: input.stageName, startsAt: input.startsAt, headerUrl: input.headerUrl });
}

/**
 * One address once: an entry made twice under two names still gets one
 * email. Keeps the first row for each address (case-insensitive).
 */
export function onePerAddress<T extends { email: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = r.email.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ------------------------------------------------------------------ reading

type Recipient = { id: string; stageName: string; email: string; signup: boolean; fresh?: boolean };

async function currentSeason(): Promise<number> {
  const { CURRENT_SEASON } = await import("./signup-terms");
  return CURRENT_SEASON;
}

async function loadMornings(supabase: Supabase, season: number): Promise<DrawMorning[]> {
  const { data, error } = await supabase
    .from("events")
    .select("id, starts_at, doors_at, status, hidden")
    .eq("season", season)
    .eq("kind", "lottery")
    .order("starts_at");
  if (error) throw new Error(error.message);
  return drawMornings(
    (data ?? []).map((e) => ({
      id: e.id as string,
      startsAt: e.starts_at as string,
      doorsAt: (e.doors_at as string | null) ?? null,
      status: e.status as string | null,
      hidden: e.hidden as boolean | null,
    })),
  );
}

/** Whether the Knockout night schedule is confirmed (false before migration 0043). */
async function scheduleConfirmed(supabase: Supabase, season: number): Promise<boolean> {
  try {
    const { data, error } = await supabase.from("challenger_seasons").select("confirmed_at").eq("season", season).maybeSingle();
    return !error && Boolean(data?.confirmed_at);
  } catch {
    return false;
  }
}

/** Who gets each email for a morning. */
async function recipients(
  supabase: Supabase,
  season: number,
  m: DrawMorning,
): Promise<{ hat: Recipient[]; noNeed: Recipient[] }> {
  const [{ data: pending, error }, { data: djs, error: djError }, { data: drawn }] = await Promise.all([
    supabase.from("signups").select("id, stage_name, email, created_at").eq("season", season).eq("status", "pending").order("created_at"),
    supabase.from("djs").select("id, stage_name, booking_email, status, season, entered_at").eq("season", season).eq("status", "active"),
    supabase.from("signups").select("dj_id, email, drawn_event_id").eq("season", season).eq("status", "drawn"),
  ]);
  if (error || djError) throw new Error((error ?? djError)!.message);
  const hat = onePerAddress(
    (pending ?? []).map((s) => ({
      id: s.id as string,
      stageName: s.stage_name as string,
      email: (s.email as string | null) ?? "",
      signup: true,
      fresh: isNewSignup(s.created_at as string | null, m),
    })),
  );
  let noNeed: Recipient[] = [];
  if (!(await scheduleConfirmed(supabase, season))) {
    const signupOf = new Map((drawn ?? []).map((s) => [s.dj_id as string, s]));
    noNeed = onePerAddress(
      (djs ?? [])
        // Drawn on an earlier night: not tonight's, and on the board before this morning.
        .filter((d) => signupOf.get(d.id as string)?.drawn_event_id !== m.night.id)
        .filter((d) => !d.entered_at || Date.parse(d.entered_at as string) < m.at)
        .map((d) => ({
          id: d.id as string,
          stageName: d.stage_name as string,
          email: ((signupOf.get(d.id as string)?.email as string | null) ?? (d.booking_email as string | null) ?? "").trim(),
          signup: false,
        })),
    );
  }
  return { hat, noNeed };
}

type Logged = { status: string; attempts: number | null };

async function readLog(supabase: Supabase, seq: number): Promise<Map<string, Logged>> {
  const { data, error } = await supabase
    .from("auto_emails")
    .select("dj_id, signup_id, kind, status, attempts")
    .in("kind", ["hat_tonight", "no_need_tonight"])
    .eq("seq", seq);
  if (error) throw new Error(error.message);
  return new Map(
    (data ?? []).map((r) => [
      `${r.kind}:${(r.kind === "hat_tonight" ? r.signup_id : r.dj_id) as string}`,
      { status: r.status as string, attempts: r.attempts as number | null },
    ]),
  );
}

// ------------------------------------------------------------------ sending

export type DrawDayOutcome = {
  paused: boolean;
  night: string | null;
  sent: number;
  skipped: number;
  failed: { to: string; kind: DrawDayKind; error: string }[];
  deferred: number;
};

/** The hourly sweep for the Open Decks morning emails. */
export async function runDrawDayMail(
  supabase: Supabase,
  nowMs: number,
  deps: { send?: (to: string, message: S2Email) => Promise<{ sent: boolean; error?: string }> } = {},
): Promise<DrawDayOutcome> {
  const outcome: DrawDayOutcome = { paused: false, night: null, sent: 0, skipped: 0, failed: [], deferred: 0 };
  const settings = await readAutoSettings(supabase);
  if (settings.paused) return { ...outcome, paused: true };
  const season = await currentSeason();
  const m = morningNow(await loadMornings(supabase, season), nowMs);
  if (!m) return outcome;
  outcome.night = m.night.id;
  const log = await readLog(supabase, m.seq);
  const { hat, noNeed } = await recipients(supabase, season, m);

  const send =
    deps.send ??
    (async (to: string, message: S2Email) => {
      const { sendAutomaticS2 } = await import("./email");
      return sendAutomaticS2(to, message);
    });

  const started = Date.now();
  let first = true;
  const jobs: { kind: DrawDayKind; r: Recipient }[] = [
    ...(settings.on.hat_tonight ? hat.map((r) => ({ kind: "hat_tonight" as const, r })) : []),
    ...(settings.on.no_need_tonight ? noNeed.map((r) => ({ kind: "no_need_tonight" as const, r })) : []),
  ];
  for (const { kind, r } of jobs) {
    const key = `${kind}:${r.id}`;
    const rec = log.get(key);
    const retry = rec?.status === "failed" && (rec.attempts ?? 1) < 2;
    if (rec && !retry) continue;
    if (Date.now() - started > BUDGET_MS) {
      outcome.deferred++;
      continue;
    }
    const who = r.signup ? { signup_id: r.id } : { dj_id: r.id };
    const conflict = r.signup ? "signup_id,kind,seq" : "dj_id,kind,seq";
    let rowId: string | null = null;
    if (!retry) {
      const { data } = await supabase
        .from("auto_emails")
        .upsert(
          { ...who, kind, seq: m.seq, status: r.email ? "sending" : "skipped", email: r.email || null, detail: r.email ? null : "Not sent: no email address on file" },
          { onConflict: conflict, ignoreDuplicates: true },
        )
        .select("id");
      rowId = (data?.[0]?.id as string | undefined) ?? null;
      if (rowId && !r.email) {
        outcome.skipped++;
        continue;
      }
    } else {
      const { data } = await supabase
        .from("auto_emails")
        .update({ status: "sending", attempts: 2, updated_at: new Date(nowMs).toISOString() })
        .eq(r.signup ? "signup_id" : "dj_id", r.id)
        .eq("kind", kind)
        .eq("seq", m.seq)
        .eq("status", "failed")
        .select("id");
      rowId = (data?.[0]?.id as string | undefined) ?? null;
    }
    if (!rowId || !r.email) continue;
    if (!first) await new Promise((resolve) => setTimeout(resolve, PACE_MS));
    first = false;
    let result: { sent: boolean; error?: string };
    try {
      const message = drawDayEmailFor(kind, { stageName: r.stageName, startsAt: m.night.startsAt, doorsAt: m.night.doorsAt, last: m.last, fresh: r.fresh });
      result = await send(r.email, message);
      if (result.sent) {
        await supabase.from("auto_emails").update({ status: "sent", detail: message.subject, updated_at: new Date().toISOString() }).eq("id", rowId);
      }
    } catch (error) {
      result = { sent: false, error: error instanceof Error ? error.message : "unknown" };
    }
    if (result.sent) outcome.sent++;
    else {
      const error = result.error ?? "unknown error";
      await supabase.from("auto_emails").update({ status: "failed", detail: `Didn't send: ${error}`, updated_at: new Date().toISOString() }).eq("id", rowId);
      outcome.failed.push({ to: r.stageName, kind, error });
    }
  }
  return outcome;
}

// ------------------------------------------------------------------ for the admin pages

/**
 * The next Open Decks morning's emails, one row per person, for "Coming up"
 * and the Scheduled list. Who is listed is who would get it if it went now.
 * Throws if the calendar can't be read.
 */
export async function plannedDrawDayEmails(
  supabase: Supabase,
  nowMs: number,
  settings?: Pick<AutoSettings, "paused" | "on">,
): Promise<UpNext[]> {
  const s = settings ?? (await readAutoSettings(supabase));
  const season = await currentSeason();
  const m = nextMorning(await loadMornings(supabase, season), nowMs);
  if (!m) return [];
  let log = new Map<string, Logged>();
  try {
    log = await readLog(supabase, m.seq);
  } catch {
    // Before migration 0043 the hat rows can't be logged; listed as planned.
  }
  const { hat, noNeed } = await recipients(supabase, season, m);
  const due = m.at <= nowMs;
  const rows: UpNext[] = [];
  for (const [kind, list] of [
    ["hat_tonight", hat],
    ["no_need_tonight", noNeed],
  ] as const) {
    for (const r of list) {
      const rec = log.get(`${kind}:${r.id}`);
      if (rec && rec.status !== "skipped") continue;
      rows.push({
        djId: r.id,
        stageName: r.stageName,
        kind,
        seq: m.seq,
        at: m.at,
        ...(r.signup ? { signup: true } : {}),
        ...(r.fresh ? { fresh: true } : {}),
        state: rec?.status === "skipped" ? "skipped" : s.paused ? "paused" : !s.on[kind] ? "off" : due ? "due" : "scheduled",
      });
    }
  }
  return rows;
}

/** One person's row, if it is real and still in the future: what skip and undo check first. */
export async function futureDrawDayStage(
  supabase: Supabase,
  id: string,
  kind: DrawDayKind,
  seq: number,
  nowMs: number,
): Promise<{ stageName: string; signup: boolean } | null> {
  const rows = await plannedDrawDayEmails(supabase, nowMs);
  const hit = rows.find((r) => r.djId === id && r.kind === kind && r.seq === seq && r.at > nowMs);
  return hit ? { stageName: hit.stageName, signup: Boolean(hit.signup) } : null;
}
