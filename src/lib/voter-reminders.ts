/**
 * The daily reminder to voters who ticked the box.
 *
 * Who: voters who have already voted in this voting window (this night's
 * open → close), and who also have `marketing_opt_in` true (they ticked "Yes,
 * email me: a reminder each day voting is open, plus news and events from
 * OPEN DECKS and The Warehouse", or tapped "Remind me to vote tomorrow"),
 * whose address is verified, who isn't flagged, and whose address can be
 * read. "Your vote is back" only makes sense to someone who voted this time:
 * people who voted in an earlier night, or never, don't get it.
 *
 * When: once per Denver day, on each day a draw night's voting is open
 * (judged nights have no voting). It may go from max(10 AM, the open + 5
 * minutes) until min(9 PM, the close − 1 hour). A Fri 12 PM → Mon 12 PM
 * window gets: Fri from 12:05 PM, Sat and Sun from 10 AM, Mon 10 to 11 AM.
 * Nothing on a day whose window is gone before 10 AM, nothing after the
 * close, nothing after 9 PM. Wall-clock hours are read in Denver for that day,
 * so the DST change does not move them.
 *
 * Nothing is scheduled ahead. Every hourly outbox tick calls
 * `runVoterReminders` right after `runVotingMail`; it works out from the
 * nights alone whether today's reminder may go now, and who hasn't had it.
 * Each send is claimed first with a row in `voter_reminder_log` (unique per
 * voter and day, migration 0042), so a second tick, or two at once, sends
 * nobody a second one. Someone who already voted today is recorded as
 * skipped instead. A tick that runs out of time leaves the rest for the next
 * hour: someone missed at 10 AM gets it at 11.
 *
 * Marketing mail: each one carries the unsubscribe line and the one-click
 * List-Unsubscribe headers, the same link campaigns use (/unsubscribe turns
 * `marketing_opt_in` off). Obeys Admin → Email's master pause (auto.all) and
 * its own switch (auto.voter_reminder, default on).
 *
 * The due-logic (`slotOn`, `dueReminder`, `upcomingReminders`), the
 * recipient rules (`planReminders`) and the log summary are pure and tested
 * in voter-reminders.test.ts, as is the sweep itself against an in-memory
 * database.
 */

import type { createSupabaseAdminClient } from "./supabase/server";
import { denverToday, voteDay } from "./dates.ts";
import { denverLocalToMs } from "./denver-time.ts";
import { S2_SITE, S2_VOTE_URL, voterReminderS2, type S2Email } from "./email-s2.ts";
import type { Night } from "./nights.ts";
import { readAutoSettings } from "./voting-mail.ts";

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The reminder goes from this Denver hour... */
export const REMIND_FROM_HOUR = 10;
/** ...and never at or after this one. */
export const REMIND_STOP_HOUR = 21;
/** On the first day, not before the open plus this. */
export const AFTER_OPEN_MS = 5 * MINUTE;
/** Not in the last hour of voting: too late to be worth an email. */
export const BEFORE_CLOSE_MS = HOUR;
/** Wait between sends: the provider allows two a second. */
const PACE_MS = 550;
/** Stop starting new sends after this long; the rest go next hour. */
export const REMINDER_BUDGET_MS = 150_000;

export const REMINDER_NAME = "Voter reminder";

export const REMINDER_SKIP = {
  voted: "Already voted today",
  noEmail: "No readable email on file",
} as const;

// ------------------------------------------------------------------ the due-logic

/** A draw night's voting window, numbered as the front page's tabs are. */
export type VoteWindow = { number: number; label: string; opensAt: string; closesAt: string };

/** When one window's reminder may go on one Denver day. */
export type Slot = { day: string; from: number; until: number; window: VoteWindow };

/** YYYY-MM-DD, n days on. */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** The instant a Denver wall-clock hour falls on, on a Denver day. */
function denverAt(day: string, hour: number): number {
  return denverLocalToMs(`${day}T${String(hour).padStart(2, "0")}:00`) ?? Number.NaN;
}

/** When one window's reminder may go on `day` (Denver YYYY-MM-DD), or null if not that day. */
export function slotOn(day: string, w: VoteWindow): Slot | null {
  const opens = Date.parse(w.opensAt);
  const closes = Date.parse(w.closesAt);
  if (!Number.isFinite(opens) || !Number.isFinite(closes) || closes <= opens) return null;
  const from = Math.max(denverAt(day, REMIND_FROM_HOUR), opens + AFTER_OPEN_MS);
  const until = Math.min(denverAt(day, REMIND_STOP_HOUR), closes - BEFORE_CLOSE_MS);
  return Number.isFinite(from) && Number.isFinite(until) && from < until ? { day, from, until, window: w } : null;
}

