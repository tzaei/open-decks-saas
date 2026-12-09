"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSuperadminUser } from "@/lib/admin";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { runDueJobs, type WeekResultsPayload } from "@/lib/outbox";
import { recordAudit } from "@/lib/audit";
import { deleteDraft, saveDraft } from "@/lib/campaigns";
import { CAMPAIGN_JOB_KIND, parseCampaignPayload } from "@/lib/scheduled-campaign";

/**
 * Working the outbox from the email page.
 *
 * Cancel flips a scheduled job to canceled — the drain skips anything not in
 * `scheduled`, so a canceled job cannot fire even if a tick is mid-flight.
 * Run-now exists for the morning after a miss, and for testing: it drains
 * whatever is due this second, exactly as the cron would.
 */
export async function cancelScheduledJob(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const id = String(form.get("id") ?? "");
  if (!id) return;

  const supabase = createSupabaseAdminClient();
  const { data: canceled } = await supabase
    .from("scheduled_jobs")
    .update({ status: "canceled", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "scheduled")
    .select("kind, payload");

  // A "send later" email took its draft with it when it was scheduled.
  // Cancelling hands the words back as a draft, so cancel is never "delete".
  const row = canceled?.[0];
  if (row?.kind === CAMPAIGN_JOB_KIND) {
    const p = parseCampaignPayload(row.payload);
    if (p) {
      await saveDraft(null, {
        audience: p.audience,
        subject: p.subject,
        preheader: p.preheader,
        body: p.body,
        cta_label: p.cta_label,
        cta_url: p.cta_url,
      });
    }
  }

  await recordAudit("email.send", { canceled_job: id }, admin);
  revalidatePath("/admin/email", "layout");
}

/**
 * "Edit" on a scheduled email: take it off the schedule and open it in the
 * composer, with the time it was set for already filled in.
 *
 * The words live frozen on the job, so editing in place would mean a second
 * editor. Instead it goes back to being a draft (exactly what Cancel does)
 * and the composer reopens it; scheduling it again makes a new job. Refused
 * once the job has started, because by then it is going.
 */
export async function editScheduledCampaign(
  _prev: { ok: boolean; message: string } | null,
  form: FormData,
): Promise<{ ok: boolean; message: string } | null> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only the owner account can change a scheduled email." };

  const id = String(form.get("id") ?? "");
  if (!id) return { ok: false, message: "Which email?" };

  const supabase = createSupabaseAdminClient();
  const tooLate = { ok: false, message: "Too late to edit: it has already started sending, or was cancelled." };
  const { data: job } = await supabase
    .from("scheduled_jobs")
    .select("payload, run_at, status, kind")
    .eq("id", id)
    .maybeSingle();
  const p = job?.kind === CAMPAIGN_JOB_KIND && job.status === "scheduled" ? parseCampaignPayload(job.payload) : null;
  if (!job || !p) {
    revalidatePath("/admin/email", "layout");
    return tooLate;
  }

  // The draft first, so the words can never be lost between the two writes.
  const draftId = await saveDraft(null, {
    audience: p.audience,
    subject: p.subject,
    preheader: p.preheader,
    body: p.body,
    cta_label: p.cta_label,
    cta_url: p.cta_url,
  });
  if (!draftId) {
    return { ok: false, message: "Couldn't open it for editing (the draft didn't save). It's still scheduled." };
  }

  const { data: canceled } = await supabase
    .from("scheduled_jobs")
    .update({ status: "canceled", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "scheduled")
    .select("id");
  if (!canceled?.length) {
    // It started in between: it is going, so the copy is not needed.
    await deleteDraft(draftId);
    revalidatePath("/admin/email", "layout");
    return tooLate;
  }
  await recordAudit("email.send", { canceled_job: id, reopened_to_edit: true }, admin);
  revalidatePath("/admin/email", "layout");

  const q = new URLSearchParams({ draft: draftId, at: String(job.run_at) });
  if (p.audience === "custom" && p.recipients?.length) q.set("to", p.recipients.join(", "));
  redirect(`/admin/email/write?${q.toString()}`);
}

export async function runOutboxNow(): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const outcomes = await runDueJobs(createSupabaseAdminClient());
  await recordAudit(
    "email.send",
    { outbox_manual_run: outcomes.map((o) => ({ kind: o.kind, ok: o.ok })) },
    admin,
  );
  revalidatePath("/admin/email", "layout");
}

/**
 * Rewriting one of a scheduled job's letters.
 *
 * The wording lives on the job rather than in the code, so the person who
 * knows what was actually announced in the room can fix a sentence at eleven
 * at night. Only the prose is editable — every number in the letter is filled
 * per competitor when the job runs, from the standings as they stand then.
 *
 * Saving an empty body deletes the override and puts the shipped wording
 * back, which is the undo: there is no way to edit yourself into a letter
 * with no way home.
 */
export async function saveScheduledLetter(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const id = String(form.get("id") ?? "");
  const which = String(form.get("which") ?? "");
  if (!id || (which !== "winner" && which !== "standard")) return;

  const supabase = createSupabaseAdminClient();
  const { data: job } = await supabase
    .from("scheduled_jobs")
    .select("payload, status")
    .eq("id", id)
    .maybeSingle();

  // A job that has already fired, or is firing, is not a draft any more.
  if (!job || job.status !== "scheduled") return;

  const payload = (job.payload ?? {}) as WeekResultsPayload;
  const templates = { ...(payload.templates ?? {}) };

  const body = String(form.get("body") ?? "").trim();
  if (body) {
    templates[which] = {
      subject: String(form.get("subject") ?? "").trim(),
      preheader: String(form.get("preheader") ?? "").trim(),
      body,
    };
  } else {
    delete templates[which];
  }

  await supabase
    .from("scheduled_jobs")
    .update({
      payload: { ...payload, templates },
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "scheduled");

  await recordAudit("email.send", { edited_letter: { job: id, which } }, admin);
  revalidatePath(`/admin/email/scheduled/${id}`);
  revalidatePath("/admin/email", "layout");
}
