import assert from "node:assert/strict";
import { test } from "node:test";

import { parseForwardList } from "./inbox-forward.ts";

test("forward list: commas, spaces and new lines, lowercased, no repeats", () => {
  const { emails, bad } = parseForwardList("Chris@TavernDenver.com, owner@x.co\nchris@taverndenver.com;  ");
  assert.deepEqual(emails, ["chris@taverndenver.com", "owner@x.co"]);
  assert.deepEqual(bad, []);
});

test("forward list: reports what isn't an address", () => {
  const { emails, bad } = parseForwardList("chris@taverndenver.com, chris at gmail");
  assert.deepEqual(emails, ["chris@taverndenver.com"]);
  assert.deepEqual(bad, ["chris", "at", "gmail"]);
});

test("forward list: empty means off", () => {
  assert.deepEqual(parseForwardList("   ").emails, []);
});
