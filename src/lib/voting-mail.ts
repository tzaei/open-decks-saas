/**
 * The voting-week emails every drawn DJ gets, sent by themselves.
 *
 * For each Season 2 DJ on the board with a voting window, five moments.
 * Only draw nights give a DJ a window (the draw sets it; a judged round never
 * does: see applyNightWindow and saveVoteWindow in admin/tonight/actions.ts),
 * so these only ever go for a draw night's vote:
 *
 *   voting_open   when their window opens
 *   daily         every 24 hours after that (seq = 1, 2, ...), until a few
 *                 hours before the close, with their place when it means
 *                 something
 *   final_hours   N hours before the close (Admin → Email, default 2)
 *   closed        at the close, with a button to the results on the main page
 *
 * plus the drawn email itself, which drawSignup sends at the draw and records
 * here so the log shows it.
 *
 * Nothing is scheduled ahead. Every hourly outbox tick calls `runVotingMail`,
 * which works out from the window alone what is due right now and sends it.
 * Each send is claimed first with a row in `auto_emails` (unique per DJ, kind
 * and seq), so a second tick, or two at once, sends nothing twice. Moving a
 * window in Admin → Voting moves its emails with it.
 *
 * Late ticks never burst: only the latest due email for a DJ goes, earlier
 * ones that never went are recorded as skipped, and nothing goes more than
 * three hours after its moment (the closed email: a day).
 *
 * The due-logic is pure (`votingStages`, `dueDecisions`, `plannedSends`,
 * `placeFor`) and tested in voting-mail.test.ts. The database half reads and
 * writes only `djs`, `signups`, `standings`, `site_copy` and `auto_emails`,
 * and mails only the DJ.
 */

import type { createSupabaseAdminClient } from "./supabase/server";
import { placeOnNight, type Night } from "./nights.ts";
import {
  dailyReminderS2,
  finalHoursS2,
  S2_SITE,
  votingClosedS2,
  votingOpenS2,
  type S2Email,
  type VotingPlace,
} from "./email-s2.ts";

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

export const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How late a tick may still send an email (all but the closed one). */
export const FRESH_MS = 3 * HOUR;
/** How late the closed email may still go. */
export const CLOSED_LATE_MS = 24 * HOUR;
/** Wait between sends: the provider allows two a second. */
const PACE_MS = 550;
/** Stop starting new sends after this long; the rest go next hour. */
const BUDGET_MS = 120_000;

// ------------------------------------------------------------------ kinds

export type VotingKind = "voting_open" | "daily" | "final_hours" | "closed";
/** The Knockout night emails (s2-challenger-mail.ts). */
export type BattleMailKind = "challenger_battle" | "challenger_moved" | "challenger_reminder" | "challenger_result";
/** The morning-of-an-Open-Decks-night emails (s2-draw-day-mail.ts). */
export type DrawDayKind = "hat_tonight" | "no_need_tonight";
/** Everything that can show in "Coming up". */
export type PlannedKind = VotingKind | BattleMailKind | DrawDayKind;
export type AutoKind = "drawn" | PlannedKind;
export const AUTO_KINDS: AutoKind[] = [
  "drawn",
  "voting_open",
  "daily",
  "final_hours",
  "closed",
  "hat_tonight",
  "no_need_tonight",
  "challenger_battle",
  "challenger_moved",
  "challenger_reminder",
  "challenger_result",
];

export function isAutoKind(kind: string): kind is AutoKind {
  return (AUTO_KINDS as string[]).includes(kind);
}

/** Plain names, for the admin page and the log. */
export const AUTO_NAMES: Record<AutoKind, string> = {
  drawn: "You've been drawn",
  voting_open: "Voting is open",
  daily: "Daily reminder",
  final_hours: "Last hours",
  closed: "Voting closed",
  hat_tonight: "In the hat tonight",
  no_need_tonight: "You don't need to come tonight",
  challenger_battle: "Your Knockout battle",
  challenger_moved: "Your battle moved",
  challenger_reminder: "Knockout night reminder",
  challenger_result: "Knockout result",
};

// ------------------------------------------------------------------ switches

