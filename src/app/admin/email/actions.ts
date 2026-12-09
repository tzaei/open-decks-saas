"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { draftCampaign, isAiConfigured, WriterDeclined } from "@/lib/campaign-ai";
import { deliverCampaign, recipientsForAudience } from "@/lib/campaign-send";
import {
  deleteDraft,
  deleteTemplate,
  saveDraft,
  saveTemplate,
  type CampaignFields,
} from "@/lib/campaigns";
import {
  CAMPAIGN_JOB_KIND,
  checkScheduleTime,
  denverLocalToUtc,
  sendsAround,
  type CampaignJobPayload,
} from "@/lib/scheduled-campaign";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/** Resolves whichever mode the composer is in to a list of addresses. */
async function recipientsFor(form: FormData) {
  return recipientsForAudience(
    String(form.get("audience") ?? ""),
    String(form.get("recipients") ?? ""),
  );
}

export type DraftResult =
  | { ok: true; subject: string; preheader: string; body: string; ctaLabel: string; ctaUrl: string }
  | { ok: false; message: string };

export type SendResult =
  | { ok: true; sent: number; failed: number; test: boolean; message: string }
  | { ok: false; message: string };

/** Pulls the composed email out of the form, in the shape the store wants. */
function fieldsFrom(form: FormData): CampaignFields {
  return {
    audience: String(form.get("audience") ?? ""),
    subject: String(form.get("subject") ?? "").trim(),
    preheader: String(form.get("preheader") ?? "").trim(),
    body: String(form.get("body") ?? "").trim(),
    cta_label: String(form.get("cta_label") ?? "").trim(),
    cta_url: String(form.get("cta_url") ?? "").trim(),
  };
}

/**
 * Autosave. Returns the row id so the composer keeps editing one draft rather
 * than leaving a trail of them.
 *
 * Silent on failure by design — a draft that could not be stored must not put
 * an error in front of someone mid-sentence. The composer shows whether the
 * last save landed; that is the honest signal without being an interruption.
 */
export async function saveDraftAction(
  id: string | null,
  fields: CampaignFields,
): Promise<string | null> {
  if (!(await getSuperadminUser())) return null;
  // An empty draft is not worth a row.
  if (!fields.subject && !fields.body) return id;
  return saveDraft(id, fields);
}

export async function discardDraftAction(id: string): Promise<void> {
  if (!(await getSuperadminUser())) return;
  await deleteDraft(id);
  revalidatePath("/admin/email", "layout");
}

/**
 * Keeps the composed email as a template.
 *
 * A copy, not a move: the draft being worked on stays a draft, so saving the
 * weekly turn-up email as a template and then sending tonight's version are
 * two independent acts that can't interfere with each other.
 */
export async function saveTemplateAction(fields: CampaignFields): Promise<boolean> {
  if (!(await getSuperadminUser())) return false;
  if (!fields.subject && !fields.body) return false;
  const ok = await saveTemplate(fields);
  if (ok) revalidatePath("/admin/email", "layout");
  return ok;
}

export async function deleteTemplateAction(id: string): Promise<void> {
  if (!(await getSuperadminUser())) return;
  await deleteTemplate(id);
  revalidatePath("/admin/email", "layout");
}

/**
 * Ask the writer for a draft.
 *
 * Returns a result rather than throwing: a model that declines, or a missing
 * API key, is an ordinary thing to be told about in the composer — not a
 * broken page that loses everything already typed into the form.
 */
