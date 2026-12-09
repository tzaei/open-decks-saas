import { NextResponse } from "next/server";
import { headers } from "next/headers";

import { isSupabaseConfigured } from "@/lib/data";
import { createPlatformClient, createSupabaseAdminClient } from "@/lib/supabase/server";
import { asVenue, findVenue, requestVenueHost } from "@/lib/venue";
import { runDueJobs } from "@/lib/outbox";
import { AUTO_LAST_CHECK_KEY, runVotingMail } from "@/lib/voting-mail";
import { REMINDER_BUDGET_MS, runVoterReminders } from "@/lib/voter-reminders";
import { runChallengerMail } from "@/lib/s2-challenger-mail";
import { runDrawDayMail } from "@/lib/s2-draw-day-mail";
import { runDrawnMail } from "@/lib/s2-drawn-mail";
import { runAdminTodoReminder } from "@/lib/admin-reminder";

export const dynamic = "force-dynamic";
/*
 * Long enough for a send that carries files.
 *
 * A minute was fine while every job was text: fifteen letters at half a second
 * apart. The photograph delivery attaches a half-megabyte JPEG per competitor
 * and paces itself accordingly, so a full run is several minutes of real work.
 * The admin send route already reserves this much for the same reason.
 */
export const maxDuration = 300;

/**
 * The outbox drain, the voting-week emails to drawn DJs, the Challenger
 * night and Open Decks morning emails, and the daily reminder to voters who
 * asked for one.
 *
 * Vercel's cron hits this at five past every hour (24 daily entries in
 * vercel.json, because Hobby-plan cron runs each entry once a day, somewhere
 * in its hour), and a GitHub Actions schedule hits it a few more times.
 *
 * Bearer-secured with CRON_SECRET, which Vercel attaches to its cron requests
 * automatically once the env var exists. Idempotent by construction: jobs are
 * claimed by a status flip, so a second tick in the same minute finds nothing
 * to do.
 */
export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "not configured" }, { status: 503 });
  }

  const secret = process.env.CRON_SECRET;
  const auth = (await headers()).get("authorization") ?? "";
  const viaVercel = Boolean(secret) && auth === `Bearer ${secret}`;
  // The database's own hourly job (pg_cron, migration 0040) leaves a one-use
  // pass in cron_passes and calls with it. Using it up proves the call came
  // from the database, without any password leaving it.
  const pass = /^Pass ([0-9a-f-]{36,80})$/.exec(auth)?.[1];
  const viaDatabase = !viaVercel && pass ? await redeemPass(pass) : false;
  if (!viaVercel && !viaDatabase) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  // One run goes through every venue that's live or trying it out, one at a
  // time, each acting only as itself (asVenue). Called on one venue's own
  // address, it does just that venue.
  const here = await findVenue(await requestVenueHost()).catch(() => null);
  let venues: { id: string; slug: string }[];
  if (here) {
    venues = [{ id: here.id, slug: here.slug }];
  } else {
    const { data, error } = await createPlatformClient().from("venues").select("id, slug").in("status", ["trial", "active"]).order("created_at");
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    venues = data ?? [];
  }
  const runStarted = Date.now();
  const results: Record<string, unknown> = {};
  let ok = true;
  for (const v of venues) {
    // Leave the last minute for the venues still to come.
    if (Date.now() - runStarted > (maxDuration - 60) * 1000) {
      results[v.slug] = { skipped: "out of time this run; next run picks it up" };
      continue;
    }
    try {
      const r = await asVenue(v.id, () => runForVenue());
      ok &&= r.ok;
      results[v.slug] = r;
    } catch (error) {
      ok = false;
      results[v.slug] = { error: error instanceof Error ? error.message : "unknown" };
    }
  }
  return NextResponse.json({ ok, venues: results });
}

