import { Resend } from "resend";

import { recordAudit } from "@/lib/audit";
import { readBillingLock } from "@/lib/billing-lock";
import { setPaid, teamEmails } from "@/lib/billing-paid";
import { addressOf, amountOf, readReceipt, receiptPays } from "@/lib/cashapp-receipt";
import { inboundToken } from "@/lib/crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Cash App receipts, forwarded to the site, mark a venue's payment as paid.
 *
 * Resend calls this when an email arrives at the site's receiving address.
 * Nothing in the call is trusted: the email is fetched from Resend by its id
 * with the site's own key (so it really arrived), and only counts when
 *   - it was sent to the private address (cashapp-<token>@…), and
 *   - it came from the Open Decks team's own email (their forward) or Cash
 *     App itself, with DKIM passing when the receiving server reports it, and
 *   - it reads as a Cash App receipt for money IN of exactly the amount due.
 * Then it's marked paid and the team is emailed, with Undo on the billing
 * page if it was ever wrong. Always answers 200 unless the fetch fails (so
 * Resend retries that).
 */
export async function POST(request: Request) {
  const event = (await request.json().catch(() => null)) as { type?: string; data?: { email_id?: string } } | null;
  if (event?.type !== "email.received" || !event.data?.email_id) return Response.json({ ok: true, ignored: "not an email" });
  if (!process.env.RESEND_API_KEY) return Response.json({ ok: false }, { status: 503 });

  const resend = new Resend(process.env.RESEND_API_KEY);
  const { data: email, error } = await resend.emails.receiving.get(event.data.email_id);
  if (error || !email) return Response.json({ ok: false }, { status: 502 });

  const note = async (outcome: string) => {
    await createSupabaseAdminClient()
      .from("site_copy")
      .upsert({ key: "billing.inbound_last", value: JSON.stringify({ at: new Date().toISOString(), outcome, subject: email.subject?.slice(0, 120) ?? "" }) }, { onConflict: "venue_id,key" });
    return Response.json({ ok: true, outcome });
  };

  const token = inboundToken();
  const to = [...(email.to ?? []), ...(email.received_for ?? [])].map(addressOf);
  if (!to.some((a) => a.startsWith(`cashapp-${token}@`))) return Response.json({ ok: true, ignored: "not the receipts address" });

  const from = addressOf(email.from ?? "");
  const team = await teamEmails();
  if (!team.includes(from) && !/@(square\.com|cash\.app|squareup\.com)$/.test(from)) return note("ignored: not from you or Cash App");
  const auth = Object.entries(email.headers ?? {}).find(([k]) => k.toLowerCase() === "authentication-results")?.[1] ?? "";
  if (auth && !/dkim=pass/i.test(auth)) return note("ignored: the email didn't pass its security check");

  const lock = await readBillingLock();
  if (lock.paid) return note("already paid");
  const due = amountOf(lock.amount);
  const receipt = readReceipt({ subject: email.subject, text: email.text, html: email.html });
  if (!receiptPays(receipt, due)) {
    return note(
      !receipt.isCashApp
        ? "ignored: not a Cash App receipt"
        : !receipt.incoming
          ? "ignored: not a payment received"
          : `ignored: amount isn't ${lock.amount ?? "the amount due"}`,
    );
  }

  await setPaid(true, "Cash App receipt");
  await recordAudit("dj.update", { billing: "marked paid automatically", via: "Cash App receipt", amount: lock.amount }, { email: "cash-app-receipt" });

  try {
    const { paymentAutoPaidS2 } = await import("@/lib/email-s2");
    const { sendAutomaticS2 } = await import("@/lib/email");
    const message = paymentAutoPaidS2({ amount: lock.amount, subject: email.subject ?? "" });
    for (const t of team) await sendAutomaticS2(t, message);
  } catch (e) {
    console.error("paid email failed:", e);
  }
  return note("marked paid");
}
