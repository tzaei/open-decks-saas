import assert from "node:assert/strict";
import test from "node:test";

import { weekWindowFor, nightsOfWeek } from "./week-window.ts";

const denver = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

test("Wednesday and Thursday of a week share one window", () => {
  const wed = weekWindowFor("2026-08-12T20:00:00-06:00");
  const thu = weekWindowFor("2026-08-13T20:00:00-06:00");
  assert.equal(wed.opens, thu.opens);
  assert.equal(wed.closes, thu.closes);
  assert.equal(wed.weekOf, "2026-08-12");
});

test("voting opens Friday 9am and closes Monday 9am, venue time", () => {
  const w = weekWindowFor("2026-08-12T20:00:00-06:00");
  assert.equal(denver(w.opens), "Fri, Aug 14, 9:00 AM");
  assert.equal(denver(w.closes), "Mon, Aug 17, 9:00 AM");
});

test("the window is exactly 72 hours", () => {
  const w = weekWindowFor("2026-08-12T20:00:00-06:00");
  const hours = (new Date(w.closes).getTime() - new Date(w.opens).getTime()) / 3_600_000;
  assert.equal(hours, 72);
});

test("a set running past midnight still belongs to its own night", () => {
  // 1:30am Thursday is still Wednesday's show.
  const late = weekWindowFor("2026-08-13T01:30:00-06:00");
  assert.equal(late.weekOf, "2026-08-12");
});

test("consecutive weeks get different windows", () => {
  const two = weekWindowFor("2026-08-12T20:00:00-06:00");
  const three = weekWindowFor("2026-08-19T20:00:00-06:00");
  assert.notEqual(two.closes, three.closes);
  assert.equal(denver(three.closes), "Mon, Aug 24, 9:00 AM");
});

test("the DST change does not shift the hour", () => {
  // Denver leaves MDT on 1 Nov 2026, between this week's Wednesday and Monday.
  const w = weekWindowFor("2026-10-28T20:00:00-06:00");
  assert.equal(denver(w.opens), "Fri, Oct 30, 9:00 AM");
  assert.equal(denver(w.closes), "Mon, Nov 2, 9:00 AM");
  // Still 9am on both ends, so in absolute terms it is 73 hours, not 72.
  const hours = (new Date(w.closes).getTime() - new Date(w.opens).getTime()) / 3_600_000;
  assert.equal(hours, 73);
});

test("nightsOfWeek names both nights", () => {
  assert.deepEqual(nightsOfWeek("2026-08-12"), {
    wednesday: "2026-08-12",
    thursday: "2026-08-13",
  });
});
