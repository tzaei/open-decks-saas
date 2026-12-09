import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  VERCEL_OUTBOX_CRONS,
  checkScheduleTime,
  denverDateAndTime,
  denverFriendly,
  denverLocalToUtc,
  denverOffsetMinutes,
  formatDenver,
  nextOutboxRun,
  outboxTimesInDenver,
  parseCampaignPayload,
  sendsAround,
  splitParagraphs,
} from "./scheduled-campaign.ts";

test("winter Denver time is UTC-7", () => {
  const r = denverLocalToUtc("2026-11-12", "09:00");
  assert.deepEqual(r, { ok: true, iso: "2026-11-12T16:00:00.000Z", ambiguous: false });
});

test("summer Denver time is UTC-6", () => {
  const r = denverLocalToUtc("2027-07-04", "21:30");
  assert.deepEqual(r, { ok: true, iso: "2027-07-05T03:30:00.000Z", ambiguous: false });
});

test("either side of the March 2027 change uses the right offset", () => {
  // Clocks go forward at 2:00am on Sunday March 14, 2027.
  const before = denverLocalToUtc("2027-03-14", "01:59");
  const after = denverLocalToUtc("2027-03-14", "03:00");
  assert.equal(before.ok && before.iso, "2027-03-14T08:59:00.000Z");
  assert.equal(after.ok && after.iso, "2027-03-14T09:00:00.000Z");
});

test("the skipped spring hour is refused, not moved", () => {
  const r = denverLocalToUtc("2027-03-14", "02:30");
  assert.equal(r.ok, false);
});

test("the repeated fall hour takes the first one and says so", () => {
  // Clocks go back at 2:00am on Sunday November 7, 2027: 1:30 happens twice.
  const r = denverLocalToUtc("2027-11-07", "01:30");
  assert.deepEqual(r, { ok: true, iso: "2027-11-07T07:30:00.000Z", ambiguous: true });
});

test("the day after the November 1, 2026 change is plain MST", () => {
  const r = denverLocalToUtc("2026-11-02", "00:00");
  assert.equal(r.ok && r.iso, "2026-11-02T07:00:00.000Z");
});

test("garbage is refused", () => {
  assert.equal(denverLocalToUtc("", "09:00").ok, false);
  assert.equal(denverLocalToUtc("2026-11-12", "").ok, false);
  assert.equal(denverLocalToUtc("2026-13-01", "09:00").ok, false);
  assert.equal(denverLocalToUtc("2026-11-12", "25:00").ok, false);
});

test("offsets", () => {
  assert.equal(denverOffsetMinutes(new Date("2026-07-01T12:00:00Z")), -360);
  assert.equal(denverOffsetMinutes(new Date("2026-12-01T12:00:00Z")), -420);
});

test("formatDenver names the zone", () => {
  assert.match(formatDenver("2026-11-12T16:00:00.000Z"), /Thu, Nov 12, 2026,? 9:00\s?AM MST/);
});

test("the cron list matches vercel.json", () => {
  const cfg = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as {
    crons: { path: string; schedule: string }[];
  };
  const fromFile = cfg.crons.filter((c) => c.path === "/api/cron/outbox").map((c) => c.schedule);
  assert.deepEqual([...fromFile].sort(), [...VERCEL_OUTBOX_CRONS].sort());
});

test("next outbox run is the first tick at or after the send time", () => {
  // 9:00am MST = 16:00Z; next tick is 16:05Z (9:05am MST).
  assert.equal(
    nextOutboxRun(new Date("2026-11-12T16:00:00Z"))?.toISOString(),
    "2026-11-12T16:05:00.000Z",
  );
  // Exactly on a tick counts.
  assert.equal(
    nextOutboxRun(new Date("2026-11-12T15:05:00Z"))?.toISOString(),
    "2026-11-12T15:05:00.000Z",
  );
  // After the last tick of the UTC day rolls to the next day's first.
  assert.equal(
    nextOutboxRun(new Date("2026-11-12T23:06:00Z"))?.toISOString(),
    "2026-11-13T00:05:00.000Z",
  );
  assert.equal(nextOutboxRun(new Date(), []), null);
});

