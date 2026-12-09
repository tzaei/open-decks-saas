import "server-only";

import { redirect } from "next/navigation";

import { getAdminUser, roleOf } from "@/lib/admin";
import { seasonStart } from "@/lib/audiences";
import { isSupabaseConfigured } from "@/lib/data";
import type { JobKind } from "@/lib/outbox";
import { SEASON_ONE_JOB_KINDS } from "@/lib/outbox-season";
import { CAMPAIGN_JOB_KIND, denverFriendly } from "@/lib/scheduled-campaign";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { loadVoterReminderAdmin } from "@/lib/voter-reminders";
import {
  AUTO_NAMES,
  groupUpNext,
  nextAutomaticEmails,
  readAutoSettings,
  type AutoKind,
  type AutoSettings,
  type UpNextGroup,
} from "@/lib/voting-mail";

/**
 * What the Email screens read, in one place, so the hub, the scheduled list,
 * the sent list and the automatic page all say the same thing about the same
 * job.
 */

/** Signed in, or back to the control room. `owner` is the superadmin account. */
export async function emailUser() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser();
  if (!user) redirect("/admin");
  return { user, owner: roleOf(user) === "superadmin" };
}

/** "Wed, Nov 4, 9:12 PM" in Denver. */
export function shortWhen(iso: string | number | null): string {
  if (iso === null || iso === "") return "";
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return "";
  return at
    .toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(/ /g, " ");
}

// ------------------------------------------------------------------ outbox

/**
 * What each outbox job is, in a sentence, and whether it has a page to open.
 *
 * A `Record<JobKind, …>` on purpose: adding a kind to the outbox without
 * adding it here is a type error, which is the only reliable way to stop a row
 * printing `challenger_letters` at somebody. `where: null` means the row
 * offers no link at all rather than a broken one.
 */
type JobPayload = {
  week_label?: string;
  week_of?: string;
  week?: number;
  night?: number;
  /* A "send later" email. */
  subject?: string;
  audience_label?: string;
  count_at_schedule?: number;
};

/** " in the week of Aug 17", " in week 2", or nothing when the job never said. */
function weekWords(p: JobPayload): string {
  if (p.week_of) return ` in the week of ${p.week_of}`;
  if (typeof p.week === "number") return ` in week ${p.week}`;
  if (p.week_label) return ` in ${p.week_label}`;
  return "";
}

const JOB_META: Record<JobKind, { label: (p: JobPayload) => string; where: (id: string) => string | null }> = {
  week_results: {
    label: (p) => `${p.week_label ?? "Week"} results, to every competitor, with a winner letter to #1`,
    where: (id) => `/admin/email/scheduled/${id}`,
  },
  week_voting_open: {
    label: (p) => `Voting is open, to every competitor${weekWords(p)}`,
    where: (id) => `/admin/email/scheduled/${id}`,
  },
  week_final_hours: {
    label: (p) => `Last call with their placing, to every competitor${weekWords(p)}`,
    where: (id) => `/admin/email/scheduled/${id}`,
  },
  last_night: {
    label: () => "The last draw night, to everyone still in the hat",
    where: (id) => `/admin/email/scheduled/${id}`,
  },
  challenger_letters: {
    label: () => "Challenger rounds, to all 66 competitors, three different letters",
    where: () => "/admin/challenger",
  },
  challenger_results: {
    label: (p) => `${p.night === 2 ? "Challenger Week 2" : "Challenger Week 1"} scores, to all twenty who played`,
    where: () => "/admin/challenger?view=results",
  },
  knockout_fixture: {
    label: (p) =>
      p.night
        ? `Knockout fixtures, to everybody playing night ${p.night}`
        : "Knockout fixtures, every competitor their own opponent and date",
    where: () => "/#knockouts",
  },
  knockout_reminder: {
    label: (p) => `Be there by 7:30, to everybody playing knockout night ${p.night === 2 ? 2 : 1}`,
    where: () => "/#knockouts",
  },
  round_three_reminder: {
    label: () => "Round Three reminder, same opponent and times, to everybody playing",
    where: () => "/#knockouts",
  },
  round_three_fixture: {
    label: () => "Round Three fixtures, each competitor their own opponent, arrive by 7:30",
    where: () => "/#knockouts",
  },
  knockout_results: {
    label: (p) => `Knockout results, to everybody who played night ${p.night === 2 ? 2 : 1}`,
    where: (id) => `/admin/email/scheduled/${id}`,
  },
  quarter_final_results: {
    label: () => "October 21 results: Final Remix letters to the top six, a thank-you to the rest",
    where: () => "/#knockouts",
  },
  final_remix_reminder: {
    label: () => "Final Remix morning reminder, to the six",
    where: () => "/#knockouts",
  },
  final_remix_thanks: {
    label: () => "Final Remix thank-you, the winner's letter and one for the other five",
    where: () => "/#knockouts",
  },
  photo_delivery: {
    label: () => "Their own photographs, to every challenger competitor",
    where: () => null,
  },
  campaign: {
    label: (p) => `“${p.subject ?? "No subject"}”, to ${p.audience_label ?? "a group"}`,
    where: (id) => `/admin/email/scheduled/${id}`,
  },
  challenger_reminder: {
    label: (p) => `Bring your people, to the twenty playing ${p.night === 2 ? "Challenger Week 2" : "Challenger Week 1"}`,
    where: (id) => `/admin/email/scheduled/${id}`,
  },
};

export function jobLabel(kind: string, payload: unknown): string {
  return JOB_META[kind as JobKind]?.label((payload ?? {}) as JobPayload) ?? kind;
}

export function jobHref(kind: string, id: string): string | null {
  return JOB_META[kind as JobKind]?.where(id) ?? null;
}

