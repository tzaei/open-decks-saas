"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { plainSendError } from "@/lib/campaign-send";
import { SAMPLE_UNSUBSCRIBE, sampleAutoEmail, type AutoRowKey } from "@/lib/auto-email-samples";
import { getCopy } from "@/lib/copy";
import { sendAutomaticMarketingS2, sendAutomaticS2 } from "@/lib/email";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  AUTO_ALL_KEY,
  AUTO_FINAL_HOURS_KEY,
  AUTO_NAMES,
  autoKey,
  FINAL_HOURS_MAX,
  FINAL_HOURS_MIN,
  futureStageFor,
  isAutoKind,
  readAutoSettings,
  VOTER_REMINDER_KEY,
  type AutoKind,
  type DrawDayKind,
  type VotingKind,
} from "@/lib/voting-mail";
import { futureBattleStage } from "@/lib/s2-challenger-mail";
import { futureDrawDayStage } from "@/lib/s2-draw-day-mail";
import { REMINDER_NAME } from "@/lib/voter-reminders";

/**
 * The controls on Admin → Email → Automatic emails.
 *
 * Superadmin only, every one of them, and every change is in the activity
 * log. Switches and the timing are stored in site_copy (auto.*), which is
 * what the hourly check and the draw both read.
 */

export type AutoResult = { ok: boolean; message: string } | null;

function refresh() {
  revalidatePath("/admin/email", "layout");
  revalidatePath("/admin");
}

async function store(key: string, value: string, by: string | null | undefined) {
  return createSupabaseAdminClient()
    .from("site_copy")
    .upsert({ key, value, updated_at: new Date().toISOString(), updated_by: by ?? null }, { onConflict: "venue_id,key" });
}

/**
 * One email on or off, the voter reminder ("voter_reminder"), or (key "all")
 * every automatic email to DJs and voters.
 */
export async function setAutoSwitch(_prev: AutoResult, form: FormData): Promise<AutoResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only the owner account can change this." };
  const which = String(form.get("which") ?? "");
  const on = String(form.get("on") ?? "") === "yes";
  const key =
    which === "all"
      ? AUTO_ALL_KEY
      : which === "voter_reminder"
        ? VOTER_REMINDER_KEY
        : isAutoKind(which)
          ? autoKey(which)
          : null;
  if (!key) return { ok: false, message: "Not one of the automatic emails." };

  const { error } = await store(key, on ? "on" : "off", admin.email);
  if (error) return { ok: false, message: `Couldn't save that: ${error.message}` };
  await recordAudit("copy.update", { automatic_email: which, on }, admin);
  refresh();
  const name =
    which === "all"
      ? "Automatic emails"
      : which === "voter_reminder"
        ? `"${REMINDER_NAME}"`
        : `"${AUTO_NAMES[which as keyof typeof AUTO_NAMES]}"`;
  return {
    ok: true,
    message:
      which === "all"
        ? on
          ? "Running again. Anything due goes at the next hourly check."
          : "Paused. Nothing automatic goes to DJs or voters until you turn it back on."
        : `${name} is ${on ? "on" : "off"}.`,
  };
}

/** How many hours before the close the last call goes. */
export async function setFinalHoursBefore(_prev: AutoResult, form: FormData): Promise<AutoResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only the owner account can change this." };
  const raw = String(form.get("hours") ?? "").trim();
  const hours = Number(raw);
  if (!/^\d+$/.test(raw) || hours < FINAL_HOURS_MIN || hours > FINAL_HOURS_MAX) {
    return { ok: false, message: `Pick a whole number of hours from ${FINAL_HOURS_MIN} to ${FINAL_HOURS_MAX}.` };
  }
  const { error } = await store(AUTO_FINAL_HOURS_KEY, String(hours), admin.email);
  if (error) return { ok: false, message: `Couldn't save that: ${error.message}` };
  await recordAudit("copy.update", { automatic_email: "final_hours", hours_before_close: hours }, admin);
  refresh();
  return { ok: true, message: `Saved. The last call goes ${hours} hour${hours === 1 ? "" : "s"} before voting closes.` };
}

const TEST_KEYS: AutoRowKey[] = [
  "receipt",
  "code",
  "drawn",
  "voting_open",
  "daily",
  "final_hours",
  "closed",
  "voter_reminder",
  "hat_tonight",
  "no_need_tonight",
  "challenger_battle",
  "challenger_moved",
  "challenger_reminder",
  "challenger_result",
];

/**
 * One email, filled with a made-up DJ (or night), to the signed-in admin
 * only. Never to a DJ or a voter. The voter reminder goes with the same
 * one-click unsubscribe headers the real one carries, pointing at a sample
 * link that unsubscribes nobody.
 */
