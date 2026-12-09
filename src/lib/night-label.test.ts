import assert from "node:assert/strict";
import test from "node:test";

import { denverNightOf } from "./dates.ts";

/**
 * The rule the board uses to decide which night a competitor was drawn on.
 * Mirrors the lookup in the home page: the night a moment belongs to, on the
 * 4 AM boundary, matched against the night each event belongs to.
 */
const NIGHTS = new Map([
  [denverNightOf("2026-08-13T02:00:00Z"), "Week 2 · Night 1"], // Wed Aug 12, 8pm MDT
  [denverNightOf("2026-08-14T02:00:00Z"), "Week 2 · Night 2"], // Thu Aug 13, 8pm MDT
]);
const nightOf = (drawnAt: string) => NIGHTS.get(denverNightOf(drawnAt)) ?? null;

test("drawn during Wednesday's show", () => {
  // 9:30 PM Wednesday.
  assert.equal(nightOf("2026-08-13T03:30:00Z"), "Week 2 · Night 1");
});

test("drawn after midnight still counts as night 1", () => {
  // 12:30 AM Thursday.
  assert.equal(nightOf("2026-08-13T06:30:00Z"), "Week 2 · Night 1");
  // 1:30 AM Thursday, the case that broke the door filter in week one.
  assert.equal(nightOf("2026-08-13T07:30:00Z"), "Week 2 · Night 1");
  // 3:59 AM Thursday, the last minute of the night.
  assert.equal(nightOf("2026-08-13T09:59:00Z"), "Week 2 · Night 1");
});

test("after 4 AM it is the next night", () => {
  // 4:01 AM Thursday.
  assert.equal(nightOf("2026-08-13T10:01:00Z"), "Week 2 · Night 2");
  // Thursday afternoon, a late manual add.
  assert.equal(nightOf("2026-08-13T20:00:00Z"), "Week 2 · Night 2");
  // Thursday's show itself.
  assert.equal(nightOf("2026-08-14T03:00:00Z"), "Week 2 · Night 2");
});

test("Friday morning belongs to no show night", () => {
  assert.equal(nightOf("2026-08-14T16:00:00Z"), null);
});