test("outbox times read in Denver clock order", () => {
  const times = outboxTimesInDenver(new Date("2026-11-12T12:00:00Z"));
  assert.equal(times.length, 24);
  assert.match(times[0]!, /^12:05\sAM$/);
  assert.match(times[23]!, /^11:05\sPM$/);
});

test("schedule time must be in the future and not absurdly far", () => {
  const now = new Date("2026-11-05T12:00:00Z");
  assert.match(checkScheduleTime("2026-11-05T11:00:00Z", now) ?? "", /passed/);
  assert.equal(checkScheduleTime("2026-11-06T12:00:00Z", now), null);
  assert.match(checkScheduleTime("2027-11-06T12:00:00Z", now) ?? "", /days away/);
  assert.match(checkScheduleTime("nope", now) ?? "", /Pick/);
});

test("paragraphs split on blank lines", () => {
  assert.deepEqual(splitParagraphs("One\r\n\r\nTwo\n  \nThree\nstill three\n\n\n"), [
    "One",
    "Two",
    "Three\nstill three",
  ]);
});

test("payloads round-trip and bad ones are refused", () => {
  const good = {
    audience: "waiting",
    audience_label: "Everyone in the hat",
    recipients: ["a@x.com"],
    subject: " Hi ",
    preheader: "",
    body: "Hello",
    cta_label: "",
    cta_url: "",
    count_at_schedule: 4,
    scheduled_by: "me@x.com",
  };
  const parsed = parseCampaignPayload(good);
  assert.equal(parsed?.subject, "Hi");
  // A group send never carries addresses; it is resolved at run time.
  assert.equal(parsed?.recipients, null);
  assert.equal(parseCampaignPayload({ ...good, subject: "" }), null);
  assert.equal(parseCampaignPayload({ ...good, body: "  " }), null);
  assert.equal(parseCampaignPayload({ ...good, audience: "custom", recipients: [] }), null);
  assert.deepEqual(parseCampaignPayload({ ...good, audience: "custom" })?.recipients, ["a@x.com"]);
  assert.equal(parseCampaignPayload(null), null);
});

test("sendsAround says the five-past tick in plain Denver time", () => {
  // Due Fri 11:30 AM MST (18:30Z) goes at the 19:05Z tick, 12:05 PM.
  const r = sendsAround("2026-11-06T18:30:00Z");
  assert.equal(r.day, "Fri, Nov 6");
  assert.match(r.time, /^12:05\sPM$/);
  assert.match(r.text, /^Fri, Nov 6, around 12:05\sPM$/);
});

test("denverDateAndTime reads back what the form would take", () => {
  assert.deepEqual(denverDateAndTime("2026-11-12T16:00:00.000Z"), ["2026-11-12", "09:00"]);
  assert.equal(denverDateAndTime("nope"), null);
});

test("denverFriendly says today, tomorrow, a weekday, or a date", () => {
  // Thu Nov 5, 6:05 AM MST.
  const now = Date.parse("2026-11-05T13:05:00Z");
  assert.equal(denverFriendly("2026-11-05T22:30:00Z", now), "today at 3:30 PM");
  assert.equal(denverFriendly("2026-11-06T19:00:00Z", now), "tomorrow at 12 PM");
  assert.equal(denverFriendly("2026-11-09T17:00:00Z", now), "on Monday at 10 AM");
  assert.equal(denverFriendly("2026-11-13T19:00:00Z", now), "on Fri, Nov 13 at 12 PM");
  // Late evening Denver is already the next UTC day; the Denver date counts.
  assert.equal(denverFriendly("2026-11-06T05:00:00Z", now), "today at 10 PM");
  assert.equal(denverFriendly("2026-11-06T07:00:00Z", now), "tomorrow at 12 AM");
  assert.equal(denverFriendly("nope", now), "");
});

test("a stored reply address is kept only when it looks like an address", () => {
  const base = { audience: "custom", recipients: ["a@example.com"], subject: "Hi", body: "Hello" };
  assert.equal(parseCampaignPayload({ ...base, reply_to: "staff@example.com" })?.reply_to, "staff@example.com");
  assert.equal(parseCampaignPayload({ ...base, reply_to: "not an address" })?.reply_to, null);
  assert.equal(parseCampaignPayload(base)?.reply_to, null);
});