/** site_copy keys. Missing means on, and 2 hours. */
export const AUTO_ALL_KEY = "auto.all";
export const AUTO_FINAL_HOURS_KEY = "auto.final_hours_before";
export const autoKey = (kind: AutoKind) => `auto.${kind}`;
/** When the hourly check last ran (ISO), written by the cron route on every run. */
export const AUTO_LAST_CHECK_KEY = "auto.last_check";
/**
 * The daily reminder to voters who ticked the box (voter-reminders.ts). Not
 * an AutoKind: it goes to voters, not to a DJ, and has no stages.
 */
export const VOTER_REMINDER_KEY = "auto.voter_reminder";
export const AUTO_KEYS = [
  AUTO_ALL_KEY,
  AUTO_FINAL_HOURS_KEY,
  AUTO_LAST_CHECK_KEY,
  VOTER_REMINDER_KEY,
  ...AUTO_KINDS.map(autoKey),
];

export const FINAL_HOURS_MIN = 1;
export const FINAL_HOURS_MAX = 12;
export const FINAL_HOURS_DEFAULT = 2;

export type AutoSettings = {
  /** The master switch is off: nothing automatic goes to DJs or voters. */
  paused: boolean;
  on: Record<AutoKind, boolean>;
  /** The daily voter reminder is on (default on). The master switch still wins. */
  voterReminder: boolean;
  /** The last-hours email goes this many hours before the close. */
  finalHoursBefore: number;
  /** When the hourly check last ran, or null if it never has. */
  lastCheck: string | null;
};

const isOff = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "off";

/** Reads the stored switches. Anything missing or unreadable is the default. */
export function parseAutoSettings(values: Record<string, string | undefined>): AutoSettings {
  const n = Number.parseInt(values[AUTO_FINAL_HOURS_KEY] ?? "", 10);
  return {
    paused: isOff(values[AUTO_ALL_KEY]),
    on: Object.fromEntries(AUTO_KINDS.map((k) => [k, !isOff(values[autoKey(k)])])) as Record<
      AutoKind,
      boolean
    >,
    voterReminder: !isOff(values[VOTER_REMINDER_KEY]),
    finalHoursBefore:
      Number.isFinite(n) && n >= FINAL_HOURS_MIN && n <= FINAL_HOURS_MAX ? n : FINAL_HOURS_DEFAULT,
    lastCheck: Number.isFinite(Date.parse(values[AUTO_LAST_CHECK_KEY] ?? "")) ? values[AUTO_LAST_CHECK_KEY]! : null,
  };
}

export async function readAutoSettings(supabase: Supabase): Promise<AutoSettings> {
  try {
    const { data } = await supabase.from("site_copy").select("key, value").in("key", AUTO_KEYS);
    return parseAutoSettings(
      Object.fromEntries((data ?? []).map((r) => [r.key as string, (r.value as string | null) ?? ""])),
    );
  } catch {
    return parseAutoSettings({});
  }
}

/** For a summary card: is the master switch off? */
export async function automaticEmailsPaused(supabase: Supabase): Promise<boolean> {
  return (await readAutoSettings(supabase)).paused;
}

// ------------------------------------------------------------------ the due-logic

export type Stage = {
  kind: VotingKind;
  seq: number;
  /** When it is due. */
  at: number;
  /** The last moment it may still go. */
  until: number;
};

export const stageKey = (kind: string, seq: number) => `${kind}:${seq}`;

/** How many days voting runs, counting a part day: Fri noon to Mon noon is 3. */
export function votingDays(opensMs: number, closesMs: number): number {
  return Math.max(1, Math.ceil((closesMs - opensMs) / DAY));
}

/**
 * Every email one window gets, in order.
 *
 * Daily reminders land every 24 hours from the open while there is still more
 * than an hour between them and the last-hours email; with the default 2
 * hours that means "before closes − 3h". A Fri 12:00 → Mon 12:00 window gets:
 * open Fri 12, day 2 Sat 12, day 3 Sun 12, last hours Mon 10, closed Mon 12.
 */
