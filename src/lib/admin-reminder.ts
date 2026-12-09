import { denverToday } from "./dates.ts";
import { adminDigestS2, adminTodoS2, type DigestFacts, type S2Email, type TodoLine } from "./email-s2.ts";
import { loadAdminTodos, type Todo } from "./admin-todo.ts";
import type { createSupabaseAdminClient } from "./supabase/server";

/**
 * Emails the main admin about the to-do list (admin-todo.ts): straight away
 * when a new job appears, and once a morning (from 9 AM Denver) while any is
 * still open. Run by the hourly check.
 *
 * Settings, in site_copy: who (MAIN_ADMIN_KEY), on or off (TODO_REMINDER_KEY,
 * on unless "off"), and what was last sent (TODO_SENT_KEY, JSON), so a job is
 * announced once and reminded at most once a day.
 */
export const MAIN_ADMIN_KEY = "admin.main_email";
export const TODO_REMINDER_KEY = "admin.todo_reminders";
export const TODO_SENT_KEY = "admin.todo_sent";

/** When each job (by its key and wording) was first and last emailed, Denver days. */
export type SentLog = Record<string, { first: string; last: string }>;

const idOf = (t: Pick<Todo, "key" | "title">) => `${t.key}|${t.title}`;

/** The morning reminder doesn't go before this hour, Denver. */
const MORNING_HOUR = 9;

function denverHour(nowMs: number): number {
  return Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", hour: "numeric", hourCycle: "h23" }).format(new Date(nowMs)),
  );
}

/** The log's entry for the morning email itself. */
const DIGEST_ID = "__morning";

/**
 * What to send now, if anything, and the log to keep. Pure, for tests.
 * Each morning from 9 AM: the morning email (to-dos, yesterday, today), once.
 * Any other time: a new job sends at once.
 */
export function planReminder(
  todos: Todo[],
  log: SentLog,
  nowMs: number,
): { send: TodoLine[] | null; morning: boolean; log: SentLog } {
  const today = denverToday(new Date(nowMs));
  const lines: TodoLine[] = todos.map((t) => ({ title: t.title, detail: t.detail, href: t.href, cta: t.cta, isNew: !log[idOf(t)] }));
  const anyNew = lines.some((l) => l.isNew);
  const morning = denverHour(nowMs) >= MORNING_HOUR && log[DIGEST_ID]?.last !== today;
  const send = morning ? lines : anyNew ? lines : null;

  // Keep only jobs still open; stamp them when an email goes.
  const next: SentLog = {};
  if (morning) next[DIGEST_ID] = { first: log[DIGEST_ID]?.first ?? today, last: today };
  else if (log[DIGEST_ID]) next[DIGEST_ID] = log[DIGEST_ID]!;
  for (const t of todos) {
    const id = idOf(t);
    const was = log[id];
    if (send) next[id] = { first: was?.first ?? today, last: today };
    else if (was) next[id] = was;
  }
  return { send, morning, log: next };
}

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

export type ReminderOutcome =
  | { status: "off" | "no_address" | "nothing_to_do" | "already_sent" }
  | { status: "sent"; jobs: number; to: string; morning: boolean }
  | { status: "failed"; error: string };

export async function runAdminTodoReminder(
  supabase: Supabase,
  nowMs: number,
  deps: { send?: (to: string, message: S2Email) => Promise<{ sent: boolean; error?: string }> } = {},
): Promise<ReminderOutcome> {
  const { data } = await supabase
    .from("site_copy")
    .select("key, value")
    .in("key", [MAIN_ADMIN_KEY, TODO_REMINDER_KEY, TODO_SENT_KEY]);
  const get = (k: string) => ((data ?? []).find((r) => r.key === k)?.value as string | null | undefined) ?? "";
  if (get(TODO_REMINDER_KEY).trim().toLowerCase() === "off") return { status: "off" };
  const to = get(MAIN_ADMIN_KEY).trim();
  if (!to) return { status: "no_address" };

  let log: SentLog = {};
  try {
    log = JSON.parse(get(TODO_SENT_KEY) || "{}") as SentLog;
  } catch {
    log = {};
  }

  const todos = await loadAdminTodos(supabase, nowMs, true);
  const plan = planReminder(todos, log, nowMs);
  const save = () =>
    supabase.from("site_copy").upsert({ key: TODO_SENT_KEY, value: JSON.stringify(plan.log) }, { onConflict: "venue_id,key" });

  if (!plan.send) {
    // Forget jobs that are done, so one coming back later counts as new.
    if (JSON.stringify(plan.log) !== JSON.stringify(log)) await save();
    return { status: todos.length ? "already_sent" : "nothing_to_do" };
  }

  const send =
    deps.send ??
    (async (address: string, message: S2Email) => {
      const { sendAutomaticS2 } = await import("./email");
      return sendAutomaticS2(address, message);
    });
  const message = plan.morning
    ? adminDigestS2({ todos: plan.send, facts: await loadDigest(supabase, nowMs) })
    : adminTodoS2({ todos: plan.send });
  const result = await send(to, message);
  if (!result.sent) return { status: "failed", error: result.error ?? "not sent" };
  await save();
  return { status: "sent", jobs: plan.send.length, to, morning: plan.morning };
}

// ------------------------------------------------------------------ the morning facts