export async function draftEmail(
  _prev: DraftResult | null,
  form: FormData,
): Promise<DraftResult> {
  if (!(await getSuperadminUser())) return { ok: false, message: "Not authorized." };

  if (!isAiConfigured()) {
    console.error("email writer: ANTHROPIC_API_KEY is not set");
    return { ok: false, message: WRITER_DOWN };
  }

  const instruction = String(form.get("instruction") ?? "").trim();
  if (!instruction) return { ok: false, message: "Say what the email should tell people." };

  // Only sent back when there is something to revise, so a fresh draft isn't
  // anchored to whatever happened to be in the form.
  const prevSubject = String(form.get("subject") ?? "").trim();
  const prevBody = String(form.get("body") ?? "").trim();

  try {
    const { audience, recipients } = await recipientsFor(form);
    if (!audience) return { ok: false, message: "Pick who it goes to first." };

    const draft = await draftCampaign({
      instruction,
      audience,
      recipientCount: recipients.length,
      previous: prevSubject && prevBody ? { subject: prevSubject, body: prevBody } : undefined,
    });

    return {
      ok: true,
      subject: draft.subject,
      preheader: draft.preheader,
      body: draft.paragraphs.join("\n\n"),
      ctaLabel: draft.cta_label,
      ctaUrl: draft.cta_url,
    };
  } catch (e) {
    if (e instanceof WriterDeclined) return { ok: false, message: e.message };
    // The real error (a bad key, the API down, a timeout) is for whoever looks
    // after the site, in the logs. Staff get one plain sentence: raw API JSON
    // here once read as a broken page, and its unbroken string pushed a phone
    // screen sideways.
    console.error("email writer failed:", e);
    return { ok: false, message: WRITER_DOWN };
  }
}

const WRITER_DOWN =
  "The writer isn't working right now. Write it yourself in the boxes below — nothing you typed is lost.";

/**
 * Sends the composed email now.
 *
 * One send per recipient, sequentially with a small gap — Resend rate-limits,
 * and a burst that trips the limit halfway through leaves half an audience
 * mailed with no record of which half. Failures are counted and reported
 * rather than aborting: a single dead address should not stop the other fifty
 * people from being told the night has moved.
 *
 * The sending itself is `deliverCampaign`, the same function a scheduled send
 * calls from the outbox, so both get the same guards and the same records.
 */