export const isSeasonOneJob = (kind: string) => (SEASON_ONE_JOB_KINDS as readonly string[]).includes(kind);

export type Job = {
  id: string;
  kind: string;
  run_at: string;
  status: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
};

/**
 * What the outbox is holding (scheduled, sending, or failed) and what it
 * finished. Two reads, not one: an "oldest fifty of everything" read filled
 * up with Season 1's finished jobs and hid a send scheduled today. Soft-fails
 * to empty, so a missing table never takes a screen down.
 */
export async function loadJobs(which: { live?: boolean; done?: boolean } = { live: true, done: true }) {
  const supabase = createSupabaseAdminClient();
  const columns = "id, kind, run_at, status, payload, result";
  try {
    const [live, done] = await Promise.all([
      which.live
        ? supabase
            .from("scheduled_jobs")
            .select(columns)
            .in("status", ["scheduled", "running", "failed"])
            .order("run_at", { ascending: true })
            .limit(50)
        : Promise.resolve({ data: [] }),
      which.done
        ? supabase.from("scheduled_jobs").select(columns).eq("status", "done").order("run_at", { ascending: false }).limit(50)
        : Promise.resolve({ data: [] }),
    ]);
    return {
      live: (live.data ?? []) as Job[],
      // A finished "send later" email is already in Sent as the campaign row
      // its send recorded, so its job is not listed twice.
      done: ((done.data ?? []) as Job[]).filter((j) => j.kind !== CAMPAIGN_JOB_KIND),
    };
  } catch {
    return { live: [] as Job[], done: [] as Job[] };
  }
}

/** A job that needs someone: it failed, or its time passed and it hasn't gone. */
export const isStuck = (job: Job, now: number) =>
  job.status === "failed" || (job.status === "scheduled" && Date.parse(job.run_at) <= now);

// ------------------------------------------------------------------ automatic

/** "Daily reminder, day 2", "Last 2 hours", "Voting is open". */
export function autoEmailName(kind: string, seq: number, finalHours: number): string {
  if (kind === "daily") return `Daily reminder, day ${seq + 1}`;
  if (kind === "final_hours") return `Last ${finalHours} hour${finalHours === 1 ? "" : "s"}`;
  return AUTO_NAMES[kind as AutoKind] ?? kind;
}

/** "11 DJs", or the DJ's name when it is one. Counts the ones who will get it. */
export function groupWho(g: UpNextGroup): string {
  const going = g.djs.filter((d) => d.state === "scheduled" || d.state === "due");
  const list = going.length ? going : g.djs;
  if (list.length === 1) return list[0]!.stageName;
  // "Still in the hat" goes to entries waiting to be drawn, not DJs.
  if (!list.every((d) => d.signup)) return `${list.length} DJs`;
  const fresh = list.filter((d) => d.fresh).length;
  return fresh ? `${list.length} people in the hat (${fresh} new since last time)` : `${list.length} people still in the hat`;
}

/**
 * The switches and what is coming up, by the same rules the hourly check
 * uses. `ok: false` when the automatic-email log can't be read, which means
 * the voting-week emails can't send either.
 */
export async function loadAutomatic(now: number): Promise<{
  settings: AutoSettings;
  groups: UpNextGroup[];
  next: UpNextGroup | undefined;
  ok: boolean;
}> {
  const supabase = createSupabaseAdminClient();
  const settings = await readAutoSettings(supabase);
  try {
    const groups = groupUpNext(await nextAutomaticEmails(supabase, now));
    const next = groups.find((g) => g.state === "scheduled" || g.state === "due");
    return { settings, groups, next, ok: true };
  } catch {
    return { settings, groups: [], next: undefined, ok: false };
  }
}

/**
 * What the site has already sent by itself to the two groups that get
 * automatic emails, and what it sends next, in a sentence each. Shown in
 * Write an email when one of those groups is picked, so nobody writes by hand
 * what is about to go anyway. Soft: any read that fails just leaves its part
 * of the sentence out.
 */
export async function loadAutoNotes(now: number): Promise<{ djs: string; voters: string }> {
  const supabase = createSupabaseAdminClient();
  const [auto, since, voters] = await Promise.all([
    loadAutomatic(now),
    seasonStart().catch(() => null),
    loadVoterReminderAdmin(supabase, now).catch(() => null),
  ]);

  let djsGot = "";
  try {
    let q = supabase.from("auto_emails").select("id", { count: "exact", head: true }).eq("status", "sent");
    if (since) q = q.gte("created_at", since);
    const { count } = await q;
    if (count) djsGot = `This season the site has already sent drawn DJs ${count} of these.`;
  } catch {
    // Left out.
  }
  const paused = auto.settings.paused ? "Automatic emails are paused right now." : "";
  const n = auto.next;
  const djsNext =
    n && !auto.settings.paused
      ? `Next: “${autoEmailName(n.kind, n.seq, auto.settings.finalHoursBefore)}” goes to ${groupWho(n)} ${
          n.state === "due" ? "within the hour" : denverFriendly(n.at, now)
        }.`
      : "";

  const sent30 = voters?.days.reduce((sum, d) => sum + d.sent, 0) ?? 0;
  const votersGot = sent30 ? `The site has sent ${sent30.toLocaleString()} of these in the last 30 days.` : "";
  const up = voters?.upcoming[0];
  const votersOn = !auto.settings.paused && auto.settings.voterReminder;
  const votersNext =
    up && votersOn ? `The next one goes ${up.due ? "within the hour" : denverFriendly(up.at, now)}.` : "";
  const votersOff = !auto.settings.paused && !auto.settings.voterReminder ? "The voter reminder is switched off right now." : "";

  const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
  return { djs: join(djsGot, djsNext, paused), voters: join(votersGot, votersNext, paused, votersOff) };
}
