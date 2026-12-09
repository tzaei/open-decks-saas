import assert from "node:assert/strict";
import test from "node:test";

import { bucketFor, filterToWeek, weekBuckets } from "./email-weeks.ts";

// The real calendar: Wednesdays, 8pm Denver.
const NIGHTS = [
  "2026-08-06T02:00:00Z", // Wed Aug 5
  "2026-08-13T02:00:00Z", // Wed Aug 12
  "2026-08-20T02:00:00Z", // Wed Aug 19
];

test("buckets run newest first, with a pre-season bucket last", () => {
  const b = weekBuckets(NIGHTS);
  assert.deepEqual(b.map((x) => x.key), ["w3", "w2", "w1", "pre"]);
  assert.equal(b.at(-1)!.label, "Before night one");
});

test("an instant lands in the week its night opened", () => {
  const b = weekBuckets(NIGHTS);
  // 10pm on opening night.
  assert.equal(bucketFor("2026-08-06T04:00:00Z", b)?.key, "w1");
  // The Sunday after — still week one, night two hasn't run.
  assert.equal(bucketFor("2026-08-09T18:00:00Z", b)?.key, "w1");
  // An hour after night two opens.
  assert.equal(bucketFor("2026-08-13T03:00:00Z", b)?.key, "w2");
});

test("sends before the first night get their own bucket, not week one", () => {
  const b = weekBuckets(NIGHTS);
  assert.equal(bucketFor("2026-08-01T18:00:00Z", b)?.key, "pre");
});

test("the boundary belongs to the night that just opened", () => {
  const b = weekBuckets(NIGHTS);
  assert.equal(bucketFor("2026-08-13T01:59:59Z", b)?.key, "w1");
  assert.equal(bucketFor("2026-08-13T02:00:00Z", b)?.key, "w2");
});

test("filtering keeps only that week, and `all` keeps everything", () => {
  const b = weekBuckets(NIGHTS);
  const rows = [
    { at: "2026-08-01T18:00:00Z" },
    { at: "2026-08-06T04:00:00Z" },
    { at: "2026-08-13T03:00:00Z" },
  ];
  const at = (r: { at: string }) => r.at;
  assert.equal(filterToWeek(rows, "all", b, at).length, 3);
  assert.equal(filterToWeek(rows, "w1", b, at).length, 1);
  assert.equal(filterToWeek(rows, "pre", b, at).length, 1);
});

test("no calendar means no buckets, and filtering is a no-op", () => {
  assert.deepEqual(weekBuckets([]), []);
  const rows = [{ at: "2026-08-06T04:00:00Z" }];
  assert.equal(filterToWeek(rows, "w1", [], (r) => r.at).length, 1);
});
