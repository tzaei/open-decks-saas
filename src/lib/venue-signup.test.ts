import assert from "node:assert/strict";
import test from "node:test";

import { checkSignup, pickSlug, trialEndsText } from "./venue-signup.ts";

const good = { venueName: "  The   Warehouse ", email: " Owner@Bar.COM ", password: "a-long-enough-password" };

test("a good sign-up is tidied up", () => {
  assert.deepEqual(checkSignup(good), { ok: true, venueName: "The Warehouse", email: "owner@bar.com" });
});

test("each problem gets a plain message", () => {
  for (const [input, words] of [
    [{ ...good, venueName: "x" }, "venue's name"],
    [{ ...good, venueName: "!!!" }, "letter or number"],
    [{ ...good, venueName: "x".repeat(81) }, "too long"],
    [{ ...good, email: "not-an-email" }, "email"],
    [{ ...good, password: "short" }, "at least 10"],
  ] as const) {
    const r = checkSignup(input);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, new RegExp(words));
  }
});

test("a venue's address comes from its name, numbered if taken", () => {
  assert.equal(pickSlug("The Warehouse", new Set()), "the-warehouse");
  assert.equal(pickSlug("The Warehouse", new Set(["the-warehouse"])), "the-warehouse-2");
  assert.equal(pickSlug("The Warehouse", new Set(["the-warehouse", "the-warehouse-2"])), "the-warehouse-3");
  assert.equal(pickSlug("XO", new Set()), "xo-bar");
  assert.equal(pickSlug("WWW", new Set()), "www-bar");
  assert.equal(pickSlug("Bar & Grill", new Set()), "bar-and-grill");
});

test("the trial's end reads as a day", () => {
  assert.equal(trialEndsText("2026-12-17T20:00:00Z"), "Thursday, December 17");
  assert.equal(trialEndsText(null), null);
  assert.equal(trialEndsText("nonsense"), null);
});
