import assert from "node:assert/strict";
import test from "node:test";

import { weekBonus, NO_BONUS } from "./week-bonus.ts";

const CLOSES = "2026-08-17T15:00:00Z";
const on = { weekOf: "2026-08-12", enabled: true, amount: 250, label: "Week 2 bonus" };
const off = { ...on, enabled: false };

const dj = (id: string, votes: number, final = false) => ({
  id,
  voting_closes_at: CLOSES,
  final_votes: final ? votes : null,
  score: votes,
});

test("no bonus unless the venue turned one on", () => {
  assert.deepEqual(weekBonus(off, [dj("a", 10)], CLOSES), NO_BONUS);
  assert.deepEqual(weekBonus(null, [dj("a", 10)], CLOSES), NO_BONUS);
});

test("while the week runs the holder is provisional", () => {
  const state = weekBonus(on, [dj("a", 10), dj("b", 4)], CLOSES);
  assert.equal(state.holderId, "a");
  assert.equal(state.settled, false);
  assert.equal(state.amount, 250);
});

test("settled once every competitor in the week has closed", () => {
  const state = weekBonus(on, [dj("a", 10, true), dj("b", 4, true)], CLOSES);
  assert.equal(state.settled, true);
  assert.equal(state.holderId, "a");
});

test("a tie names nobody", () => {
  const state = weekBonus(on, [dj("a", 10, true), dj("b", 10, true)], CLOSES);
  assert.equal(state.holderId, null);
  assert.equal(state.active, true);
});

test("nobody leads on zero", () => {
  assert.equal(weekBonus(on, [dj("a", 0), dj("b", 0)], CLOSES).holderId, null);
});

test("competitors from another week never compete for it", () => {
  const other = { ...dj("x", 999), voting_closes_at: "2026-08-24T15:00:00Z" };
  const state = weekBonus(on, [dj("a", 10), other], CLOSES);
  assert.equal(state.holderId, "a");
});

test("both nights of the week compete for one bonus", () => {
  // Wednesday and Thursday share a closing time, so they share a field.
  const wed = dj("wed", 40);
  const thu = dj("thu", 55);
  assert.equal(weekBonus(on, [wed, thu], CLOSES).holderId, "thu");
});
