import { test } from "node:test";
import assert from "node:assert/strict";

import { discounted, money, payOptions, planById, seasonPassSaving } from "./plans.ts";

test("the prices agreed", () => {
  assert.equal(planById("starter")!.price, 49);
  assert.equal(planById("pro")!.price, 149);
  assert.equal(planById("season_pass")!.price, 349);
  assert.equal(planById("annual")!.price, 990);
});

test("a Season Pass is cheaper than 3 months of Pro, and Annual is cheaper than 3 passes", () => {
  const pro = planById("pro")!.price!;
  const pass = planById("season_pass")!.price!;
  const annual = planById("annual")!.price!;
  assert.ok(pass < pro * 3);
  assert.ok(seasonPassSaving() > 0.2);
  assert.ok(annual < pass * 3);
  assert.ok(annual < pro * 12);
});

test("founding venue at 50% off", () => {
  assert.deepEqual(
    payOptions(50).map((o) => [o.plan.id, o.price]),
    [["season_pass", 174.5], ["annual", 495], ["pro", 74.5]],
  );
  assert.equal(money(174.5), "$174.50");
  assert.equal(money(990), "$990");
  assert.equal(money(1250), "$1,250");
  assert.equal(discounted(149, 0), 149);
});

test("the payment lock date: locks from that Denver day on", async () => {
  const { lockDate } = await import("./billing-lock-date.ts");
  assert.deepEqual(lockDate(null, Date.now()), { due: false, words: null });
  // Due by the end of that day in Denver: not locked on the day itself, locked the day after.
  assert.equal(lockDate("2026-11-20", Date.parse("2026-11-20T10:00:00Z")).due, false); // 3 AM Nov 20 Denver
  assert.equal(lockDate("2026-11-20", Date.parse("2026-11-21T06:59:00Z")).due, false); // 11:59 PM Nov 20 Denver
  assert.equal(lockDate("2026-11-20", Date.parse("2026-11-21T07:01:00Z")).due, true); // 12:01 AM Nov 21 Denver
  assert.equal(lockDate("2026-11-20", 0).words, "Fri, Nov 20");
  // The lock date itself is the last day to pay, in Denver.
  assert.equal(lockDate("2026-11-20", Date.parse("2026-11-20T10:00:00Z")).lastDay, true);
  assert.equal(lockDate("2026-11-20", Date.parse("2026-11-19T10:00:00Z")).lastDay, false);
  assert.equal(lockDate("2026-11-20", Date.parse("2026-11-21T07:01:00Z")).lastDay, false);
});

test("the founding quote: $650 build + $349 pass = $999, saving $2,948", async () => {
  const { foundingQuote, onboardingById } = await import("./plans.ts");
  const q = foundingQuote(onboardingById("custom"), 650, 2)!;
  assert.equal(q.total, 999);
  assert.equal(q.standardTotal, 3947);
  assert.equal(q.savings, 2948);
  assert.deepEqual(q.rows.map((r) => r.pctOff), [81, 22]);
  assert.equal(foundingQuote(onboardingById("custom"), null, 2), null);
});

test("pay links: Stripe, Square, Cash App, other", async () => {
  const { payProvider } = await import("./billing-lock-date.ts");
  assert.equal(payProvider("https://squareup.com/pay-invoice/abc123").kind, "square");
  assert.equal(payProvider("https://square.link/u/abc").kind, "square");
  assert.equal(payProvider("https://app.squareup.com/pay-invoice/x").button("$349"), "Pay invoice ($349) →");
  assert.equal(payProvider("https://cash.app/$someone/349").kind, "cashapp");
  assert.equal(payProvider("https://buy.stripe.com/abc123").kind, "stripe");
  assert.equal(payProvider("https://invoice.stripe.com/i/acct_x/live_y").button("$349"), "Pay invoice ($349) →");
  assert.equal(payProvider(null).kind, "none");
});

test("Stripe links carry the venue; others are left alone", async () => {
  const { withVenueRef, venueSlug } = await import("./billing-lock-date.ts");
  assert.equal(venueSlug("The Warehouse"), "the-warehouse");
  assert.equal(withVenueRef("https://buy.stripe.com/abc", "the-warehouse"), "https://buy.stripe.com/abc?client_reference_id=the-warehouse");
  assert.equal(withVenueRef("https://buy.stripe.com/abc?client_reference_id=x", "the-warehouse"), "https://buy.stripe.com/abc?client_reference_id=x");
  assert.equal(withVenueRef("https://cash.app/$x/349", "the-warehouse"), "https://cash.app/$x/349");
  assert.equal(withVenueRef("https://buy.stripe.com/abc", null), "https://buy.stripe.com/abc");
});
