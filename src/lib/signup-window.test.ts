import assert from "node:assert/strict";
import test from "node:test";

import { entriesCloseAt, entriesOpen } from "./signup-window.ts";

/** Week 4's night: Wednesday 26 August, 8 PM Denver. */
const LAST = "2026-08-27T02:00:00+00:00";
const NIGHTS = ["2026-08-20T02:00:00+00:00", LAST, "2026-08-13T02:00:00+00:00"];

test("entries close at 4 AM the morning after the last night", () => {
  const closes = entriesCloseAt(NIGHTS);
  assert.equal(
    new Date(closes!).toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "long",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
    "Thursday, Aug 27, 4:00 AM",
  );
});

test("the order the nights arrive in does not matter", () => {
  assert.equal(entriesCloseAt(NIGHTS), entriesCloseAt([...NIGHTS].reverse()));
});

test("a set running past midnight still belongs to its own night", () => {
  // A 1 AM finish on the 27th is the night of the 26th, so it must not push
  // the cutoff a day later and leave the form open through Thursday.
  assert.equal(
    entriesCloseAt(["2026-08-27T07:00:00+00:00"]),
    entriesCloseAt([LAST]),
  );
});

test("open through the last night and the hours after it", () => {
  const at = (s: string) => Date.parse(s);
  assert.ok(entriesOpen(NIGHTS, at("2026-08-26T18:00:00-06:00")), "afternoon of");
  assert.ok(entriesOpen(NIGHTS, at("2026-08-26T23:30:00-06:00")), "during the night");
  assert.ok(entriesOpen(NIGHTS, at("2026-08-27T03:59:00-06:00")), "a minute before");
  assert.ok(!entriesOpen(NIGHTS, at("2026-08-27T04:00:00-06:00")), "on the hour");
  assert.ok(!entriesOpen(NIGHTS, at("2026-08-27T09:00:00-06:00")), "Thursday morning");
});

test("adding a night opens entries again, with no code change", () => {
  const after = Date.parse("2026-08-27T09:00:00-06:00");
  assert.ok(!entriesOpen(NIGHTS, after));
  assert.ok(entriesOpen([...NIGHTS, "2026-09-03T02:00:00+00:00"], after));
});

test("no nights on the calendar means closed, not open forever", () => {
  assert.equal(entriesCloseAt([]), null);
  assert.ok(!entriesOpen([]));
});