export function votingStages(
  opensMs: number,
  closesMs: number,
  finalHoursBefore: number = FINAL_HOURS_DEFAULT,
): Stage[] {
  if (!Number.isFinite(opensMs) || !Number.isFinite(closesMs) || closesMs <= opensMs) return [];
  const finalAt = closesMs - finalHoursBefore * HOUR;
  const stages: Stage[] = [
    { kind: "voting_open", seq: 0, at: opensMs, until: Math.min(opensMs + FRESH_MS, closesMs) },
  ];
  const dailyCutoff = finalAt - HOUR;
  for (let seq = 1; opensMs + seq * DAY < dailyCutoff; seq++) {
    const at = opensMs + seq * DAY;
    stages.push({ kind: "daily", seq, at, until: Math.min(at + FRESH_MS, finalAt) });
  }
  if (finalAt > opensMs) {
    stages.push({ kind: "final_hours", seq: 0, at: finalAt, until: Math.min(finalAt + FRESH_MS, closesMs) });
  }
  stages.push({ kind: "closed", seq: 0, at: closesMs, until: closesMs + CLOSED_LATE_MS });
  return stages;
}

export type Recorded = { status: string; attempts?: number | null };

export type Decision = {
  stage: Stage;
  action: "send" | "retry" | "skip";
  /** Why, for a skip. Plain words: it is what the log shows. */
  reason?: string;
};

export const SKIP_REASONS = {
  replaced: "Not sent: a later email replaced it (the hourly check ran late)",
  late: "Not sent: too late by the time the hourly check ran",
  off: "Not sent: this email is switched off",
  noEmail: "Not sent: no email address on file",
} as const;

/**
 * What to do for one DJ at `nowMs`.
 *
 * Only the latest stage whose moment has passed is a candidate. Any earlier
 * one that never went is recorded as skipped, so a tick that wakes up late
 * sends one current email, never a burst of stale ones. The candidate goes if
 * it is still fresh and switched on; a failed send is tried once more.
 */
export function dueDecisions(
  stages: Stage[],
  recorded: Map<string, Recorded>,
  nowMs: number,
  isOn: (kind: VotingKind) => boolean = () => true,
): Decision[] {
  const due = stages.filter((s) => s.at <= nowMs);
  if (!due.length) return [];
  const latest = due[due.length - 1]!;
  const out: Decision[] = [];
  for (const stage of due.slice(0, -1)) {
    if (!recorded.has(stageKey(stage.kind, stage.seq))) {
      out.push({ stage, action: "skip", reason: SKIP_REASONS.replaced });
    }
  }
  const rec = recorded.get(stageKey(latest.kind, latest.seq));
  const fresh = nowMs <= latest.until;
  if (!rec) {
    if (!fresh) out.push({ stage: latest, action: "skip", reason: SKIP_REASONS.late });
    else if (!isOn(latest.kind)) out.push({ stage: latest, action: "skip", reason: SKIP_REASONS.off });
    else out.push({ stage: latest, action: "send" });
  } else if (rec.status === "failed" && (rec.attempts ?? 1) < 2 && fresh && isOn(latest.kind)) {
    out.push({ stage: latest, action: "retry" });
  }
  return out;
}

export type PlannedState =
  /** Will go at its time. */
  | "scheduled"
  /** Its time has come; it goes at the next hourly check. */
  | "due"
  /** An admin skipped it for this DJ. */
  | "skipped"
  /** That email is switched off. */
  | "off"
  /** Every automatic email is paused. */
  | "paused";

export type Planned = { stage: Stage; state: PlannedState };

/** What is still to come for one DJ, for the admin's "Up next" list. */
export function plannedSends(
  stages: Stage[],
  recorded: Map<string, Recorded>,
  nowMs: number,
  settings: Pick<AutoSettings, "paused" | "on">,
): Planned[] {
  const state = (stage: Stage, waiting: PlannedState): PlannedState => {
    const rec = recorded.get(stageKey(stage.kind, stage.seq));
    if (rec?.status === "skipped") return "skipped";
    if (settings.paused) return "paused";
    if (!settings.on[stage.kind]) return "off";
    return waiting;
  };
  const out: Planned[] = [];
  const now = dueDecisions(stages, recorded, nowMs, (k) => settings.on[k]).find(
    (d) => d.action === "send" || d.action === "retry",
  );
  if (now) out.push({ stage: now.stage, state: settings.paused ? "paused" : "due" });
  for (const stage of stages) {
    if (stage.at > nowMs) out.push({ stage, state: state(stage, "scheduled") });
  }
  return out;
}