export type DueReminder = {
  /** The Denver day it is for: the log's `day`. */
  day: string;
  /** The night the email names: of those it may go for now, the one closing soonest. */
  window: VoteWindow;
  /** Stop starting sends at this instant (9 PM, or the close − 1 hour). */
  until: number;
  /** Where "Vote now" goes: the night's tab when two or more nights are open. */
  link: string;
};

const openAt = (w: VoteWindow, nowMs: number) => Date.parse(w.opensAt) <= nowMs && nowMs < Date.parse(w.closesAt);

/** Today's reminder, if it may go at `nowMs`; null if not now. */
export function dueReminder(windows: VoteWindow[], nowMs: number): DueReminder | null {
  const day = denverToday(new Date(nowMs));
  const live = windows
    .map((w) => slotOn(day, w))
    .filter((s): s is Slot => s !== null && s.from <= nowMs && nowMs < s.until)
    .sort(
      (a, b) =>
        Date.parse(a.window.closesAt) - Date.parse(b.window.closesAt) || a.window.number - b.window.number,
    );
  const pick = live[0];
  if (!pick) return null;
  const several = windows.filter((w) => openAt(w, nowMs)).length >= 2;
  return {
    day,
    window: pick.window,
    until: pick.until,
    link: several ? `${S2_SITE}/?night=${pick.window.number}#vote` : S2_VOTE_URL,
  };
}

/** One day's reminder, for the admin's "Coming up". */
export type UpcomingReminder = { day: string; at: number; due: boolean };

/**
 * Every day still to come with a reminder, soonest first: when it starts
 * going, and `due` when that is already now (it goes at the next hourly
 * check). A day whose reminder has gone (`doneToday`) or whose time has passed
 * is left out.
 */
export function upcomingReminders(
  windows: VoteWindow[],
  nowMs: number,
  opts: { doneToday?: boolean; maxDays?: number } = {},
): UpcomingReminder[] {
  const closes = windows.map((w) => Date.parse(w.closesAt)).filter(Number.isFinite);
  if (!closes.length) return [];
  const today = denverToday(new Date(nowMs));
  const last = denverToday(new Date(Math.max(...closes)));
  const out: UpcomingReminder[] = [];
  for (let i = 0, day = today; day <= last && i < (opts.maxDays ?? 14); i++, day = addDays(today, i)) {
    const slots = windows.map((w) => slotOn(day, w)).filter((s): s is Slot => s !== null);
    if (!slots.length) continue;
    const from = Math.min(...slots.map((s) => s.from));
    const until = Math.max(...slots.map((s) => s.until));
    if (day === today) {
      if (opts.doneToday || nowMs >= until) continue;
      out.push({ day, at: from, due: nowMs >= from });
    } else {
      out.push({ day, at: from, due: false });
    }
  }
  return out;
}

/**
 * The draw nights' windows, numbered the way the front page numbers its tabs
 * (it drops nights with nobody left on them, then counts from 1), so a
 * ?night= link opens the right one. Judged nights are never voted on.
 * `people` is the season's public DJs (active and out); null keeps the
 * nights' own numbers.
 */
export function voteWindowsFrom(
  nights: Night[],
  people: { id: string; status: string | null }[] | null,
): VoteWindow[] {
  const shown = people
    ? (() => {
        const onBoard = new Set(people.filter((p) => p.status === "active").map((p) => p.id));
        const listed = new Set(people.map((p) => p.id));
        return nights
          .map((n) => ({ ...n, djs: n.djs.filter((d) => (n.judged ? listed : onBoard).has(d.id)) }))
          .filter((n) => n.djs.length > 0)
          .map((n, i) => ({ ...n, number: i + 1 }));
      })()
    : nights;
  return shown
    .filter((n) => !n.judged && n.opensAt && n.closesAt)
    .map((n) => ({ number: n.number, label: n.label, opensAt: n.opensAt!, closesAt: n.closesAt! }));
}

// ------------------------------------------------------------------ who

export type ReminderVoter = { id: string; email_encrypted: string | null };

/**
 * Who gets today's reminder, from the voters who asked (already filtered to
 * opted in, verified and not flagged): only those who have voted in this
 * voting window, and not yet in today's log. Of those, anyone who has
 * already voted today is skipped instead.
 */
