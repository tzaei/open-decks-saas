import { BRAND } from "./brand.ts";
import "server-only";

import { recordAudit } from "./audit";
import {
  audienceByKey,
  parseAddresses,
  resolveAudience,
  type Audience,
  type Recipient,
} from "./audiences";
import { recentDuplicateSend, recordSend, type CampaignFields } from "./campaigns";
import { signUnsubscribe } from "./crypto";
import { sendCampaignEmail } from "./email";
import { splitParagraphs } from "./scheduled-campaign";

/**
 * The hand-picked "audience".
 *
 * Not in the AUDIENCES list because it isn't a query — there is no rule that
 * describes who is in it. It still needs an Audience shape so the writer gets
 * told who it is addressing, and `marketing: false` because a note sent to
 * named individuals is correspondence, not a campaign.
 */
export const PICKED: Audience = {
  key: "custom",
  label: "Specific people you picked",
  hint: "A hand-picked list, write to them directly, by name if it helps.",
  marketing: false,
};

/**
 * Resolves an audience key (or the hand-picked addresses) to recipients.
 *
 * Shared by Send now and by a scheduled send firing, so "Everyone in the hat"
 * means the same query at either moment — resolved when it sends, not when it
 * was written.
 */
export async function recipientsForAudience(
  key: string,
  typed: string,
): Promise<{ audience: Audience | null; recipients: Recipient[]; invalid: string[] }> {
  if (key === "custom") {
    const { valid, invalid } = parseAddresses(typed);
    return { audience: PICKED, recipients: valid.map((email) => ({ email, name: "" })), invalid };
  }
  const audience = audienceByKey(key);
  if (!audience) return { audience: null, recipients: [], invalid: [] };
  return { audience, recipients: await resolveAudience(audience.key), invalid: [] };
}

/**
 * Sending a composed email: the one code path.
 *
 * Pressing Send in the composer and a "send later" job firing from the outbox
 * both end here, so both get the same double-blast guard, the same pacing, the
 * same unsubscribe rule, and the same Sent-log and ledger rows. Anything that
 * is a question about the form (a typo'd address, a headcount that moved
 * since the page loaded) is the caller's business and is settled first.
 */
export type DeliverInput = {
  audience: Audience;
  /** Already resolved, deduplicated. Ignored for a test send. */
  recipients: Recipient[];
  fields: CampaignFields;
  /** The draft row to stamp as sent, when the send came from one. */
  draftId: string | null;
  /** Who is sending, for the Sent log and the audit trail. */
  actor: { id?: string; email?: string | null } | null;
  /** A test goes to one address and is never recorded. */
  testTo?: string;
  /** Where replies go for this send, when not the site-wide reply address. */
  replyTo?: string | null;
  /** Extra detail for the audit line, e.g. the scheduled job id. */
  auditExtra?: Record<string, unknown>;
};

export type DeliverResult =
  | { ok: true; sent: number; failed: string[]; mailed: string[]; test: boolean }
  | { ok: false; message: string; sent: number; failed: string[] };