export async function sendCampaign(
  _prev: SendResult | null,
  form: FormData,
): Promise<SendResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };

  const { audience, recipients: resolved, invalid } = await recipientsFor(form);
  if (!audience) return { ok: false, message: "Pick who it goes to." };

  // A typo'd address is caught before anything is sent rather than reported as
  // a failure afterwards — at that point half the list has already gone and
  // the send can't be repeated without double-mailing everyone else.
  if (invalid.length) return { ok: false, message: invalidMessage(invalid) };

  const testTo = String(form.get("test_to") ?? "").trim();

  // The button says "Send to 23 people" using a count taken when the page
  // loaded. Sign-ups arrive continuously, so by the time it is pressed the
  // group may have grown — and the confirmation the staff member agreed to
  // would then understate who actually receives it. Rather than silently mail
  // the larger set, the send is refused and the page reloads with the real
  // number, so nobody is ever mailed under a headcount nobody saw.
  const expected = Number(form.get("expected_count") ?? "");
  if (!testTo && Number.isFinite(expected) && expected !== resolved.length) {
    revalidatePath("/admin/email", "layout");
    return { ok: false, message: changedMessage(resolved.length, expected) };
  }

  const result = await deliverCampaign({
    audience,
    recipients: resolved,
    fields: fieldsFrom(form),
    draftId: String(form.get("draft_id") ?? "") || null,
    actor: admin,
    testTo: testTo || undefined,
  });

  if (!result.ok) return { ok: false, message: result.message };

  const failed = result.failed.length;
  return {
    ok: true,
    sent: result.sent,
    failed,
    test: result.test,
    message: result.test
      ? `Test sent to ${testTo}, check that inbox.`
      : `Sent to ${result.sent} ${result.sent === 1 ? "person" : "people"}.${
          failed ? ` ${failed} didn't go, usually because the address has a typo.` : ""
        } It's in Sent emails. You're done.`,
  };
}

function invalidMessage(invalid: string[]): string {
  return `That isn't a valid address: ${invalid.slice(0, 3).join(", ")}${
    invalid.length > 3 ? ` (+${invalid.length - 3} more)` : ""
  }`;
}

function changedMessage(now: number, expected: number): string {
  return `That group has changed since this page loaded, it now has ${now} ${
    now === 1 ? "person" : "people"
  }, not ${expected}. Nothing was sent. Check the number and press send again.`;
}

export type ScheduleResult =
  | { ok: true; message: string; runAt: string }
  | { ok: false; message: string };

/**
 * "Send later": arms a `campaign` job in the outbox instead of sending.
 *
 * Only the audience key is stored, never the list: the group is resolved again
 * when the job fires, exactly as pressing Send at that moment would. The words
 * are frozen on the job, so editing the draft afterwards does not change what
 * goes out; the draft is removed, because the job now holds the email, and
 * cancelling the job puts it back in Drafts.
 *
 * The same headcount check as Send applies at the moment of scheduling, so the
 * confirmation the manager agreed to named the group as it really stood.
 */
export async function scheduleCampaign(
  _prev: ScheduleResult | null,
  form: FormData,
): Promise<ScheduleResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };

  if (String(form.get("test_to") ?? "").trim()) {
    return {
      ok: false,
      message: "A test can't be scheduled. Send the test now, then clear the test address and schedule the real one.",
    };
  }

  const when = denverLocalToUtc(
    String(form.get("send_date") ?? ""),
    String(form.get("send_time") ?? ""),
  );
  if (!when.ok) return { ok: false, message: when.reason };
  const tooSoon = checkScheduleTime(when.iso);
  if (tooSoon) return { ok: false, message: tooSoon };

  const { audience, recipients, invalid } = await recipientsFor(form);
  if (!audience) return { ok: false, message: "Pick who it goes to." };
  if (invalid.length) return { ok: false, message: invalidMessage(invalid) };

  const fields = fieldsFrom(form);
  if (!fields.subject) return { ok: false, message: "It needs a subject." };
  if (!fields.body) return { ok: false, message: "It needs a body." };
  if (recipients.length === 0) {
    return {
      ok: false,
      message:
        audience.key === "custom"
          ? "Pick at least one person, or type an address."
          : "Nobody is in that group right now.",
    };
  }

  const expected = Number(form.get("expected_count") ?? "");
  if (Number.isFinite(expected) && expected !== recipients.length) {
    revalidatePath("/admin/email", "layout");
    return {
      ok: false,
      message: changedMessage(recipients.length, expected).replace(
        "Nothing was sent. Check the number and press send again.",
        "Nothing was scheduled. Check the number and schedule again.",
      ),
    };
  }

  const payload: CampaignJobPayload = {
    audience: fields.audience,
    audience_label: audience.label,
    recipients: audience.key === "custom" ? recipients.map((r) => r.email) : null,
    subject: fields.subject,
    preheader: fields.preheader,
    body: fields.body,
    cta_label: fields.cta_label,
    cta_url: fields.cta_url,
    count_at_schedule: recipients.length,
    scheduled_by: admin.email ?? "unknown",
  };

  const { data: job, error } = await createSupabaseAdminClient()
    .from("scheduled_jobs")
    .insert({
      kind: CAMPAIGN_JOB_KIND,
      run_at: when.iso,
      status: "scheduled",
      payload,
      created_by: admin.email ?? null,
    })
    .select("id")
    .single();
  if (error || !job) {
    return { ok: false, message: `Not scheduled: ${error?.message ?? "the outbox didn't answer"}.` };
  }

  const draftId = String(form.get("draft_id") ?? "");
  if (draftId) await deleteDraft(draftId);

  await recordAudit(
    "email.send",
    {
      scheduled_job: job.id,
      run_at: when.iso,
      audience: audience.key,
      subject: fields.subject,
      count_at_schedule: recipients.length,
    },
    admin,
  );
  revalidatePath("/admin/email", "layout");

  // Sends go once an hour at about five past, so say the time it really goes.
  const around = sendsAround(when.iso);
  return {
    ok: true,
    runAt: when.iso,
    message: `Scheduled. It goes out ${around.text}${
      when.ambiguous ? " (the first of the two, before the clocks go back)" : ""
    }, Denver time, to ${audience.label}: ${recipients.length} ${
      recipients.length === 1 ? "person" : "people"
    } right now, counted again when it sends. It's under Scheduled, where you can open, change or cancel it.`,
  };
}
