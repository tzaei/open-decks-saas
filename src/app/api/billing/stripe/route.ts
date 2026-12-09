import { recordAudit } from "@/lib/audit";
import { readBillingLock } from "@/lib/billing-lock";
import { setPaid, teamEmails } from "@/lib/billing-paid";
import { venueSlug } from "@/lib/billing-lock-date";
import { openSecret } from "@/lib/crypto";
import { loadMembership } from "@/lib/membership";
import { centsOf, stripePayment, verifyStripeSignature } from "@/lib/stripe-webhook";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Stripe calls this when a venue pays (see src/lib/stripe-webhook.ts).
 *
 * Only counts when the call is signed with the venue's Stripe signing secret
 * (saved, sealed, from Admin → Billing), it's a completed payment in USD of
 * at least the amount due, and, if the payment names a venue, it's this one.
 * Then it's marked paid, receipted and the team is emailed; Undo on the
 * billing page if it's ever wrong. Renewals (invoice.paid on a subscription)
 * record how far the venue is paid up (billing.paid_through).
 *
 * Answers 400 for a bad signature (Stripe shows it as failed, so it's
 * noticed) and 200 for everything else, so Stripe doesn't retry what we've
 * deliberately ignored.
 */
export async function POST(request: Request) {
  const body = await request.text();
  const supabase = createSupabaseAdminClient();
  const { data: rows } = await supabase.from("site_copy").select("key, value").in("key", ["billing.stripe_secret", "billing.stripe_seen"]);
  // The signing secret pasted in Admin → Billing (sealed), or set on the
  // deployment (live and test webhooks each have their own).
  const secrets = [
    openSecret(rows?.find((r) => r.key === "billing.stripe_secret")?.value as string | undefined),
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_WEBHOOK_SECRET_TEST,
  ].filter((s): s is string => Boolean(s));
  if (!secrets.length) return Response.json({ ok: false, error: "Stripe isn't connected yet" }, { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!secrets.some((secret) => verifyStripeSignature(body, signature, secret))) {
    return Response.json({ ok: false, error: "bad signature" }, { status: 400 });
  }

  const event = JSON.parse(body) as { id?: string; type?: string; livemode?: boolean };
  const note = async (outcome: string) => {
    await supabase
      .from("site_copy")
      .upsert(
        { key: "billing.stripe_last", value: JSON.stringify({ at: new Date().toISOString(), outcome, type: event.type ?? "", test: event.livemode === false }) },
        { onConflict: "venue_id,key" },
      );
    return Response.json({ ok: true, outcome });
  };

  // Stripe can send the same event more than once: handle each one once.
  let seen: string[] = [];
  try {
    seen = JSON.parse((rows?.find((r) => r.key === "billing.stripe_seen")?.value as string | undefined) ?? "[]");
  } catch {
    seen = [];
  }
  if (event.id && seen.includes(event.id)) return Response.json({ ok: true, outcome: "already handled" });
  if (event.id) {
    await supabase
      .from("site_copy")
      .upsert({ key: "billing.stripe_seen", value: JSON.stringify([event.id, ...seen].slice(0, 100)) }, { onConflict: "venue_id,key" });
  }

  const pay = stripePayment(event);
  if (!pay.counts) return note(`ignored: ${pay.reason}`);
  if (event.livemode === false) return note("test payment received: connection works (nothing marked paid)");
  if (pay.currency !== "usd") return note(`ignored: paid in ${pay.currency.toUpperCase()}, not USD`);

  const membership = await loadMembership();
  const ourRef = venueSlug(membership?.venueName);
  if (pay.venueRef && ourRef && pay.venueRef !== ourRef) return note(`ignored: payment is for venue "${pay.venueRef}"`);

  if (pay.periodEnd) {
    await supabase
      .from("site_copy")
      .upsert({ key: "billing.paid_through", value: new Date(pay.periodEnd * 1000).toISOString() }, { onConflict: "venue_id,key" });
  }

  const lock = await readBillingLock();
  if (lock.paid) return note(pay.recurring ? "renewal received" : "already paid");
  const due = centsOf(lock.amount);
  if (due !== null && pay.amountCents < due) {
    return note(`ignored: $${(pay.amountCents / 100).toFixed(2)} is less than the ${lock.amount} due`);
  }

  await setPaid(true, "Stripe");
  await recordAudit(
    "dj.update",
    { billing: "marked paid automatically", via: "Stripe", amount: `$${(pay.amountCents / 100).toFixed(2)}`, stripe: pay.id },
    { email: "stripe" },
  );
  try {
    const { paymentAutoPaidS2 } = await import("@/lib/email-s2");
    const { sendAutomaticS2 } = await import("@/lib/email");
    const message = paymentAutoPaidS2({ amount: `$${(pay.amountCents / 100).toFixed(2)}`, subject: "", source: "Stripe" });
    for (const t of await teamEmails()) await sendAutomaticS2(t, message);
  } catch (e) {
    console.error("paid email failed:", e);
  }
  return note("marked paid");
}