// ------------------------------------------------------------------ places

/**
 * Their place on their own night ("#3 of 11 on Night 1"), or null when it
 * would mean nothing: ranks hidden in Settings, voting not started, or the
 * night level (everyone on zero at noon Friday is not "#1 of 11"). Ties share
 * a rank. Never a vote count. `nights` are the season's nights as the front
 * page reads them (`loadSeasonNights`), so the email and the board agree.
 * Judged nights are skipped: voting emails are only ever about a draw night.
 */
export function placeFor(djId: string, nights: Night[], tallyVisibility: string | null): VotingPlace {
  if (!tallyVisibility || tallyVisibility === "hidden") return null;
  // Only draw nights are voted on: a judged night (judges only) never gives a place.
  const place = placeOnNight(
    nights.filter((n) => !n.judged),
    djId,
  );
  if (!place || place.rank == null) return null;
  return { rank: place.rank, of: place.of, tied: place.tied, night: place.night.label };
}

// ------------------------------------------------------------------ the letters

export type VotingEmailInput = {
  stageName: string;
  opensAt: string;
  closesAt: string;
  /** Their kit page, or their profile. */
  link: string;
  place: VotingPlace;
  finalHoursBefore: number;
  headerUrl?: string;
};

/** The email for one stage. Pure: the send path, the test send and the preview all use it. */
export function votingEmailFor(stage: Pick<Stage, "kind" | "seq">, input: VotingEmailInput): S2Email {
  const { stageName, opensAt, closesAt, link, place, headerUrl } = input;
  switch (stage.kind) {
    case "voting_open":
      return votingOpenS2({ stageName, closesAt, link, headerUrl });
    case "daily":
      return dailyReminderS2({
        day: stage.seq + 1,
        days: votingDays(Date.parse(opensAt), Date.parse(closesAt)),
        closesAt,
        place,
        link,
        headerUrl,
      });
    case "final_hours":
      return finalHoursS2({ hours: input.finalHoursBefore, closesAt, place, link, headerUrl });
    case "closed":
      return votingClosedS2({ stageName, place, headerUrl });
  }
}

export function djLink(dj: { kit_token?: string | null; slug: string }): string {
  return dj.kit_token ? `${S2_SITE}/kit/${dj.kit_token}` : `${S2_SITE}/djs/${dj.slug}`;
}

// ------------------------------------------------------------------ the database half

type DjRow = {
  id: string;
  slug: string;
  stage_name: string;
  kit_token: string | null;
  booking_email: string | null;
  voting_opens_at: string;
  voting_closes_at: string;
};

const DJ_COLUMNS = "id, slug, stage_name, kit_token, booking_email, voting_opens_at, voting_closes_at";

async function currentSeason(): Promise<number> {
  const { CURRENT_SEASON } = await import("./signup-terms");
  return CURRENT_SEASON;
}

/** This season's DJs on the board with a window, and what is recorded for them. */
async function loadWindows(
  supabase: Supabase,
  filter: { openedBy?: number; closedAfter: number },
): Promise<{ djs: DjRow[]; recorded: Map<string, Map<string, Recorded>> }> {
  let query = supabase
    .from("djs")
    .select(DJ_COLUMNS)
    .eq("season", await currentSeason())
    .eq("status", "active")
    .not("voting_opens_at", "is", null)
    .not("voting_closes_at", "is", null)
    .gt("voting_closes_at", new Date(filter.closedAfter).toISOString());
  if (filter.openedBy !== undefined) {
    query = query.lte("voting_opens_at", new Date(filter.openedBy).toISOString());
  }
  const { data: djs, error } = await query;
  if (error) throw new Error(`couldn't read the board: ${error.message}`);
  const rows = (djs ?? []) as DjRow[];
  const recorded = new Map<string, Map<string, Recorded>>();
  if (rows.length) {
    const { data: rec, error: recError } = await supabase
      .from("auto_emails")
      .select("dj_id, kind, seq, status, attempts")
      .in("dj_id", rows.map((d) => d.id));
    if (recError) throw new Error(`couldn't read the automatic email log: ${recError.message}`);
    for (const r of rec ?? []) {
      const m = recorded.get(r.dj_id as string) ?? new Map<string, Recorded>();
      m.set(stageKey(r.kind as string, r.seq as number), {
        status: r.status as string,
        attempts: r.attempts as number | null,
      });
      recorded.set(r.dj_id as string, m);
    }
  }
  return { djs: rows, recorded };
}

