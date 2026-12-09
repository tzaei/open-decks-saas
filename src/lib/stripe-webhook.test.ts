import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { centsOf, stripePayment, verifyStripeSignature } from "./stripe-webhook.ts";

const secret = "whsec_test1234567890abcdef";
const sign = (body: string, t: number, s = secret) => `t=${t},v1=${createHmac("sha256", s).update(`${t}.${body}`).digest("hex")}`;

test("only Stripe's own signature counts", () => {
  const body = JSON.stringify({ type: "invoice.paid" });
  const now = 1_800_000_000;
  assert.equal(verifyStripeSignature(body, sign(body, now), secret, now), true);
  assert.equal(verifyStripeSignature(body, sign(body, now, "whsec_other_secret_000000"), secret, now), false);
  assert.equal(verifyStripeSignature(body + " ", sign(body, now), secret, now), false);
  assert.equal(verifyStripeSignature(body, sign(body, now - 3600), secret, now), false); // replayed an hour later
  assert.equal(verifyStripeSignature(body, null, secret, now), false);
  assert.equal(verifyStripeSignature(body, "garbage", secret, now), false);
});

test("a paid payment link checkout counts; one still on its way doesn't", () => {
  const paid = stripePayment({
    type: "checkout.session.completed",
    data: { object: { id: "cs_1", payment_status: "paid", amount_total: 34900, currency: "usd", mode: "payment", client_reference_id: "the-warehouse", customer_details: { email: "a@b.co" } } },
  });
  assert.deepEqual(paid, { counts: true, id: "cs_1", amountCents: 34900, currency: "usd", venueRef: "the-warehouse", recurring: false, periodEnd: null, email: "a@b.co" });
  const pending = stripePayment({ type: "checkout.session.completed", data: { object: { payment_status: "unpaid" } } });
  assert.equal(pending.counts, false);
});

test("a renewal (invoice.paid on a subscription) counts and says how far it's paid", () => {
  const p = stripePayment({
    type: "invoice.paid",
    data: { object: { id: "in_1", amount_paid: 14900, currency: "usd", billing_reason: "subscription_cycle", subscription_details: { metadata: { venue: "the-warehouse" } }, lines: { data: [{ period: { end: 1_900_000_000 } }] } } },
  });
  assert.ok(p.counts);
  if (p.counts) {
    assert.equal(p.recurring, true);
    assert.equal(p.periodEnd, 1_900_000_000);
    assert.equal(p.venueRef, "the-warehouse");
  }
  assert.equal(stripePayment({ type: "customer.created", data: { object: {} } }).counts, false);
});

test("amounts in cents", () => {
  assert.equal(centsOf("$349"), 34900);
  assert.equal(centsOf("$1,250.50"), 125050);
  assert.equal(centsOf(null), null);
});