export function planReminders(
  voters: ReminderVoter[],
  logged: Set<string>,
  votedToday: Set<string>,
  votedThisWindow: Set<string>,
): { send: ReminderVoter[]; skipVoted: ReminderVoter[] } {
  const send: ReminderVoter[] = [];
  const skipVoted: ReminderVoter[] = [];
  const seen = new Set<string>();
  for (const v of voters) {
    if (seen.has(v.id) || logged.has(v.id) || !votedThisWindow.has(v.id)) continue;
    seen.add(v.id);
    // No readable address is found out at send time and logged as such.
    (votedToday.has(v.id) ? skipVoted : send).push(v);
  }
  return { send, skipVoted };
}

/** The email for one voter on one day. Pure: the send, the test and the preview all use it. */
export function reminderEmailFor(due: Pick<DueReminder, "day" | "window" | "link">, unsubscribeUrl: string | null, headerUrl?: string): S2Email {
  return voterReminderS2({
    night: due.window.label,
    closesAt: due.window.closesAt,
    today: due.day,
    link: due.link,
    unsubscribeUrl,
    headerUrl,
  });
}

// ------------------------------------------------------------------ the log, in words

export type LogRow = { day: string; status: string; detail: string | null; created_at: string };

export type DaySummary = {
  day: string;
  sent: number;
  /** Already voted that day. */
  voted: number;
  /** Not sent for any other reason (no readable address). */
  otherSkipped: number;
  failed: number;
  /** Claimed, still going (or stopped mid-send). */
  sending: number;
  /** The latest row that day. */
  lastAt: string;
};