export async function deliverCampaign(input: DeliverInput): Promise<DeliverResult> {
  const { audience, fields, testTo } = input;
  const subject = fields.subject.trim();
  const body = fields.body.trim();

  if (!subject) return { ok: false, message: "It needs a subject.", sent: 0, failed: [] };
  if (!body) return { ok: false, message: "It needs a body.", sent: 0, failed: [] };

  // The double-blast guard. A refresh during the minute a send takes makes
  // the page look broken; the next instinct is pressing Send again, and 56
  // people get the same email twice. Refused only when every single person on
  // the list has already had this exact subject in the last ten minutes — one
  // new address and it is a different send. See `recentDuplicateSend`.
  if (!testTo) {
    const dupAt = await recentDuplicateSend(
      fields.audience,
      subject,
      input.recipients.map((r) => r.email),
    );
    if (dupAt) {
      const when = new Date(dupAt).toLocaleTimeString("en-US", {
        timeZone: "America/Denver",
        hour: "numeric",
        minute: "2-digit",
      });
      return {
        ok: false,
        sent: 0,
        failed: [],
        message: `Already sent: "${subject}" went to every one of these people at ${when}, it's in the Sent log below. Nobody on this list is new. To send it again anyway, change the subject or wait 10 minutes.`,
      };
    }
  }

  const recipients = testTo ? [{ email: testTo, name: "" }] : input.recipients;
  if (recipients.length === 0) {
    return {
      ok: false,
      sent: 0,
      failed: [],
      message:
        audience.key === "custom"
          ? "Pick at least one person, or type an address."
          : "Nobody is in that group right now.",
    };
  }

  const paragraphs = splitParagraphs(body);
  const cta =
    fields.cta_label.trim() && fields.cta_url.trim()
      ? { label: fields.cta_label.trim(), url: fields.cta_url.trim() }
      : null;

  let sent = 0;
  const failures: string[] = [];
  /** The provider's raw reasons, for the plain sentence if nothing went. */
  const errors: string[] = [];
  // Only what actually went out lands in the recipient ledger — an address
  // that failed should still count as "never emailed" next week.
  const mailed: string[] = [];

  for (const r of recipients) {
    const result = await sendCampaignEmail({
      to: r.email,
      subject,
      preheader: fields.preheader.trim() || undefined,
      paragraphs,
      cta,
      unsubscribeUrl: audience.marketing
        ? `${BRAND.site}/unsubscribe?t=${signUnsubscribe(r.email)}`
        : null,
      replyTo: input.replyTo ?? null,
    });
    if (result.sent) {
      sent += 1;
      mailed.push(r.email);
    } else {
      failures.push(`${r.email}: ${result.error ?? "unknown"}`);
      errors.push(result.error ?? "unknown");
    }

    // Resend allows two requests a second by default. Going faster gets the
    // tail of the audience rejected for rate limiting, which is the worst
    // possible failure here: the send looks like it worked and an arbitrary
    // slice of people silently never hear from us.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  if (failures.length) {
    console.error(`campaign "${subject}" failures:\n${failures.join("\n")}`);
  }

  if (!testTo) {
    // Stamped onto the draft row when there is one, so what was sent is
    // provably the thing that was written rather than a second record that
    // could disagree with it.
    await recordSend(input.draftId, { ...fields, subject, body }, {
      sent,
      failed: failures.length,
      by: input.actor?.email ?? "unknown",
      recipients: audience.key === "custom" ? recipients.map((r) => r.email) : null,
      mailed,
    });

    await recordAudit(
      "email.send",
      {
        audience: audience.key,
        subject,
        sent,
        failed: failures.length,
        // For a hand-picked send the group name says nothing about who was
        // actually mailed, so the addresses themselves are the record.
        ...(audience.key === "custom" ? { recipients: recipients.map((r) => r.email) } : {}),
        ...(input.auditExtra ?? {}),
      },
      input.actor ?? undefined,
    );
  }

  if (sent === 0) {
    return {
      ok: false,
      sent,
      failed: failures,
      message: nothingWent(errors, recipients.length),
    };
  }

  return { ok: true, sent, failed: failures, mailed, test: Boolean(testTo) };
}

/**
 * A sending error in words a bar manager can act on.
 *
 * The provider answers in codes ("email_not_configured", "Resend: invalid
 * `to` address", a 429). Those stay in the logs; the panel says what it means
 * and, where there is one, what to do. `address` names whose address it is
 * ("This DJ's email address"), for the sentence about a bad address.
 */
export function plainSendError(raw: string | null | undefined, address = "That email address"): string {
  const e = (raw ?? "").toLowerCase();
  if (e.includes("email_not_configured")) return "Email sending isn't set up on this site.";
  if (/invalid.*(`to`|to address|email|recipient)|not a valid email|validation_error/.test(e)) {
    return `${address} doesn't work. Check it for a typo.`;
  }
  if (/rate.?limit|too many|429/.test(e)) return "The email service was too busy and turned it away.";
  if (/domain|from address|sender/.test(e)) return "The address the site sends from isn't set up properly.";
  return "The email service turned it away.";
}

/** The sentence for a send where not one email went. */
function nothingWent(errors: string[], tried: number): string {
  if (errors.length && errors.every((e) => e === "email_not_configured")) {
    return "Email sending isn't set up on this site, so nothing went. Tell whoever looks after the site.";
  }
  const why = plainSendError(errors[0], tried === 1 ? "That email address" : "The first email address");
  return `Nothing went. ${why}`;
}
