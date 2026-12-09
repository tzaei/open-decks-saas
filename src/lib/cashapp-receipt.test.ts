import { test } from "node:test";
import assert from "node:assert/strict";

import { addressOf, amountOf, readReceipt, receiptPays } from "./cashapp-receipt.ts";

test("a forwarded Cash App receipt for the amount due pays", () => {
  const r = readReceipt({
    subject: "Fwd: Chris sent you $999",
    text: "---------- Forwarded message ---------\nFrom: Cash App <cash@square.com>\nChris sent you $999.00 for Open Decks\nCash App",
  });
  assert.equal(receiptPays(r, 999), true);
});

test("the wrong amount, money going out, or not Cash App don't pay", () => {
  assert.equal(receiptPays(readReceipt({ subject: "Chris sent you $99", text: "Cash App" }), 999), false);
  assert.equal(receiptPays(readReceipt({ subject: "You sent $999 to Chris", text: "Cash App" }), 999), false);
  assert.equal(receiptPays(readReceipt({ subject: "Chris sent you $999", text: "Venmo" }), 999), false);
  assert.equal(receiptPays(readReceipt({ subject: "Chris sent you $999", text: "Cash App" }), null), false);
});

test("amounts and addresses", () => {
  assert.equal(amountOf("$999"), 999);
  assert.equal(amountOf("$1,250.50"), 1250.5);
  assert.equal(amountOf(null), null);
  assert.equal(addressOf("Jamie <Someone@Example.com>"), "someone@example.com");
  assert.equal(receiptPays(readReceipt({ html: "<p>You received <b>$999.00</b> from Chris</p><p>Cash App</p>" }), 999), true);
});