export type VotingMailOutcome = {
  paused: boolean;
  checked: number;
  sent: { dj: string; kind: VotingKind; seq: number }[];
  skipped: number;
  failed: { dj: string; kind: VotingKind; seq: number; error: string }[];
  /** Sends left for the next tick because this one ran out of time. */
  deferred: number;
};

/**
 * The hourly sweep. Stateless and safe to run as often as you like: what is
 * due is worked out from the windows and the `auto_emails` rows every time.
 */
export async function runVotingMail(
  supabase: Supabase,
  nowMs: number,
  deps: { send?: (to: string, message: S2Email) => Promise<{ sent: boolean; error?: string }> } = {},
): Promise<VotingMailOutcome> {
  const outcome: VotingMailOutcome = { paused: false, checked: 0, sent: [], skipped: 0, failed: [], deferred: 0 };
  const settings = await readAutoSettings(supabase);
  if (settings.paused) return { ...outcome, paused: true };

  const { djs, recorded } = await loadWindows(supabase, {
    openedBy: nowMs,
    closedAfter: nowMs - CLOSED_LATE_MS - HOUR,
  });
  outcome.checked = djs.length;
  if (!djs.length) return outcome;

  const plans = djs.map((dj) => ({
    dj,
    decisions: dueDecisions(
      votingStages(Date.parse(dj.voting_opens_at), Date.parse(dj.voting_closes_at), settings.finalHoursBefore),
      recorded.get(dj.id) ?? new Map(),
      nowMs,
      (k) => settings.on[k],
    ),
  }));
  if (!plans.some((p) => p.decisions.length)) return outcome;

  // Skips first: cheap, and they keep the log honest even if sending fails.
  const skips = plans.flatMap(({ dj, decisions }) =>
    decisions
      .filter((d) => d.action === "skip")
      .map((d) => ({ dj_id: dj.id, kind: d.stage.kind, seq: d.stage.seq, status: "skipped", detail: d.reason ?? null })),
  );
  if (skips.length) {
    const { data } = await supabase
      .from("auto_emails")
      .upsert(skips, { onConflict: "dj_id,kind,seq", ignoreDuplicates: true })
      .select("id");
    outcome.skipped += data?.length ?? 0;
  }

  const sends = plans.flatMap(({ dj, decisions }) =>
    decisions.filter((d) => d.action !== "skip").map((d) => ({ dj, decision: d })),
  );
  if (!sends.length) return outcome;

  // Who to mail: the address they entered with, else the one on their row.
  const ids = [...new Set(sends.map((s) => s.dj.id))];
  const { data: signups } = await supabase.from("signups").select("dj_id, email").in("dj_id", ids);
  const emailOf = new Map<string, string>();
  for (const s of signups ?? []) {
    const e = (s.email as string | null)?.trim();
    if (e) emailOf.set(s.dj_id as string, e);
  }

  // Places, from the same nights the front page shows.
  const season = await currentSeason();
  const { data: board } = await supabase
    .from("standings")
    .select("id, stage_name, vote_rank, tally_visibility, voting_opens_at, voting_closes_at, final_votes")
    .eq("season", season);
  const boardRows = (board ?? []) as { id: string; vote_rank: number | null; tally_visibility: string | null }[];
  const { loadSeasonNights } = await import("./nights-data");
  const { nights } = await loadSeasonNights(season, nowMs, {
    client: supabase,
    standings: boardRows,
    typeNames: null,
  });
  let visibility = boardRows[0]?.tally_visibility ?? null;
  if (!visibility) {
    const { data: s } = await supabase.from("settings").select("tally_visibility").limit(1).maybeSingle();
    visibility = (s?.tally_visibility as string | null) ?? null;
  }

  const send =
    deps.send ??
    (async (to: string, message: S2Email) => {
      const { sendAutomaticS2 } = await import("./email");
      return sendAutomaticS2(to, message);
    });

  const started = Date.now();
  let first = true;
  for (const { dj, decision } of sends) {
    if (Date.now() - started > BUDGET_MS) {
      outcome.deferred++;
      continue;
    }
    const { stage } = decision;
    const to = emailOf.get(dj.id) ?? dj.booking_email?.trim() ?? "";

    // Claim it. A row already there means another tick has it.
    let rowId: string | null = null;
    if (decision.action === "send") {
      const { data } = await supabase
        .from("auto_emails")
        .upsert(
          {
            dj_id: dj.id,
            kind: stage.kind,
            seq: stage.seq,
            status: to ? "sending" : "skipped",
            email: to || null,
            detail: to ? null : SKIP_REASONS.noEmail,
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
        .update({ status: "sending", attempts: 2, email: to || null, updated_at: new Date(nowMs).toISOString() })
        .eq("dj_id", dj.id)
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
      const message = votingEmailFor(stage, {
        stageName: dj.stage_name,
        opensAt: dj.voting_opens_at,
        closesAt: dj.voting_closes_at,
        link: djLink(dj),
        place: stage.kind === "voting_open" ? null : placeFor(dj.id, nights, visibility),
        finalHoursBefore: settings.finalHoursBefore,
      });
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
      outcome.sent.push({ dj: dj.stage_name, kind: stage.kind, seq: stage.seq });
    } else {
      const error = result.error ?? "unknown error";
      await supabase
        .from("auto_emails")
        .update({ status: "failed", detail: `Didn't send: ${error}`, updated_at: new Date().toISOString() })
        .eq("id", rowId);
      outcome.failed.push({ dj: dj.stage_name, kind: stage.kind, seq: stage.seq, error });
    }
  }
  return outcome;
}

// ------------------------------------------------------------------ for the admin pages

export type UpNext = {
  /** The DJ's id, or the sign-up's for an entry still in the hat (`signup`). */
  djId: string;
  stageName: string;
  kind: PlannedKind;
  /** It goes to an entry still in the hat, not a DJ. */
  signup?: boolean;
  /** A sign-up new since the last Open Decks night: gets "You're in the hat". */
  fresh?: boolean;
  seq: number;
  /** When it is due, ms. */
  at: number;
  state: PlannedState;
};

/**
 * The next automatic emails to drawn DJs, soonest first, by the same rules
 * the sweep uses. Includes ones an admin skipped (so they can be put back)
 * and ones switched off (so nobody is surprised they don't go).
 *
 * Every one by default. It used to stop at ten, and with eleven DJs drawn the
 * page said "Voting is open to 10 DJs" when eleven were getting it. A caller
 * that wants fewer passes a limit and must say "and N more" itself
 * (`groupUpNext` counts from the full list).
 */
export async function nextAutomaticEmails(
  supabase: Supabase,
  nowMs: number,
  limit: number = Number.POSITIVE_INFINITY,
): Promise<UpNext[]> {
  const settings = await readAutoSettings(supabase);
  const { djs, recorded } = await loadWindows(supabase, { closedAfter: nowMs - CLOSED_LATE_MS - HOUR });
  const all: UpNext[] = djs.flatMap((dj) =>
    plannedSends(
      votingStages(Date.parse(dj.voting_opens_at), Date.parse(dj.voting_closes_at), settings.finalHoursBefore),
      recorded.get(dj.id) ?? new Map(),
      nowMs,
      settings,
    ).map((p) => ({
      djId: dj.id,
      stageName: dj.stage_name,
      kind: p.stage.kind,
      seq: p.stage.seq,
      at: p.stage.at,
      state: p.state,
    })),
  );
  // The Knockout night and Open Decks morning emails, by their own rules.
  // Each fails soft (nothing listed) while its database update isn't applied.
  try {
    const { plannedChallengerEmails } = await import("./s2-challenger-mail");
    all.push(...(await plannedChallengerEmails(supabase, nowMs, settings)));
  } catch {
    // Not switched on yet.
  }
  try {
    const { plannedDrawDayEmails } = await import("./s2-draw-day-mail");
    all.push(...(await plannedDrawDayEmails(supabase, nowMs, settings)));
  } catch {
    // Not switched on yet.
  }
  const sorted = all.sort((a, b) => a.at - b.at || a.stageName.localeCompare(b.stageName));
  return Number.isFinite(limit) ? sorted.slice(0, Math.max(0, limit)) : sorted;
}

/** One email going to several DJs at the same moment: "Voting is open → 11 DJs · Fri 12 PM". */
export type UpNextGroup = {
  kind: PlannedKind;
  seq: number;
  /** When it is due, ms. */
  at: number;
  /** Every DJ it is planned for, in name order, each with their own state. */
  djs: { djId: string; stageName: string; state: PlannedState; signup?: boolean; fresh?: boolean }[];
  /** How many will actually get it (scheduled or due). */
  going: number;
  /** How many an admin skipped. */
  skipped: number;
  /** "due" if any is due now, else "scheduled" if any will go, else the shared reason it won't. */
  state: PlannedState;
};

/**
 * The planned list, one row per email per moment rather than per DJ.
 *
 * Pure. Soonest first; DJs inside a group by name. A group's state is what
 * the row should say at a glance: going if anybody is getting it, otherwise
 * why nobody is (paused, off, or every one skipped).
 */
export function groupUpNext(list: UpNext[]): UpNextGroup[] {
  const groups = new Map<string, UpNextGroup>();
  for (const u of list) {
    const key = `${u.kind}:${u.seq}:${u.at}`;
    let g = groups.get(key);
    if (!g) {
      g = { kind: u.kind, seq: u.seq, at: u.at, djs: [], going: 0, skipped: 0, state: u.state };
      groups.set(key, g);
    }
    g.djs.push({
      djId: u.djId,
      stageName: u.stageName,
      state: u.state,
      ...(u.signup ? { signup: true } : {}),
      ...(u.fresh ? { fresh: true } : {}),
    });
    if (u.state === "scheduled" || u.state === "due") g.going += 1;
    if (u.state === "skipped") g.skipped += 1;
  }
  const rank: Record<PlannedState, number> = { due: 0, scheduled: 1, paused: 2, off: 3, skipped: 4 };
  return [...groups.values()]
    .map((g) => ({
      ...g,
      djs: g.djs.sort((a, b) => a.stageName.localeCompare(b.stageName)),
      state: g.djs.reduce<PlannedState>((best, d) => (rank[d.state] < rank[best] ? d.state : best), g.state),
    }))
    .sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind) || a.seq - b.seq);
}

/**
 * One stage of one DJ's window, if it is real and still in the future: what
 * the skip and undo buttons check before writing anything.
 */
export async function futureStageFor(
  supabase: Supabase,
  djId: string,
  kind: VotingKind,
  seq: number,
  nowMs: number,
): Promise<{ stage: Stage; stageName: string } | null> {
  const settings = await readAutoSettings(supabase);
  const { data } = await supabase
    .from("djs")
    .select("stage_name, voting_opens_at, voting_closes_at, season, status")
    .eq("id", djId)
    .maybeSingle();
  if (!data?.voting_opens_at || !data.voting_closes_at) return null;
  if (data.status !== "active" || data.season !== (await currentSeason())) return null;
  const stage = votingStages(
    Date.parse(data.voting_opens_at as string),
    Date.parse(data.voting_closes_at as string),
    settings.finalHoursBefore,
  ).find((s) => s.kind === kind && s.seq === seq);
  if (!stage || stage.at <= nowMs) return null;
  return { stage, stageName: data.stage_name as string };
}
