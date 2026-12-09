import { test } from "node:test";
import assert from "node:assert/strict";

import {
  nightSeason,
  photoSeason,
  seasonDateBounds,
  seasonFromParam,
  seasonLink,
  seasonOfDate,
  seasonOfTerms,
  voterActivity,
  voterInSeason,
} from "./seasons.ts";

test("Season 1 agreements are 1.3 and earlier", () => {
  for (const v of ["1.0", "1.1", "1.2", "1.3", null, undefined, ""]) {
    assert.equal(seasonOfTerms(v), 1, String(v));
  }
});

test("Season 2 starts at 1.4", () => {
  for (const v of ["1.4", "1.5", "1.10", "2.0"]) assert.equal(seasonOfTerms(v), 2, v);
});

test("the season param defaults to the current season", () => {
  assert.equal(seasonFromParam(undefined, 2), 2);
  assert.equal(seasonFromParam("", 2), 2);
  assert.equal(seasonFromParam("1", 2), 1);
  assert.equal(seasonFromParam("2", 2), 2);
  assert.equal(seasonFromParam(["1", "2"], 2), 1);
  for (const bad of ["0", "3", "-1", "1.5", "abc", " 1"]) assert.equal(seasonFromParam(bad, 2), 2, bad);
});

test("a date before the season's first entry is the season before", () => {
  const since = "2026-10-20T18:00:00Z";
  assert.equal(seasonOfDate("2026-10-20T18:00:00Z", since, 2), 2);
  assert.equal(seasonOfDate("2026-11-01T00:00:00Z", since, 2), 2);
  assert.equal(seasonOfDate("2026-10-20T17:59:59Z", since, 2), 1);
  assert.equal(seasonOfDate("2026-08-01T00:00:00Z", since, 2), 1);
});

test("with no season start yet, everything is the current season", () => {
  assert.equal(seasonOfDate("2026-08-01T00:00:00Z", null, 2), 2);
  assert.equal(seasonOfDate(null, "2026-10-20T18:00:00Z", 2), 2);
});

test("date bounds match seasonOfDate", () => {
  const since = "2026-10-20T18:00:00Z";
  assert.deepEqual(seasonDateBounds(2, since, 2), { from: since });
  assert.deepEqual(seasonDateBounds(1, since, 2), { before: since });
  assert.deepEqual(seasonDateBounds(2, null, 2), {});
  assert.deepEqual(seasonDateBounds(1, null, 2), { empty: true });
});

test("an assigned photo goes with its DJ, an unassigned one by upload date", () => {
  const since = "2026-10-20T18:00:00Z";
  assert.equal(photoSeason({ assignedDjSeason: 1, uploadedAt: "2026-11-01T00:00:00Z" }, since, 2), 1);
  assert.equal(photoSeason({ assignedDjSeason: 2, uploadedAt: "2026-08-01T00:00:00Z" }, since, 2), 2);
  assert.equal(photoSeason({ assignedDjSeason: null, uploadedAt: "2026-08-01T00:00:00Z" }, since, 2), 1);
  assert.equal(photoSeason({ assignedDjSeason: null, uploadedAt: "2026-11-01T00:00:00Z" }, since, 2), 2);
});

test("a night uses its own season, else its date", () => {
  const since = "2026-10-20T18:00:00Z";
  assert.equal(nightSeason({ season: 2, starts_at: "2026-08-01T02:00:00Z" }, since, 2), 2);
  assert.equal(nightSeason({ season: null, starts_at: "2026-08-01T02:00:00Z" }, since, 2), 1);
  assert.equal(nightSeason({ starts_at: "2026-10-22T02:00:00Z" }, since, 2), 2);
});

test("votes count toward the season of the DJ they were for", () => {
  const djSeason = new Map([["s1dj", 1], ["s2dj", 2]]);
  const activity = voterActivity(
    [
      { voter_id: "a", dj_id: "s1dj", created_at: "2026-08-01T00:00:00Z" },
      { voter_id: "a", dj_id: "s1dj", created_at: "2026-08-02T00:00:00Z" },
      { voter_id: "a", dj_id: "s2dj", created_at: "2026-11-01T00:00:00Z" },
      { voter_id: "b", dj_id: "s2dj", created_at: "2026-11-02T00:00:00Z" },
      { voter_id: "c", dj_id: "gone", created_at: "2026-11-02T00:00:00Z" },
    ],
    djSeason,
  );
  assert.deepEqual(activity.get("a")?.get(1), { votes: 2, last: "2026-08-02T00:00:00Z" });
  assert.deepEqual(activity.get("a")?.get(2), { votes: 1, last: "2026-11-01T00:00:00Z" });
  assert.equal(activity.get("b")?.has(1), false);
  assert.equal(activity.has("c"), false);
});

test("a voter is listed in each season they voted in, or by join date if they never voted", () => {
  const since = "2026-10-20T18:00:00Z";
  const djSeason = new Map([["s1dj", 1], ["s2dj", 2]]);
  const activity = voterActivity(
    [
      { voter_id: "both", dj_id: "s1dj", created_at: "2026-08-01T00:00:00Z" },
      { voter_id: "both", dj_id: "s2dj", created_at: "2026-11-01T00:00:00Z" },
      { voter_id: "old", dj_id: "s1dj", created_at: "2026-08-01T00:00:00Z" },
    ],
    djSeason,
  );
  const v = (id: string, created_at = "2026-08-01T00:00:00Z") => ({ id, created_at });
  assert.equal(voterInSeason(v("both"), activity, 1, since, 2), true);
  assert.equal(voterInSeason(v("both"), activity, 2, since, 2), true);
  assert.equal(voterInSeason(v("old"), activity, 2, since, 2), false);
  // Joined in Season 1, never voted, so Season 1 only.
  assert.equal(voterInSeason(v("idle"), activity, 1, since, 2), true);
  assert.equal(voterInSeason(v("idle"), activity, 2, since, 2), false);
  // Joined in Season 2, never voted.
  assert.equal(voterInSeason(v("new", "2026-11-03T00:00:00Z"), activity, 2, since, 2), true);
  // Joined in Season 1 but only ever voted in Season 2: Season 2 only.
  const late = voterActivity([{ voter_id: "late", dj_id: "s2dj", created_at: "2026-11-01T00:00:00Z" }], djSeason);
  assert.equal(voterInSeason(v("late"), late, 1, since, 2), false);
  assert.equal(voterInSeason(v("late"), late, 2, since, 2), true);
});

test("switch links: the current season is the bare path, others carry ?season=", () => {
  assert.equal(seasonLink("/admin/photos", 2, 2), "/admin/photos");
  assert.equal(seasonLink("/admin/photos", 1, 2), "/admin/photos?season=1");
  // Other filters ride along; empty ones are dropped.
  assert.equal(
    seasonLink("/admin/votes", 1, 2, { range: "all", week: "3", dj: null, show: undefined }),
    "/admin/votes?range=all&week=3&season=1",
  );
  assert.equal(seasonLink("/admin/votes", 2, 2, { range: "today", show: "flagged" }), "/admin/votes?range=today&show=flagged");
  // Round trip: what a link says is what the page reads.
  for (const s of [1, 2]) {
    const url = new URL(seasonLink("/admin/voters", s, 2), "https://x.test");
    assert.equal(seasonFromParam(url.searchParams.get("season") ?? undefined, 2), s);
  }
});