export async function sendAutoTest(_prev: AutoResult, form: FormData): Promise<AutoResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only the owner account can send tests." };
  const to = admin.email?.trim();
  if (!to) return { ok: false, message: "Your account has no email address to send to." };
  const key = String(form.get("key") ?? "") as AutoRowKey;
  if (!TEST_KEYS.includes(key)) return { ok: false, message: "Not one of the automatic emails." };

  const settings = await readAutoSettings(createSupabaseAdminClient());
  const message = sampleAutoEmail(key, await getCopy(), { finalHoursBefore: settings.finalHoursBefore });
  const test = { ...message, subject: `[Test] ${message.subject}` };
  const result =
    key === "voter_reminder"
      ? await sendAutomaticMarketingS2(to, test, SAMPLE_UNSUBSCRIBE)
      : await sendAutomaticS2(to, test);
  await recordAudit("email.send", { automatic_test: key, to, sent: result.sent, error: result.error ?? null }, admin);
  return result.sent
    ? { ok: true, message: `Sent to ${to}.` }
    : { ok: false, message: `The test didn't go. ${plainSendError(result.error, "Your email address")}` };
}

function readStage(form: FormData): { djId: string; kind: Exclude<AutoKind, "drawn">; seq: number } | null {
  const djId = String(form.get("dj") ?? "");
  const kind = String(form.get("kind") ?? "");
  const seq = Number(form.get("seq") ?? "");
  if (!djId || !Number.isInteger(seq) || seq < 0) return null;
  if (!isAutoKind(kind) || kind === "drawn") return null;
  return { djId, kind, seq };
}

const isDrawDay = (k: string): k is DrawDayKind => k === "hat_tonight" || k === "no_need_tonight";
const isBattle = (k: string) =>
  k === "challenger_battle" || k === "challenger_moved" || k === "challenger_reminder" || k === "challenger_result";

/**
 * The email still to come for this person, by the same rules the hourly
 * check uses, or null when it has gone, is going now, or isn't real.
 * `signup`: it goes to an entry still in the hat (logged by signup_id).
 */
async function stillToCome(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  s: NonNullable<ReturnType<typeof readStage>>,
  nowMs: number,
): Promise<{ stageName: string; signup: boolean } | null> {
  try {
    if (isDrawDay(s.kind)) return await futureDrawDayStage(supabase, s.djId, s.kind, s.seq, nowMs);
    if (isBattle(s.kind)) {
      const f = await futureBattleStage(supabase, s.djId, s.kind, s.seq, nowMs);
      return f ? { stageName: f.stageName, signup: false } : null;
    }
    const f = await futureStageFor(supabase, s.djId, s.kind as VotingKind, s.seq, nowMs);
    return f ? { stageName: f.stageName, signup: false } : null;
  } catch {
    return null;
  }
}

/** Don't send this one to this person. Only for an email still to come. */
export async function skipAutoEmail(_prev: AutoResult, form: FormData): Promise<AutoResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only the owner account can skip an email." };
  const s = readStage(form);
  if (!s) return { ok: false, message: "That email isn't one we can skip." };
  const supabase = createSupabaseAdminClient();
  const future = await stillToCome(supabase, s, Date.now());
  if (!future) return { ok: false, message: "Too late, that one has already gone or is going now." };

  const who = future.signup ? { signup_id: s.djId } : { dj_id: s.djId };
  const { data, error } = await supabase
    .from("auto_emails")
    .upsert(
      { ...who, kind: s.kind, seq: s.seq, status: "skipped", detail: `Skipped by ${admin.email ?? "an admin"}` },
      { onConflict: future.signup ? "signup_id,kind,seq" : "dj_id,kind,seq", ignoreDuplicates: true },
    )
    .select("id");
  if (error) return { ok: false, message: `Couldn't skip it: ${error.message}` };
  if (!data?.length) return { ok: false, message: "That one is already settled." };
  await recordAudit(
    "email.send",
    { automatic_skip: s.kind, seq: s.seq, [future.signup ? "signup_id" : "dj_id"]: s.djId, stage_name: future.stageName },
    admin,
  );
  refresh();
  return { ok: true, message: `Skipped for ${future.stageName}.` };
}

/** Put a skipped email back, while its time hasn't come. */
export async function undoSkipAutoEmail(_prev: AutoResult, form: FormData): Promise<AutoResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only the owner account can change this." };
  const s = readStage(form);
  if (!s) return { ok: false, message: "That email isn't one we can put back." };
  const supabase = createSupabaseAdminClient();
  const future = await stillToCome(supabase, s, Date.now());
  if (!future) return { ok: false, message: "Too late, its time has passed." };

  const { data, error } = await supabase
    .from("auto_emails")
    .delete()
    .eq(future.signup ? "signup_id" : "dj_id", s.djId)
    .eq("kind", s.kind)
    .eq("seq", s.seq)
    .eq("status", "skipped")
    .select("id");
  if (error) return { ok: false, message: `Couldn't put it back: ${error.message}` };
  if (!data?.length) return { ok: false, message: "It wasn't skipped." };
  await recordAudit(
    "email.send",
    { automatic_unskip: s.kind, seq: s.seq, [future.signup ? "signup_id" : "dj_id"]: s.djId, stage_name: future.stageName },
    admin,
  );
  refresh();
  return { ok: true, message: `Back on for ${future.stageName}.` };
}