/** Everything the hourly check does, for the venue set by asVenue(). */
async function runForVenue() {
  const supabase = createSupabaseAdminClient();
  const started = Date.now();

  // Three independent jobs, one after the other so their sends don't share the
  // provider's rate limit. Either can fail without stopping the other.
  // The voting emails go first: they are the time-sensitive ones.
  // A venue whose payment is overdue has fan voting paused (see billing-lock),
  // so nothing goes out asking anyone to vote until it's paid.
  const { readBillingLock } = await import("@/lib/billing-lock");
  const votingPaused = (await readBillingLock()).locked;

  let votingMail: unknown;
  try {
    votingMail = votingPaused ? { paused: "payment overdue" } : await runVotingMail(supabase, Date.now());
  } catch (error) {
    console.error("voting emails failed:", error);
    votingMail = { error: error instanceof Error ? error.message : "unknown" };
  }

  // The Challenger night emails (battle, moved, reminder) and the Open Decks
  // morning emails (still in the hat, no need to come). Each fails soft while
  // its database update (migration 0043) isn't applied.
  let challengerMail: unknown;
  try {
    challengerMail = await runChallengerMail(supabase, Date.now());
  } catch (error) {
    challengerMail = { error: error instanceof Error ? error.message : "unknown" };
  }
  let drawDayMail: unknown;
  try {
    drawDayMail = await runDrawDayMail(supabase, Date.now());
  } catch (error) {
    console.error("open decks morning emails failed:", error);
    drawDayMail = { error: error instanceof Error ? error.message : "unknown" };
  }

  // "You've been drawn": 8 AM the morning after the night, to whoever is still drawn.
  let drawnMail: unknown;
  try {
    drawnMail = await runDrawnMail(supabase, Date.now());
  } catch (error) {
    console.error("drawn emails failed:", error);
    drawnMail = { error: error instanceof Error ? error.message : "unknown" };
  }

  // The main admin's to-do reminder: new jobs at once, open ones each morning.
  let todoReminder: unknown;
  try {
    todoReminder = await runAdminTodoReminder(supabase, Date.now());
  } catch (error) {
    console.error("to-do reminder failed:", error);
    todoReminder = { error: error instanceof Error ? error.message : "unknown" };
  }

  // The daily reminder to voters who ticked the box. Its sends stop by four
  // minutes into the run, so the outbox below still gets its turn inside
  // maxDuration; anyone left over goes at the next hourly check.
  let voterReminders: unknown;
  try {
    voterReminders = votingPaused
      ? { paused: "payment overdue" }
      : await runVoterReminders(supabase, Date.now(), {
          budgetMs: Math.max(0, Math.min(REMINDER_BUDGET_MS, 240_000 - (Date.now() - started))),
        });
  } catch (error) {
    console.error("voter reminders failed:", error);
    voterReminders = { error: error instanceof Error ? error.message : "unknown" };
  }

  let outcomes: Awaited<ReturnType<typeof runDueJobs>> = [];
  let outboxError: string | undefined;
  try {
    outcomes = await runDueJobs(supabase);
  } catch (error) {
    console.error("outbox failed:", error);
    outboxError = error instanceof Error ? error.message : "unknown";
  }

  // A heartbeat admins can see ("Last checked 6:05 AM" on the Email page), and
  // one log line per run, so a quiet run still leaves a trace.
  const checkedAt = new Date().toISOString();
  await supabase
    .from("site_copy")
    .upsert({ key: AUTO_LAST_CHECK_KEY, value: checkedAt }, { onConflict: "venue_id,key" })
    .then(undefined, () => undefined);
  console.info(`[cron] checked ${checkedAt}: voting emails ${JSON.stringify(votingMail)}; challenger nights ${JSON.stringify(challengerMail)}; open decks mornings ${JSON.stringify(drawDayMail)}; drawn ${JSON.stringify(drawnMail)}; to-do reminder ${JSON.stringify(todoReminder)}; voter reminders ${JSON.stringify(voterReminders)}; outbox ran ${outcomes.length}`);

  return {
    ok: !outboxError,
    ran: outcomes.length,
    outcomes,
    ...(outboxError ? { error: outboxError } : {}),
    voting_mail: votingMail,
    challenger_mail: challengerMail,
    draw_day_mail: drawDayMail,
    drawn_mail: drawnMail,
    todo_reminder: todoReminder,
    voter_reminders: voterReminders,
  };
}

/** True once for a pass the database issued in the last 10 minutes. */
async function redeemPass(pass: string): Promise<boolean> {
  try {
    // A platform table (no venue): the service key.
    const { data } = await createPlatformClient()
      .from("cron_passes")
      .delete()
      .eq("pass", pass)
      .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
      .select("pass");
    return (data?.length ?? 0) > 0;
  } catch {
    return false;
  }
}