/** The log, one line per day, newest first. Counts only: never an address. */
export function summarizeReminderLog(rows: LogRow[]): DaySummary[] {
  const days = new Map<string, DaySummary>();
  for (const r of rows) {
    const d =
      days.get(r.day) ??
      { day: r.day, sent: 0, voted: 0, otherSkipped: 0, failed: 0, sending: 0, lastAt: r.created_at };
    if (r.status === "sent") d.sent++;
    else if (r.status === "failed") d.failed++;
    else if (r.status === "sending") d.sending++;
    else if (r.detail === REMINDER_SKIP.voted) d.voted++;
    else d.otherSkipped++;
    if (Date.parse(r.created_at) > Date.parse(d.lastAt)) d.lastAt = r.created_at;
    days.set(r.day, d);
  }
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** "Sent to 132 people. 41 had already voted that day. 2 couldn't send." */
export function daySentence(d: DaySummary): { line: string; detail: string | null } {
  const line = d.sent > 0 ? `Sent the voter reminder to ${people(d.sent)}` : "The voter reminder didn't go to anyone";
  const notes = [
    d.voted ? `${d.voted} had already voted that day, so they didn't get one.` : "",
    d.otherSkipped ? `${d.otherSkipped} had no readable email on file.` : "",
    d.failed ? `${d.failed} couldn't send (the email provider refused it).` : "",
    d.sending ? `${d.sending} ${d.sending === 1 ? "was" : "were"} still sending.` : "",
  ].filter(Boolean);
  return { line, detail: notes.length ? notes.join(" ") : null };
}

// ------------------------------------------------------------------ the database half

const PAGE = 1000;

/** Every row of a paged select. A single select stops at 1,000. */
async function pageAll<T>(
  read: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  cap = 50_000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** The voters who asked: opted in, verified, not flagged. The `voter_reminders` audience's rule. */
async function askedVoters(supabase: Supabase): Promise<ReminderVoter[]> {
  return pageAll<ReminderVoter>((from, to) =>
    supabase
      .from("voters")
      .select("id, email_encrypted")
      .eq("marketing_opt_in", true)
      .eq("flagged", false)
      .not("verified_at", "is", null)
      .order("created_at", { ascending: true })
      .range(from, to),
  );
}

async function loggedOn(supabase: Supabase, day: string): Promise<Set<string>> {
  const rows = await pageAll<{ voter_id: string }>((from, to) =>
    supabase.from("voter_reminder_log").select("voter_id").eq("day", day).order("voter_id").range(from, to),
  );
  return new Set(rows.map((r) => r.voter_id));
}

async function votedOn(supabase: Supabase, voteDate: string): Promise<Set<string>> {
  const rows = await pageAll<{ voter_id: string }>((from, to) =>
    supabase.from("votes").select("voter_id").eq("vote_date", voteDate).order("voter_id").range(from, to),
  );
  return new Set(rows.map((r) => r.voter_id));
}

/** Everyone who voted between this window's open and close. */
async function votedInWindow(supabase: Supabase, w: VoteWindow): Promise<Set<string>> {
  const rows = await pageAll<{ voter_id: string }>((from, to) =>
    supabase
      .from("votes")
      .select("voter_id")
      .gte("created_at", w.opensAt)
      .lte("created_at", w.closesAt)
      .order("voter_id")
      .range(from, to),
  );
  return new Set(rows.map((r) => r.voter_id));
}

/** This season's draw-night windows, from the same nights the front page shows. */
export async function loadVoteWindows(supabase: Supabase, nowMs: number): Promise<VoteWindow[]> {
  const { CURRENT_SEASON } = await import("./signup-terms");
  const { data: board } = await supabase
    .from("standings")
    .select("id, stage_name, vote_rank, voting_opens_at, voting_closes_at, final_votes")
    .eq("season", CURRENT_SEASON);
  const { data: djs, error: djsError } = await supabase
    .from("public_djs")
    .select("id, status")
    .eq("season", CURRENT_SEASON)
    .in("status", ["active", "eliminated"]);
  const { loadSeasonNights } = await import("./nights-data");
  const { nights } = await loadSeasonNights(CURRENT_SEASON, nowMs, {
    client: supabase,
    standings: (board ?? []) as { id: string }[],
    typeNames: null,
  });
  return voteWindowsFrom(nights, djsError ? null : ((djs ?? []) as { id: string; status: string | null }[]));
}

export type VoterReminderOutcome = {
  paused?: boolean;
  off?: boolean;
  /** Whether today's reminder may go right now. */
  due: boolean;
  day?: string;
  night?: string;
  /** Voters who asked and weren't handled yet today, when this tick started. */
  waiting: number;
  sent: number;
  skipped: number;
  failed: number;
  /** Left for the next tick because this one ran out of time (or reached 9 PM). */
  deferred: number;
};

export type VoterReminderDeps = {
  send?: (to: string, message: S2Email, unsubscribeUrl: string) => Promise<{ sent: boolean; error?: string }>;
  decrypt?: (encrypted: string) => string;
  unsubscribeUrl?: (email: string) => string;
  windows?: (supabase: Supabase, nowMs: number) => Promise<VoteWindow[]>;
  /** Real time, for the budget and the 9 PM stop. */
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  budgetMs?: number;
};

/**
 * The hourly sweep. Stateless and safe to run as often as you like: who is
 * due is worked out from the nights, the voters and today's log every time.
 * Never sends to anyone twice in a Denver day.
 */
export async function runVoterReminders(
  supabase: Supabase,
  nowMs: number,
  deps: VoterReminderDeps = {},
): Promise<VoterReminderOutcome> {
  const outcome: VoterReminderOutcome = { due: false, waiting: 0, sent: 0, skipped: 0, failed: 0, deferred: 0 };
  const settings = await readAutoSettings(supabase);
  if (settings.paused) return { ...outcome, paused: true };
  if (!settings.voterReminder) return { ...outcome, off: true };

  const windows = await (deps.windows ?? loadVoteWindows)(supabase, nowMs);
  const due = dueReminder(windows, nowMs);
  if (!due) return outcome;
  outcome.due = true;
  outcome.day = due.day;
  outcome.night = due.window.label;

  const [voters, logged, voted, votedThisWindow] = await Promise.all([
    askedVoters(supabase),
    loggedOn(supabase, due.day),
    votedOn(supabase, voteDay(new Date(nowMs))),
    votedInWindow(supabase, due.window),
  ]);
  const plan = planReminders(voters, logged, voted, votedThisWindow);
  outcome.waiting = plan.send.length + plan.skipVoted.length;

  // Skips first: cheap, and they keep the log honest even if sending fails.
  for (let i = 0; i < plan.skipVoted.length; i += 500) {
    const rows = plan.skipVoted.slice(i, i + 500).map((v) => ({
      voter_id: v.id,
      day: due.day,
      status: "skipped",
      detail: REMINDER_SKIP.voted,
    }));
    const { data } = await supabase
      .from("voter_reminder_log")
      .upsert(rows, { onConflict: "voter_id,day", ignoreDuplicates: true })
      .select("voter_id");
    outcome.skipped += data?.length ?? 0;
  }
  if (!plan.send.length) return outcome;

  const crypto = deps.decrypt && deps.unsubscribeUrl ? null : await import("./crypto");
  const decrypt = deps.decrypt ?? crypto!.decryptEmail;
  const unsubscribeUrl =
    deps.unsubscribeUrl ?? ((email: string) => `${S2_SITE}/unsubscribe?t=${crypto!.signUnsubscribe(email)}`);
  const send =
    deps.send ??
    (async (to: string, message: S2Email, unsub: string) => {
      const { sendAutomaticMarketingS2 } = await import("./email");
      return sendAutomaticMarketingS2(to, message, unsub);
    });
  // Starts at the sweep's own "now" and runs on in real time: the same thing
  // on the site, and it keeps the 9 PM stop in step with nowMs in tests.
  const realStart = Date.now();
  const clock = deps.clock ?? (() => nowMs + (Date.now() - realStart));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const budget = deps.budgetMs ?? REMINDER_BUDGET_MS;

  const started = clock();
  let first = true;
  const mark = (voterId: string, status: string, detail: string | null) =>
    supabase.from("voter_reminder_log").update({ status, detail }).eq("voter_id", voterId).eq("day", due.day);

  for (let i = 0; i < plan.send.length; i++) {
    const t = clock();
    if (t - started > budget || t >= due.until) {
      outcome.deferred = plan.send.length - i;
      break;
    }
    const voter = plan.send[i]!;

    let to = "";
    try {
      to = decrypt(voter.email_encrypted ?? "").trim();
    } catch {
      to = "";
    }

    // Claim it. A row already there means another tick has it (or it went).
    const { data: claimed } = await supabase
      .from("voter_reminder_log")
      .upsert(
        {
          voter_id: voter.id,
          day: due.day,
          status: to ? "sending" : "skipped",
          detail: to ? null : REMINDER_SKIP.noEmail,
        },
        { onConflict: "voter_id,day", ignoreDuplicates: true },
      )
      .select("voter_id");
    if (!claimed?.length) continue;
    if (!to) {
      outcome.skipped++;
      continue;
    }

    if (!first) await sleep(PACE_MS);
    first = false;

    let result: { sent: boolean; error?: string };
    let subject = "";
    try {
      const unsub = unsubscribeUrl(to);
      const message = reminderEmailFor(due, unsub);
      subject = message.subject;
      result = await send(to, message, unsub);
    } catch (error) {
      result = { sent: false, error: error instanceof Error ? error.message : "unknown" };
    }
    if (result.sent) {
      await mark(voter.id, "sent", subject);
      outcome.sent++;
    } else {
      await mark(voter.id, "failed", `Didn't send: ${result.error ?? "unknown error"}`);
      outcome.failed++;
    }
  }
  return outcome;
}

// ------------------------------------------------------------------ for the admin page

export type VoterReminderAdmin = {
  /** Voters who asked (opted in, verified, not flagged) right now. */
  asked: number;
  upcoming: UpcomingReminder[];
  /** Today's reminder: handled already (sent, skipped or failed). */
  handledToday: number;
  /** Newest first. */
  days: DaySummary[];
  /** False when the log can't be read (migration 0042 not applied yet). */
  ok: boolean;
};

/** What Admin → Email → Automatic emails shows about the voter reminder. Never an address. */
export async function loadVoterReminderAdmin(supabase: Supabase, nowMs: number): Promise<VoterReminderAdmin> {
  const today = denverToday(new Date(nowMs));
  const [askedRes, windows, logRes] = await Promise.all([
    supabase
      .from("voters")
      .select("id", { count: "exact", head: true })
      .eq("marketing_opt_in", true)
      .eq("flagged", false)
      .not("verified_at", "is", null),
    loadVoteWindows(supabase, nowMs).catch(() => [] as VoteWindow[]),
    pageAll<LogRow>(
      (from, to) =>
        supabase
          .from("voter_reminder_log")
          .select("day, status, detail, created_at")
          .gte("created_at", new Date(nowMs - 30 * 24 * HOUR).toISOString())
          .order("created_at", { ascending: false })
          .range(from, to),
      20_000,
    ).then(
      (rows) => ({ rows, ok: true }),
      () => ({ rows: [] as LogRow[], ok: false }),
    ),
  ]);
  const days = summarizeReminderLog(logRes.rows);
  const todays = days.find((d) => d.day === today);
  const handledToday = todays ? todays.sent + todays.voted + todays.otherSkipped + todays.failed + todays.sending : 0;
  const asked = askedRes.count ?? 0;
  return {
    asked,
    // Without its log nothing can send, so nothing is "coming up".
    upcoming: logRes.ok
      ? upcomingReminders(windows, nowMs, { doneToday: Boolean(todays) && handledToday >= asked })
      : [],
    handledToday,
    days,
    ok: logRes.ok,
  };
}