/** Midnight at the start of a Denver day (YYYY-MM-DD), as an instant. */
export function denverMidnight(ymd: string): number {
  const noonUtc = Date.parse(`${ymd}T12:00:00Z`);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", timeZoneName: "shortOffset" })
    .formatToParts(new Date(noonUtc))
    .find((p) => p.type === "timeZoneName")?.value ?? "GMT-7";
  const m = /GMT([+-]\d+)(?::(\d+))?/.exec(name);
  const offsetMin = m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0) : -420;
  return Date.parse(`${ymd}T00:00:00Z`) - offsetMin * 60_000;
}

const clock = (ms: number) =>
  new Date(ms)
    .toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" })
    .replace(":00", "");
const dayAndTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).replace(":00", "");

/** Yesterday's numbers and today's plan. Every read fails quietly to zero. */
export async function loadDigest(supabase: Supabase, nowMs: number): Promise<DigestFacts> {
  const today = denverToday(new Date(nowMs));
  const start = denverMidnight(today);
  const yStart = start - 86_400_000 + 3_600_000 * 2; // a DST night is 23 or 25 hours: aim mid-evening, then snap
  const yesterday = denverToday(new Date(yStart));
  const yFrom = new Date(denverMidnight(yesterday)).toISOString();
  const yTo = new Date(start).toISOString();
  const tEnd = denverMidnight(denverToday(new Date(start + 36 * 3_600_000)));
  const soft = async <T, F>(p: PromiseLike<T>, f: F): Promise<T | F> => {
    try {
      return await p;
    } catch {
      return f;
    }
  };
  const { AUTO_NAMES, nextAutomaticEmails } = await import("./voting-mail.ts");
  const { loadVoterReminderAdmin, REMINDER_NAME } = await import("./voter-reminders.ts");
  const { CURRENT_SEASON } = await import("./signup-terms.ts");

  const [signups, votes, autoSent, remindersSent, campaigns, events, upcoming, reminders] = await Promise.all([
    soft(supabase.from("signups").select("id", { count: "exact", head: true }).eq("season", CURRENT_SEASON).gte("created_at", yFrom).lt("created_at", yTo), { count: 0 }),
    soft(supabase.from("votes").select("id", { count: "exact", head: true }).gte("created_at", yFrom).lt("created_at", yTo), { count: 0 }),
    soft(supabase.from("auto_emails").select("kind").eq("status", "sent").gte("updated_at", yFrom).lt("updated_at", yTo).limit(5000), { data: [] }),
    soft(supabase.from("voter_reminder_log").select("voter_id", { count: "exact", head: true }).eq("day", yesterday).eq("status", "sent"), { count: 0 }),
    soft(supabase.from("email_campaigns").select("subject, sent_count").eq("status", "sent").gte("sent_at", yFrom).lt("sent_at", yTo), { data: [] }),
    soft(supabase.from("events").select("label, kind, starts_at, doors_at, status, hidden").gte("starts_at", new Date(start).toISOString()).order("starts_at").limit(10), { data: [] }),
    soft(nextAutomaticEmails(supabase, nowMs), []),
    soft(loadVoterReminderAdmin(supabase, nowMs), null),
  ]);

  const tally = new Map<string, number>();
  for (const r of ((autoSent as { data: { kind: string }[] | null }).data ?? [])) {
    const name = AUTO_NAMES[r.kind as keyof typeof AUTO_NAMES] ?? r.kind;
    tally.set(name, (tally.get(name) ?? 0) + 1);
  }
  const rs = (remindersSent as { count: number | null }).count ?? 0;
  if (rs) tally.set(REMINDER_NAME, rs);
  for (const c of ((campaigns as { data: { subject: string; sent_count: number | null }[] | null }).data ?? [])) {
    tally.set(c.subject, (tally.get(c.subject) ?? 0) + (c.sent_count ?? 0));
  }

  const live = ((events as { data: { label: string; kind: string; starts_at: string; doors_at: string | null; status: string | null; hidden: boolean | null }[] | null }).data ?? [])
    .filter((e) => e.status !== "cancelled" && !e.hidden);
  const tonightEv = live.find((e) => Date.parse(e.starts_at) < tEnd);
  const nextEv = live.find((e) => e !== tonightEv && Date.parse(e.starts_at) >= tEnd);

  const dueToday = new Map<string, { count: number; at: number }>();
  for (const u of upcoming as { kind: keyof typeof AUTO_NAMES; at: number; state: string }[]) {
    if (u.at >= tEnd || (u.state !== "scheduled" && u.state !== "due")) continue;
    const name = AUTO_NAMES[u.kind] ?? u.kind;
    const was = dueToday.get(name);
    dueToday.set(name, { count: (was?.count ?? 0) + 1, at: Math.min(was?.at ?? u.at, Math.max(u.at, nowMs)) });
  }
  const r = reminders as { asked: number; upcoming: { at: number; due?: boolean }[] } | null;
  const rToday = r?.upcoming.find((x) => x.due || x.at < tEnd);
  if (r && rToday && r.asked > 0) dueToday.set(REMINDER_NAME, { count: r.asked, at: Math.max(rToday.at, nowMs) });

  return {
    yesterday: {
      signups: (signups as { count: number | null }).count ?? 0,
      votes: (votes as { count: number | null }).count ?? 0,
      emails: [...tally].map(([name, count]) => ({ name, count })),
    },
    today: {
      tonight: tonightEv ? `${tonightEv.label}, doors ${clock(Date.parse(tonightEv.doors_at ?? tonightEv.starts_at))}` : null,
      emails: [...dueToday].sort((a, b) => a[1].at - b[1].at).map(([name, v]) => ({ name, count: v.count, time: clock(v.at) })),
      next: nextEv ? `${nextEv.label}, ${dayAndTime(nextEv.starts_at)}` : null,
    },
  };
}
