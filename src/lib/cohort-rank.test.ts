import assert from "node:assert/strict";
import test from "node:test";

import { cohortPlaces } from "./cohort-rank.ts";

const W1 = "2026-08-09T06:00:00Z";
const W2 = "2026-08-16T06:00:00Z";

test("a competitor is ranked only against their own night", () => {
  // Week two's leader has fewer votes than week one's field. Ranked globally
  // they would sit 4th in a contest they were never in.
  const places = cohortPlaces([
    { id: "a", voting_closes_at: W1, final_votes: 454 },
    { id: "b", voting_closes_at: W1, final_votes: 449 },
    { id: "c", voting_closes_at: W1, final_votes: 188 },
    { id: "d", voting_closes_at: W2, score: 40 },
    { id: "e", voting_closes_at: W2, score: 12 },
  ]);
  assert.equal(places.get("d")!.rank, 1);
  assert.equal(places.get("d")!.field, 2);
  assert.equal(places.get("d")!.week, 2);
  assert.equal(places.get("a")!.rank, 1);
  assert.equal(places.get("a")!.field, 3);
  assert.equal(places.get("a")!.week, 1);
});

test("a night is closed only when every competitor on it has finished", () => {
  const mixed = cohortPlaces([
    { id: "a", voting_closes_at: W1, final_votes: 10 },
    { id: "b", voting_closes_at: W1, final_votes: null, score: 4 },
  ]);
  assert.equal(mixed.get("a")!.closed, false);

  const done = cohortPlaces([
    { id: "a", voting_closes_at: W1, final_votes: 10 },
    { id: "b", voting_closes_at: W1, final_votes: 4 },
  ]);
  assert.equal(done.get("a")!.closed, true);
});

test("ties share a position and the next one skips", () => {
  const places = cohortPlaces([
    { id: "a", voting_closes_at: W1, final_votes: 10 },
    { id: "b", voting_closes_at: W1, final_votes: 10 },
    { id: "c", voting_closes_at: W1, final_votes: 3 },
  ]);
  assert.equal(places.get("a")!.rank, 1);
  assert.equal(places.get("b")!.rank, 1);
  assert.equal(places.get("c")!.rank, 3);
});

test("a competitor with no window yet has no place", () => {
  const places = cohortPlaces([{ id: "a", voting_closes_at: null, score: 99 }]);
  assert.equal(places.has("a"), false);
});

test("week numbers follow the calendar, not the vote counts", () => {
  const places = cohortPlaces([
    { id: "late", voting_closes_at: W2, score: 900 },
    { id: "early", voting_closes_at: W1, final_votes: 1 },
  ]);
  assert.equal(places.get("early")!.week, 1);
  assert.equal(places.get("late")!.week, 2);
});
