"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { sendCampaignEmail } from "@/lib/email";
import { recordSend } from "@/lib/campaigns";
import { recordAudit } from "@/lib/audit";
import { plainSendError } from "@/lib/campaign-send";
import { FORWARD_MAX, INBOX_FORWARD_KEY, parseForwardList } from "@/lib/inbox-forward";

/**
 * Working the inbox.
 *
 * Superadmin-gated like the composer, because the two are one workflow: a
 * message comes in here, the reply goes out there. Status is bookkeeping —
 * `replied` means someone answered (set by sending a reply), `closed` means it
 * needed no answer ("No reply needed"), `new` puts it back in Waiting.
 */
export async function setMessageStatus(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const id = String(form.get("id") ?? "");
  const status = String(form.get("status") ?? "");
  if (!id || !["new", "replied", "closed"].includes(status)) return;

  const supabase = createSupabaseAdminClient();
  await supabase
    .from("contact_messages")
    .update({
      status,
      ...(status === "replied"
        ? { replied_at: new Date().toISOString(), replied_by: admin.email ?? "unknown" }
        : {}),
    })
    .eq("id", id);

  // The unread badge is rendered by the admin layout, not by this page, so
  // revalidating the page alone leaves the count frozen at whatever it was
  // when the layout was last built. Replying then showed "+1" over an inbox
  // with nothing in it.
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/inbox");
}

export type ReplyResult = { ok: boolean; message: string };

/**
 * Answer a message without leaving the message.
 *
 * Reply used to hand the address and a subject line to the composer, which
 * meant the thing being replied to was on the previous screen. Whoever was
 * writing had to hold the question in their head, or open a second tab to read
 * it back — and the composer is built for writing to a group, which is a
 * different job with different risks.
 *
 * So the reply lives here, with the original above the box. Same branded shell
 * as everything else the site sends, same ledger row, and marking it replied
 * happens as part of sending rather than as a second button somebody has to
 * remember.
 */
export async function replyToMessage(
  _prev: ReplyResult | null,
  form: FormData,
): Promise<ReplyResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };

  const id = String(form.get("id") ?? "");
  const body = String(form.get("body") ?? "").trim();
  if (!id) return { ok: false, message: "Which message?" };
  if (body.length < 2) return { ok: false, message: "Write something first." };

  const supabase = createSupabaseAdminClient();
  const { data: message } = await supabase
    .from("contact_messages")
    .select("id, email, name, topic, body, status")
    .eq("id", id)
    .maybeSingle();

  if (!message) return { ok: false, message: "That message is gone." };

  const subject = `Re: your message to OPEN DECKS`;

  // Split on blank lines exactly as the composer does, so a reply typed here
  // renders as paragraphs rather than one block.
  const paragraphs = body
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const result = await sendCampaignEmail({
    to: message.email,
    subject,
    preheader: paragraphs[0]?.slice(0, 120),
    paragraphs,
    // No artwork. This is one person answering one person's question, and a
    // poster-sized headline on top of it would make a reply read as a blast.
    banner: null,
  });

  if (!result.sent) {
    // Said plainly, and the message is left unreplied — a failed send that
    // marked itself done would be worse than no reply at all.
    return {
      ok: false,
      message: `Couldn't send. ${plainSendError(result.error, "Their email address")} Nothing went and the message is still waiting.`,
    };
  }

  /*
   * The words, not just the fact of them.
   *
   * Migration 0023 added these columns and the thread view learned to render
   * them, but nothing ever wrote to them — so every reply since kept saying it
   * had been sent before replies were kept. The column was there the whole
   * time; the update was not.
   *
   * Written after the send, deliberately: a body stored for a message that
   * never left would be a record of something that did not happen.
   */
  const { error: keepError } = await supabase
    .from("contact_messages")
    .update({
      status: "replied",
      replied_at: new Date().toISOString(),
      replied_by: admin.email ?? "unknown",
      reply_body: body,
      reply_subject: subject,
    })
    .eq("id", id);

  if (keepError) {
    // The reply is already gone, so this is not a failed send — but the thread
    // will read as answered with no answer, and that is worth saying out loud
    // rather than discovering weeks later.
    console.error("reply sent but not stored:", keepError.message);
  }

  /*
   * Recorded as a send, because that is what it is.
   *
   * This used to write one ledger row with `kind: "reply"`, which put it in
   * the Automatic tab — the list of things the system sends on its own, next
   * to sign-up receipts. A reply is written by a person and sent deliberately,
   * so it belongs in Sent alongside everything else somebody wrote.
   *
   * `recordSend` is the path a campaign takes, so the reply now gets a
   * campaign row carrying its actual text. Before this the only trace was a
   * subject line: "what did we say back?" had no answer anywhere in the panel.
   * It writes the recipient ledger row too, so the reply still counts as
   * having emailed that person.
   */
  await recordSend(
    null,
    {
      audience: "custom",
      subject,
      preheader: paragraphs[0]?.slice(0, 120) ?? "",
      body,
      cta_label: "",
      cta_url: "",
    },
    {
      sent: 1,
      failed: 0,
      by: admin.email ?? "unknown",
      recipients: [message.email],
      mailed: [message.email],
    },
  );

  // The unread badge is rendered by the admin layout, not by this page, so
  // revalidating the page alone leaves the count frozen at whatever it was
  // when the layout was last built. Replying then showed "+1" over an inbox
  // with nothing in it.
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/inbox");
  return { ok: true, message: `Sent to ${message.email}.` };
}

/**
 * Saves who gets a copy of each new contact-form message. Owner accounts only.
 * One address, or none: "pick" is an admin's address, "other" (then the typed
 * address in "other_email"), or empty for off.
 */
export async function setInboxForward(
  _prev: { ok: boolean; message: string } | null,
  form: FormData,
): Promise<{ ok: boolean; message: string }> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only an owner account can change this." };

  const pick = String(form.get("pick") ?? "").trim();
  const raw = pick === "other" ? String(form.get("other_email") ?? "") : pick;
  const { emails, bad } = parseForwardList(raw);
  if (pick === "other" && emails.length === 0 && bad.length === 0) {
    return { ok: false, message: "Type the email address to forward to." };
  }
  if (bad.length > 0) {
    return { ok: false, message: `That doesn't look like an email address: ${bad.join(" ")}` };
  }
  if (emails.length > FORWARD_MAX) {
    return { ok: false, message: "Just one address, so each message only gets answered once." };
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("site_copy")
    .upsert({ key: INBOX_FORWARD_KEY, value: emails.join(", ") }, { onConflict: "venue_id,key" });
  if (error) return { ok: false, message: `Couldn't save: ${error.message}` };

  await recordAudit("copy.update", { key: INBOX_FORWARD_KEY, addresses: emails.length }, admin);
  revalidatePath("/admin/inbox");
  return {
    ok: true,
    message:
      emails.length === 0
        ? "Saved. Forwarding is off: new messages wait here in the Inbox."
        : `Saved. New messages now go to ${emails[0]}.`,
  };
}
