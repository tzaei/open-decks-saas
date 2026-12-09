import assert from "node:assert/strict";
import test from "node:test";

/**
 * The rule `nextDrawNight` applies: the earliest lottery night still ahead.
 * Read from the calendar at send time, never written into the copy — a date
 * typed into a template is right for a week and wrong forever after.
 */
const NIGHTS = [
  "2026-08-19T02:00:00Z", // Wed Aug 19, 8pm MT
  "2026-08-21T02:00:00Z", // Thu Aug 20, 8pm MT
  "2026-08-27T02:00:00Z", // Wed Aug 26, 8pm MT
  "2026-08-28T02:00:00Z", // Thu Aug 27, 8pm MT
];
const nextDraw = (now: string) =>
  NIGHTS.filter((n) => new Date(n).getTime() > new Date(now).getTime()).sort()[0] ?? null;

const denver = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-US", {
        timeZone: "America/Denver",
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    : null;

test("signing up before a night names that night", () => {
  assert.equal(denver(nextDraw("2026-08-19T20:00:00Z")), "Thursday, August 20");
});

test("signing up during a show names the next one, not the one happening", () => {
  // 9pm Wednesday: tonight's draw has already happened.
  assert.equal(denver(nextDraw("2026-08-20T03:00:00Z")), "Thursday, August 20");
});

test("it moves on by itself as the season goes", () => {
  assert.equal(denver(nextDraw("2026-08-21T06:00:00Z")), "Wednesday, August 26");
  assert.equal(denver(nextDraw("2026-08-27T06:00:00Z")), "Thursday, August 27");
});

test("after the last night there is nothing to name", () => {
  assert.equal(nextDraw("2026-09-01T00:00:00Z"), null);
});
