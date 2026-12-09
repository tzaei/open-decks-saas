"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import type { ChallengerNightNumber } from "@/lib/challenger-results-data";
import { sendChallengerResults } from "@/lib/outbox";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Sending one challenger night's results to its twenty competitors.
 *
 * Pressed by a person rather than fired by a cron, because there is no time
 * this should happen at: it happens when somebody has read the board, agreed
 * the numbers, and decided. Everything after that decision is the outbox's
 * ordinary send — same letter builder, same ledger, same pacing.
 *
 * It goes through a `scheduled_jobs` row all the same, run immediately instead
 * of at a run time. That row is what puts the send in the Sent list beside
 * every other email that has gone out; a send that leaves no trace there is
 * one nobody can confirm happened, which for twenty people's scores is the
 * wrong kind of quiet.
 */

export type SendResultsOutcome = {
  ok: boolean;
  sent: number;
  skipped: string[];
  failed: string[];
  error?: string;
};

export async function sendChallengerResultsNow(
  _prev: SendResultsOutcome | null,
  form: FormData,
): Promise<SendResultsOutcome> {
  const user = await getSuperadminUser();
  if (!user) return { ok: false, sent: 0, skipped: [], failed: [], error: "Not allowed." };

  const night = (Number(form.get("night")) === 2 ? 2 : 1) as ChallengerNightNumber;
  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();

  // The row exists before the first letter leaves, so a send that dies partway
  // is still visible as something that happened.
  const { data: job } = await supabase
    .from("scheduled_jobs")
    .insert({
      kind: "challenger_results",
      run_at: now,
      status: "running",
      payload: { night },
    })
    .select("id")
    .single();

  let detail: Record<string, unknown> = {};
  let ok = false;
  try {
    detail = await sendChallengerResults(supabase, { night });
    ok = true;
  } catch (error) {
    detail = { error: error instanceof Error ? error.message : "unknown" };
  }

  if (job?.id) {
    await supabase
      .from("scheduled_jobs")
      .update({
        status: ok ? "done" : "failed",
        result: detail,
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id as string);
  }

  const sent = Number(detail.sent ?? 0);
  const failed = (detail.failed as string[]) ?? [];
  const skipped = (detail.skipped as string[]) ?? [];

  await recordAudit("email.send", {
    what: "challenger results",
    night,
    sent,
    failed: failed.length,
    skipped: skipped.length,
  });

  revalidatePath("/admin/challenger");
  revalidatePath("/admin/email");

  if (!ok) {
    return {
      ok: false,
      sent,
      skipped,
      failed,
      error: String(detail.error ?? "The send failed."),
    };
  }
  return { ok: failed.length === 0, sent, skipped, failed };
}
