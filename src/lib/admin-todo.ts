import { denverNightOf, denverToday } from "./dates.ts";
import type { createSupabaseAdminClient } from "./supabase/server";

/**
 * "These things need to get done": the admin's to-do list.
 *
 * One list, worked out from the database on every admin page, so Home's big
 * list and the bar across the top of every other page always say the same
 * thing. Only jobs a person can actually do, each with the one page that does
 * it, most urgent first. Every read fails quietly to "nothing to do" for that
 * item: a to-do list must never be the thing that breaks a page.
 */

export type Todo = {
  key: string;
  /** What to do, as an instruction: "Add Wednesday, Nov 11 to the Calendar". */
  title: string;
  /** Why, in one sentence. */
  detail: string;
  href: string;
  /** The button's words: "Open the Calendar". */
  cta: string;
  /** Today, or something is broken: shown first and in the warning colour. */
  urgent: boolean;
};

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

const DAY = 86_400_000;

/** The Calendar is under construction: don't send anyone there yet. */
export const CALENDAR_PAUSED = false;

/** "Wednesday, Nov 11" for a Denver YYYY-MM-DD. */
function dayWords(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

/** The next Wednesday on or after today, in Denver, as YYYY-MM-DD. */
export function nextWednesday(nowMs: number): string {
  const today = denverToday(new Date(nowMs));
  const d = new Date(`${today}T12:00:00Z`);
  const add = (3 - d.getUTCDay() + 7) % 7;
  return new Date(d.getTime() + add * DAY).toISOString().slice(0, 10);
}

type EventRow = { label: string; kind: string; starts_at: string; status: string | null };

/** The pure part: the list from what was read. Exported for tests. */
export function buildTodos(input: {
  nowMs: number;
  isSuper: boolean;
  events: EventRow[];
  lateEmails: number;
  inboxWaiting: number;
  autoPaused: boolean;
  lastCheck: string | null;
  votingStopped: boolean;
  votingWindowOpen: boolean;
  /** Nobody is set to get the to-do emails (Settings → Main admin). */
  noMainAdmin?: boolean;
  /** Tests set this; the site uses CALENDAR_PAUSED. */
  calendarPaused?: boolean;
  /** The Knockout battles (internally "challenger"): locked yet, and confirmed (emails sent)? */
  knockouts?: { locked: boolean; confirmed: boolean } | null;
  /** Knockout DJs on the waiting list (no battle yet). */
  knockoutWaiting?: number;
  /** Knockout nights with battles whose results aren't published yet. */
  unpublishedKnockouts?: { id: string; label: string; starts_at: string; status: string | null }[];
}): Todo[] {
  const { nowMs } = input;
  const todos: Todo[] = [];
  const live = input.events.filter((e) => e.status !== "cancelled");
  const tonightKey = denverNightOf(new Date(nowMs));
  const tonight = live.find((e) => denverNightOf(e.starts_at) === tonightKey);

  // Tonight is a show: the one thing that matters today.
  if (tonight) {
    const draw = tonight.kind === "lottery";
    todos.push({
      key: "tonight",
      title: draw ? `Tonight is ${tonight.label}: check people in and draw` : `Tonight is ${tonight.label}: run the night`,
      detail: draw
        ? "Check each person in as they arrive, then draw from who's here."
        : "Mark who turned up, enter the judges' results, then publish them.",
      href: draw ? "/admin/signups" : "/admin/tonight",
      cta: draw ? "Start check-in & draw" : "Run tonight",
      urgent: true,
    });
  }

  // The Knockouts need setting up once Open Decks voting is over: lock the
  // battles, put them on the nights, confirm (which emails every DJ). Owner
  // accounts only, since only they can lock and confirm.
  {
    const ahead = live.filter((e) => Date.parse(e.starts_at) > nowMs);
    const nextKo = ahead.find((e) => e.kind === "challenger");
    const openDecksLeft = ahead.some((e) => e.kind === "lottery") || input.votingWindowOpen;
    const ko = input.knockouts ?? { locked: false, confirmed: false };
    if (input.isSuper && nextKo && !openDecksLeft && !ko.confirmed) {
      const day = dayWords(denverNightOf(nextKo.starts_at));
      todos.push({
        key: "knockouts",
        title: ko.locked
          ? `Confirm the Knockout schedule so every DJ gets their email (${nextKo.label} is ${day})`
          : `Set up the Knockouts: lock the battles and send the DJs their emails (${nextKo.label} is ${day})`,
        detail: ko.locked
          ? "The battles are locked. Put every battle on a Knockout night, then tap Confirm: each DJ is emailed their night and opponent within the hour."
          : "Open Decks voting is over. Lock the battles, put them on the Knockout nights, then tap Confirm: each DJ is emailed their night and opponent within the hour.",
        href: "/admin/season#challenger-nights",
        cta: ko.locked ? "Confirm the schedule" : "Set up the Knockouts",
        urgent: true,
      });
    }
  }

  // A Knockout night that's over with no results published: the DJs don't
  // know who goes through, and nobody is emailed. (On the night itself, the
  // "Tonight is…" item above already says to publish.)
  for (const n of input.unpublishedKnockouts ?? []) {
    if (n.status === "cancelled" || denverNightOf(n.starts_at) >= tonightKey) continue;
    const day = dayWords(denverNightOf(n.starts_at));
    todos.push({
      key: `results-${n.id}`,
      title: `Publish the results for ${n.label} (${day})`,
      detail: `${n.label}'s results aren't in yet. Enter any missing scores (0 for a DJ who didn't show), then tap Publish so the DJs find out who goes through.`,
      href: `/admin/tonight?night=${encodeURIComponent(n.id)}`,
      cta: "Enter the results",
      urgent: true,
    });
  }

  // DJs on the Knockout waiting list have no battle: placed, or they'd slip through.
  if ((input.knockoutWaiting ?? 0) > 0) {
    const n = input.knockoutWaiting!;
    todos.push({
      key: "knockout-waiting",
      title: `${n} Knockout DJ${n === 1 ? " is" : "s are"} waiting for a new night`,
      detail: "They couldn't make their night and aren't in a battle yet. Place them in a battle so the Knockouts are complete.",
      href: "/admin/season#challenger-nights",
      cta: "Place them",
      urgent: true,
    });
  }

  // Next Wednesday must be on the calendar, or nobody can check in or be drawn.
  const wed = nextWednesday(nowMs);
  const hasWed = live.some((e) => denverNightOf(e.starts_at) === wed || e.starts_at.slice(0, 10) === wed);
  const future = live.filter((e) => Date.parse(e.starts_at) > nowMs);
  // Paused while the Calendar is under construction (see admin/events).
  if (!hasWed && !(input.calendarPaused ?? CALENDAR_PAUSED)) {
    const daysAway = Math.round((Date.parse(`${wed}T12:00:00Z`) - Date.parse(`${denverToday(new Date(nowMs))}T12:00:00Z`)) / DAY);
    todos.push({
      key: "calendar-next",
      title: `Add ${dayWords(wed)} to the Calendar`,
      detail:
        "There's no night on the calendar for next Wednesday yet, so it isn't on the website and nobody can be checked in or drawn.",
      href: "/admin/events",
      cta: "Open the Calendar",
      urgent: daysAway <= 2,
    });
  }

  // The rest of the season: Knockouts, Quarter & Semi Finals, the Final Remix.
  const laterStages = future.filter((e) => e.kind !== "lottery");
  if (laterStages.length === 0 && !(input.calendarPaused ?? CALENDAR_PAUSED)) {
    todos.push({
      key: "calendar-season",
      title: "Plan the rest of the season on the Calendar",
      detail:
        "Add the Knockout nights, the Quarter Finals, the Semi Finals and the Final Remix, so DJs and fans can see the dates coming up.",
      href: "/admin/events",
      cta: "Open the Calendar",
      urgent: false,
    });
  }

  // The hourly check sends every automatic email. Stopped means nothing goes.
  if (input.lastCheck && nowMs - Date.parse(input.lastCheck) > 2 * 3_600_000) {
    todos.push({
      key: "hourly-check",
      title: "Automatic emails may have stopped",
      detail: "The site's hourly check hasn't run for over 2 hours. Tell whoever looks after the website.",
      href: "/admin/email/automatic",
      cta: "See automatic emails",
      urgent: true,
    });
  }
  if (input.autoPaused) {
    todos.push({
      key: "auto-paused",
      title: "Automatic emails are paused",
      detail: "Drawn DJs and voters get nothing until they're turned back on.",
      href: "/admin/email/automatic",
      cta: "See automatic emails",
      urgent: true,
    });
  }
  if (input.votingStopped && input.votingWindowOpen) {
    todos.push({
      key: "voting-stopped",
      title: "Voting is switched off",
      detail: "DJs are in their voting time, but fans can't vote because voting was stopped.",
      href: "/admin/voting",
      cta: "Open Voting",
      urgent: true,
    });
  }

  if (input.isSuper && input.lateEmails > 0) {
    todos.push({
      key: "late-email",
      title: input.lateEmails === 1 ? "An email didn't go out on time" : `${input.lateEmails} emails didn't go out on time`,
      detail: "Send it now or cancel it.",
      href: "/admin/email/scheduled",
      cta: "See scheduled emails",
      urgent: true,
    });
  }
  if (input.isSuper && input.noMainAdmin) {
    todos.push({
      key: "main-admin",
      title: "Add the main admin's email in Settings",
      detail: "Then they get an email whenever something on this list needs doing.",
      href: "/admin/settings",
      cta: "Open Settings",
      urgent: false,
    });
  }
  if (input.isSuper && input.inboxWaiting > 0) {
    todos.push({
      key: "inbox",
      title:
        input.inboxWaiting === 1
          ? "Answer 1 message in the Inbox"
          : `Answer ${input.inboxWaiting} messages in the Inbox`,
      detail: "Someone wrote in through the website's contact form.",
      href: "/admin/inbox",
      cta: "Open the Inbox",
      urgent: false,
    });
  }

  // Urgent first, keeping each group's order.
  return [...todos.filter((t) => t.urgent), ...todos.filter((t) => !t.urgent)];
}

/** Reads what the list needs and builds it. Never throws. */
export async function loadAdminTodos(supabase: Supabase, nowMs: number, isSuper: boolean): Promise<Todo[]> {
  const nowIso = new Date(nowMs).toISOString();
  const soft = async <T, F>(p: PromiseLike<T>, fallback: F): Promise<T | F> => {
    try {
      return await p;
    } catch {
      return fallback;
    }
  };
  const [events, late, inbox, copy, settings, openDjs, ko, holds, koNights, koBattles] = await Promise.all([
    soft(
      supabase
        .from("events")
        .select("label, kind, starts_at, status")
        .gte("starts_at", new Date(nowMs - 10 * 3_600_000).toISOString())
        .eq("hidden", false)
        .order("starts_at")
        .limit(60),
      { data: null } as { data: EventRow[] | null },
    ),
    isSuper
      ? soft(
          supabase
            .from("scheduled_jobs")
            .select("id", { count: "exact", head: true })
            .eq("status", "scheduled")
            .lt("run_at", new Date(nowMs - 75 * 60_000).toISOString()),
          { count: 0 } as { count: number | null },
        )
      : Promise.resolve({ count: 0 }),
    isSuper
      ? soft(
          supabase.from("contact_messages").select("id", { count: "exact", head: true }).eq("status", "new"),
          { count: 0 } as { count: number | null },
        )
      : Promise.resolve({ count: 0 }),
    soft(
      supabase.from("site_copy").select("key, value").in("key", ["auto.all", "auto.last_check", "admin.main_email"]),
      { data: null } as { data: { key: string; value: string | null }[] | null },
    ),
    soft(supabase.from("settings").select("voting_open").eq("id", true).maybeSingle(), {
      data: null,
    } as { data: { voting_open: boolean | null } | null }),
    soft(
      supabase
        .from("djs")
        .select("id", { count: "exact", head: true })
        .eq("status", "active")
        .lte("voting_opens_at", nowIso)
        .gt("voting_closes_at", nowIso),
      { count: 0 } as { count: number | null },
    ),
    soft(
      supabase
        .from("challenger_seasons")
        .select("locked_at, confirmed_at")
        .order("season", { ascending: false })
        .limit(1)
        .maybeSingle(),
      { data: null } as { data: { locked_at: string | null; confirmed_at: string | null } | null },
    ),
    soft(
      supabase.from("challenger_holds").select("dj_id", { count: "exact", head: true }),
      { count: 0 } as { count: number | null },
    ),
    // Knockout nights in the last 60 days with no results published…
    soft(
      supabase
        .from("events")
        .select("id, label, starts_at, status")
        .eq("kind", "challenger")
        .eq("hidden", false)
        .is("results_published_at", null)
        .lt("starts_at", nowIso)
        .gte("starts_at", new Date(nowMs - 60 * DAY).toISOString())
        .order("starts_at"),
      { data: null } as { data: { id: string; label: string; starts_at: string; status: string | null }[] | null },
    ),
    // …that have battles on them still to publish (old seasons' nights don't).
    soft(
      supabase.from("challenger_battles").select("event_id").is("published_at", null).not("event_id", "is", null).limit(500),
      { data: null } as { data: { event_id: string | null }[] | null },
    ),
  ]);
  const withBattles = new Set((koBattles.data ?? []).map((b) => b.event_id));
  const copyMap = new Map((copy.data ?? []).map((r) => [r.key, r.value ?? ""]));
  const allSwitch = (copyMap.get("auto.all") ?? "").trim().toLowerCase();
  return buildTodos({
    nowMs,
    isSuper,
    events: (events.data ?? []) as EventRow[],
    lateEmails: late.count ?? 0,
    inboxWaiting: inbox.count ?? 0,
    autoPaused: ["off", "no", "false", "0", "paused"].includes(allSwitch),
    lastCheck: copyMap.get("auto.last_check") || null,
    votingStopped: settings.data?.voting_open === false,
    votingWindowOpen: (openDjs.count ?? 0) > 0,
    noMainAdmin: !(copyMap.get("admin.main_email") ?? "").trim(),
    knockouts: ko.data ? { locked: Boolean(ko.data.locked_at), confirmed: Boolean(ko.data.confirmed_at) } : null,
    knockoutWaiting: holds.count ?? 0,
    unpublishedKnockouts: (koNights.data ?? []).filter((n) => withBattles.has(n.id)),
  });
}
