import assert from "node:assert/strict";
import test from "node:test";

import {
  denverLocalToISO,
  denverLocalToMs,
  denverOffsetMinutes,
  formatDenver,
  hoursBetween,
  isoToDenverLocal,
  toDenverOffsetISO,
} from "./denver-time.ts";

test("winter is UTC-7, summer is UTC-6", () => {
  assert.equal(denverLocalToISO("2026-11-07T12:00"), "2026-11-07T12:00:00-07:00");
  assert.equal(denverLocalToISO("2026-07-15T20:00"), "2026-07-15T20:00:00-06:00");
  assert.equal(denverOffsetMinutes(new Date("2026-01-01T00:00:00Z")), -420);
  assert.equal(denverOffsetMinutes(new Date("2026-07-01T00:00:00Z")), -360);
});

test("round-trips through ISO and back to the same wall clock", () => {
  for (const local of ["2026-11-07T12:00", "2026-11-10T12:00", "2026-06-01T00:00", "2027-03-07T23:59"]) {
    const iso = denverLocalToISO(local)!;
    assert.equal(isoToDenverLocal(iso), local);
    assert.equal(Date.parse(iso), denverLocalToMs(local));
  }
});

test("reads a UTC instant in Denver time", () => {
  assert.equal(isoToDenverLocal("2026-11-07T19:00:00.000Z"), "2026-11-07T12:00");
  assert.equal(isoToDenverLocal("2026-08-27T02:00:00+00:00"), "2026-08-26T20:00");
  assert.equal(isoToDenverLocal("not a date"), null);
});

test("fall back (Nov 1, 2026): either side of the change has the right offset", () => {
  assert.equal(denverLocalToISO("2026-11-01T00:30"), "2026-11-01T00:30:00-06:00");
  assert.equal(denverLocalToISO("2026-11-01T03:00"), "2026-11-01T03:00:00-07:00");
});

test("fall back: the repeated 1 AM hour resolves to the first one (MDT)", () => {
  assert.equal(denverLocalToISO("2026-11-01T01:30"), "2026-11-01T01:30:00-06:00");
  assert.equal(new Date(denverLocalToMs("2026-11-01T01:30")!).toISOString(), "2026-11-01T07:30:00.000Z");
});

test("spring forward (Mar 14, 2027): either side of the change has the right offset", () => {
  assert.equal(denverLocalToISO("2027-03-14T01:30"), "2027-03-14T01:30:00-07:00");
  assert.equal(denverLocalToISO("2027-03-14T03:30"), "2027-03-14T03:30:00-06:00");
});

test("spring forward: the missing 2 AM hour moves forward into MDT", () => {
  assert.equal(denverLocalToISO("2027-03-14T02:30"), "2027-03-14T03:30:00-06:00");
});

test("a window across the fall-back change is an hour longer on the clock than it looks", () => {
  const opens = denverLocalToMs("2026-10-31T12:00")!;
  const closes = denverLocalToMs("2026-11-03T12:00")!;
  assert.equal(hoursBetween(opens, closes), 73);
});

test("toDenverOffsetISO picks the offset of the instant, not of today", () => {
  assert.equal(toDenverOffsetISO(Date.parse("2026-11-10T19:00:00Z")), "2026-11-10T12:00:00-07:00");
  assert.equal(toDenverOffsetISO(Date.parse("2026-10-10T18:00:00Z")), "2026-10-10T12:00:00-06:00");
});

test("rejects things that are not a datetime-local value", () => {
  assert.equal(denverLocalToISO(""), null);
  assert.equal(denverLocalToISO("2026-02-30T12:00"), null);
  assert.equal(denverLocalToISO("2026-11-07 12:00"), null);
  assert.equal(denverLocalToISO("2026-11-07T25:00"), null);
});

test("formats for people", () => {
  assert.equal(formatDenver("2026-11-07T12:00:00-07:00"), "Sat, Nov 7, 12:00 PM");
});
