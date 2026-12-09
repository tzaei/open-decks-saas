import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stripe tells the site when a venue pays (a webhook), so a payment is marked
 * paid and receipted by itself, the first payment and every renewal after it.
 *
 * Pure helpers, no database: checking that a call really came from Stripe
 * (its signature, made with the venue's signing secret) and reading what was
 * paid. The route (src/app/api/billing/stripe) decides what to do with it.
 *
 * SaaS: each venue connects its own Stripe webhook to
 * /api/billing/stripe/<venue ref>, and the payment link or invoice carries the
 * venue in client_reference_id or metadata.venue, so a payment can only ever
 * count for the venue it was made for.
 */

/** Checks the Stripe-Signature header ("t=…,v1=…") against the raw body. */
export function verifyStripeSignature(
  payload: string,
  header: string | null | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || !sigs.length) return false;
  if (Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest();
  return sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export type StripePayment =
  | { counts: false; reason: string }
  | {
      counts: true;
      id: string;
      amountCents: number;
      currency: string;
      /** The venue the payment names, when it names one. */
      venueRef: string | null;
      /** A renewal of a subscription (monthly or yearly). */
      recurring: boolean;
      /** For a subscription: paid up until (unix seconds). */
      periodEnd: number | null;
      email: string | null;
    };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** What a Stripe event says was paid, or why it doesn't count. */
export function stripePayment(event: unknown): StripePayment {
  const e = obj(event);
  const type = str(e.type);
  const o = obj(obj(e.data).object);
  const meta = obj(o.metadata);
  const venueRef = str(o.client_reference_id) ?? str(meta.venue) ?? str(obj(obj(o.subscription_details).metadata).venue);

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    // A bank transfer completes the checkout first and pays later.
    if (o.payment_status !== "paid") return { counts: false, reason: "checkout finished, payment still on its way" };
    return {
      counts: true,
      id: str(o.id) ?? "",
      amountCents: Number(o.amount_total) || 0,
      currency: (str(o.currency) ?? "usd").toLowerCase(),
      venueRef,
      recurring: o.mode === "subscription",
      periodEnd: null,
      email: str(obj(o.customer_details).email) ?? str(o.customer_email),
    };
  }
  if (type === "invoice.paid") {
    const line = obj((obj(o.lines).data as unknown[] | undefined)?.[0]);
    const end = Number(obj(line.period).end);
    return {
      counts: true,
      id: str(o.id) ?? "",
      amountCents: Number(o.amount_paid) || 0,
      currency: (str(o.currency) ?? "usd").toLowerCase(),
      venueRef,
      recurring: o.billing_reason === "subscription_cycle",
      periodEnd: Number.isFinite(end) && end > 0 ? end : null,
      email: str(o.customer_email),
    };
  }
  return { counts: false, reason: `not a payment (${type ?? "unknown event"})` };
}

/** "$349" → 34900 cents; null when there's no amount. */
export function centsOf(amount: string | null | undefined): number | null {
  const m = (amount ?? "").replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Math.round(Number(m[1]) * 100) : null;
}
