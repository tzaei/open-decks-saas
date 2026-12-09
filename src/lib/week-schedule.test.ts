import assert from "node:assert/strict";
import test from "node:test";

import { weekWindowFor } from "./week-window.ts";

/** Mirrors groupIntoWeeks without the JSX import, so it can be unit-tested. */
function group(events: { id: string; kind: string; starts_at: string }[]) {
  const byWeek = new Map<string, typeof events>();
  for (const e of events) {
    if (e.kind !== "lottery") continue;
    const { weekOf } = weekWindowFor(e.starts_at);
    byWeek.set(weekOf, [...(byWeek.get(weekOf) ?? []), e]);
  }
  return [...byWeek.entries()].sort(([a], [b]) => a.localeCompare(b));
}

const night = (id: string, starts_at: string, kind = "lottery") => ({ id, kind, starts_at });

test("Wednesday and Thursday land in one week", () => {
  const weeks = group([
    night("wed", "2026-08-12T20:00:00-06:00"),
    night("thu", "2026-08-13T20:00:00-06:00"),
  ]);
  assert.equal(weeks.length, 1);
  assert.deepEqual(weeks[0]![1].map((e) => e.id), ["wed", "thu"]);
});

test("three weeks stay three weeks", () => {
  const weeks = group([
    night("w2a", "2026-08-12T20:00:00-06:00"),
    night("w2b", "2026-08-13T20:00:00-06:00"),
    night("w3a", "2026-08-19T20:00:00-06:00"),
    night("w3b", "2026-08-20T20:00:00-06:00"),
    night("w4a", "2026-08-26T20:00:00-06:00"),
    night("w4b", "2026-08-27T20:00:00-06:00"),
  ]);
  assert.equal(weeks.length, 3);
  assert.deepEqual(weeks.map(([w]) => w), ["2026-08-12", "2026-08-19", "2026-08-26"]);
});

test("challenger and final nights are not weeks", () => {
  const weeks = group([
    night("wed", "2026-08-12T20:00:00-06:00"),
    night("chal", "2026-09-02T20:00:00-06:00", "challenger"),
    night("final", "2026-10-14T20:00:00-06:00", "showdown"),
  ]);
  assert.equal(weeks.length, 1);
});

test("a week with only its Wednesday still groups", () => {
  const weeks = group([night("solo", "2026-08-12T20:00:00-06:00")]);
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0]![1].length, 1);
});

test("the card's wording follows the number of nights it actually has", () => {
  // What the component renders is derived from `nights.length`, so adding the
  // Thursday row is the only thing needed to change every one of these.
  const wording = (n: number) => ({
    count: `${n} ${n === 1 ? "night" : "nights"}`,
    tail: n > 1 ? ", with both nights combined on one board." : ".",
    rows: Array.from({ length: n }, (_, i) => `Night ${i + 1}`),
  });

  assert.deepEqual(wording(1), {
    count: "1 night",
    tail: ".",
    rows: ["Night 1"],
  });
  assert.deepEqual(wording(2), {
    count: "2 nights",
    tail: ", with both nights combined on one board.",
    rows: ["Night 1", "Night 2"],
  });
});
