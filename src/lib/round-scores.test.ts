import assert from "node:assert/strict";
import test from "node:test";

import { POINTS_PER_GUEST, scoreRows, show, totals } from "./round-scores.ts";

test("nothing entered reads as blank, never as zero", () => {
  const t = totals(null);
  assert.deepEqual(
    [t.judges, t.crowd, t.guests, t.doorPoints, t.total],
    [null, null, null, null, null],
  );
  assert.equal(t.judgesIn, 0);
  assert.equal(t.complete, false);
  // The distinction the whole module exists for: a competitor who has not
  // been scored must not look like a competitor who scored nothing.
  assert.equal(show(null), "—");
  assert.equal(show(0), "0");
});

test("a partly scored night adds up what is in", () => {
  const t = totals({ judge1: 30, judge2: 25, judge3: null, crowd: null, guests: null });
  assert.equal(t.judges, 55);
  assert.equal(t.judgesIn, 2);
  assert.equal(t.crowd, null);
  assert.equal(t.total, 55);
  assert.equal(t.complete, false);
});

test("the crowd mark is judged, so it is counted once", () => {
  // The judges score how the room was worked. It is not the door, and it must
  // never be doubled — that was the bug this pair of columns exists to fix.
  const t = totals({ judge1: 10, judge2: 10, judge3: 10, crowd: 9, guests: null });
  assert.equal(t.judges, 39, "30 from the judges plus a crowd mark of 9");
  assert.equal(t.crowd, 9);
  assert.equal(t.doorPoints, null);
  assert.equal(t.total, 39);
});

test("a complete night totals every judged mark plus two points a guest", () => {
  const t = totals({ judge1: 30, judge2: 25, judge3: 28, crowd: 9, guests: 42 });
  assert.equal(t.judges, 92, "83 from three judges plus a crowd mark of 9");
  assert.equal(t.guests, 42, "the head count stays a head count");
  assert.equal(t.doorPoints, 84, "42 guests at 2 points each");
  assert.equal(t.total, 176);
  assert.equal(t.complete, true);
});

test("a guest is worth two points, and only one place says so", () => {
  assert.equal(POINTS_PER_GUEST, 2);
  const t = totals({ guests: 10 });
  assert.equal(t.doorPoints, 10 * POINTS_PER_GUEST);
  assert.equal(t.total, 20);
});

test("a genuine zero from a judge counts as a score", () => {
  const t = totals({ judge1: 0, judge2: null, judge3: null, crowd: null, guests: null });
  assert.equal(t.judgesIn, 1, "zero is a score, not a blank");
  assert.equal(t.judges, 0);
  assert.equal(t.total, 0);
});

test("guests alone total without any judges", () => {
  const t = totals({ guests: 40 });
  assert.equal(t.judges, null);
  assert.equal(t.total, 80);
});

test("a blank table still has every row", () => {
  const rows = scoreRows(null);
  assert.deepEqual(rows.map((r) => r.label), [
    "Judge 1",
    "Judge 2",
    "Judge 3",
    "Crowd",
    "Judges total",
    "Total door points",
    "Night total",
  ]);
  assert.ok(rows.every((r) => r.value === "—"));
});

test("the table shows what has been entered", () => {
  const rows = scoreRows({ judge1: 30, judge2: 25, judge3: 28, crowd: 9, guests: 42 });
  // 92 judged, 84 door points, 176 on the night. The head count is counted
  // but never published — see the note in `scoreRows`.
  assert.deepEqual(rows.map((r) => r.value), [
    "30", "25", "28", "9", "92", "84", "176",
  ]);
});

test("the profile and the board cannot disagree about a total", () => {
  /*
   * DA RA's real Challenger Week 1 night. The board read the database view and
   * showed 195; the profile read a differently-named object and showed 8,
   * because every judge came through as undefined and the door was never
   * fetched. Both numbers now come from this function, so a night has one
   * total or the tests fail.
   */
  const t = totals({ judge1: 27, judge2: 17, judge3: 23, crowd: 8, guests: 60 });
  assert.equal(t.judges, 75, "27 + 17 + 23 + a crowd mark of 8");
  assert.equal(t.guests, 60);
  assert.equal(t.doorPoints, 120, "60 guests at 2 points each");
  assert.equal(t.total, 195);

  const rows = scoreRows({ judge1: 27, judge2: 17, judge3: 23, crowd: 8, guests: 60 });
  assert.deepEqual(rows.map((r) => r.value), [
    "27", "17", "23", "8", "75", "120", "195",
  ]);
  assert.ok(!rows.some((r) => r.value === "—"), "nothing reads as unscored");
});

test("the head count is never published, only what it was worth", () => {
  /*
   * The counts staff typed on the night were not all the same kind of thing —
   * five of the twenty could not be a whole number of people at any rate — so
   * the guest figure stays internal. The door points are correct and are what
   * the night was decided on, and every published total is unchanged by this.
   */
  const rows = scoreRows({ judge1: 21, judge2: 26, judge3: 24, crowd: 8, guests: 35 });
  const labels = rows.map((r) => r.label).join(" ");
  assert.ok(!/guest/i.test(labels), "no head count on a profile");
  assert.ok(!/each|per/i.test(labels), "no rate on a profile either");
  assert.equal(rows.find((r) => r.label === "Total door points")!.value, "70");
  assert.equal(rows.find((r) => r.label === "Night total")!.value, "149",
    "Evasive's published total, unmoved");
});
