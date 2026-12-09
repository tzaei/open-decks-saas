import assert from "node:assert/strict";
import test from "node:test";

import { applyOp, applyOps, touched, type DraftState } from "./knockout-draft.ts";

const dj = (id: string, seed: number) => ({ id, name: id.toUpperCase(), seed });
const base = (): DraftState => ({
  battles: [
    { id: "b1", eventId: "n1", position: 1, tickets: 2, djs: [dj("a", 1), dj("b", 20)] },
    { id: "b2", eventId: "n1", position: 2, tickets: 1, djs: [dj("c", 5), dj("d", 30)] },
    { id: "b3", eventId: "n2", position: 1, tickets: 0, djs: [dj("e", 7), dj("f", 8), dj("g", 9)] },
  ],
  waiting: [{ id: "w", name: "W", seed: 40, note: null }, { id: "x", name: "X", seed: 41, note: null }],
  byes: [],
});
const names = (s: DraftState, id: string) => s.battles.find((b) => b.id === id)?.djs.map((d) => d.id);

test("swap trades two DJs, each keeping their seed", () => {
  const r = applyOp(base(), { kind: "swap", a: "b", b: "c" });
  assert.ok(r.ok);
  assert.deepEqual(names(r.state, "b1"), ["a", "c"]);
  assert.deepEqual(names(r.state, "b2"), ["b", "d"]);
  assert.equal(r.state.battles[1]!.djs[0]!.seed, 20);
});

test("two no-shows: their opponents battle in the first battle, the second goes", () => {
  const r = applyOp(base(), { kind: "pairOut", out1: "b", out2: "d" });
  assert.ok(r.ok);
  assert.deepEqual(names(r.state, "b1"), ["a", "c"]);
  assert.equal(r.state.battles.find((b) => b.id === "b1")!.tickets, 3);
  assert.equal(names(r.state, "b2"), undefined);
});

test("waiting list: opponent through, both wait, or out", () => {
  const through = applyOp(base(), { kind: "hold", dj: "b", mode: "through" });
  assert.ok(through.ok);
  assert.deepEqual(through.state.byes.map((x) => [x.battleId, x.dj.id]), [["b1", "a"]]);
  assert.ok(through.state.waiting.some((w) => w.id === "b"));
  const both = applyOp(base(), { kind: "hold", dj: "b", mode: "hold" });
  assert.ok(both.ok);
  assert.deepEqual(both.state.waiting.map((w) => w.id).sort(), ["a", "b", "w", "x"]);
  assert.equal(both.state.byes.length, 0);
  const out = applyOp(base(), { kind: "out", dj: "b" });
  assert.ok(out.ok);
  assert.ok(!out.state.waiting.some((w) => w.id === "b"));
  assert.deepEqual(out.state.byes.map((x) => x.dj.id), ["a"]);
  const three = applyOp(base(), { kind: "hold", dj: "f", mode: null });
  assert.ok(three.ok);
  assert.deepEqual(names(three.state, "b3"), ["e", "g"]);
});

test("waiting DJs: join, a new battle, or a straight-through DJ", () => {
  const join = applyOp(base(), { kind: "join", dj: "w", battleId: "b2" });
  assert.ok(join.ok);
  assert.deepEqual(names(join.state, "b2"), ["c", "d", "w"]);
  const pair = applyOp(base(), { kind: "newBattle", dj: "x", other: "w", eventId: "n1", tempId: "new-1" });
  assert.ok(pair.ok);
  assert.deepEqual(names(pair.state, "new-1"), ["w", "x"]);
  assert.equal(pair.state.battles.find((b) => b.id === "new-1")!.position, 3);
  const steps = applyOps(base(), [
    { kind: "hold", dj: "b", mode: "through" },
    { kind: "bye", dj: "w", battleId: "b1" },
  ]);
  assert.deepEqual(steps.problems, []);
  assert.deepEqual(names(steps.state, "b1"), ["a", "w"]);
});

test("a step that no longer fits is reported, the rest still apply", () => {
  const r = applyOps(base(), [
    { kind: "swap", a: "b", b: "zz" },
    { kind: "swap", a: "a", b: "c" },
  ]);
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0]!.index, 0);
  assert.deepEqual(names(r.state, "b1"), ["c", "b"]);
});

test("touched lists everyone a step moves", () => {
  assert.deepEqual(touched({ kind: "pairOut", out1: "b", out2: "d" }, base()).sort(), ["a", "b", "c", "d"]);
  assert.deepEqual(touched({ kind: "join", dj: "w", battleId: "b2" }, base()).sort(), ["c", "d", "w"]);
});

test("a waiting DJ marked out leaves the waiting list", () => {
  const state = {
    battles: [],
    waiting: [{ id: "w1", name: "W1", seed: 7, note: null }, { id: "w2", name: "W2", seed: 9, note: null }],
    byes: [],
  };
  const r = applyOps(state, [{ kind: "drop", dj: "w1" }]);
  assert.deepEqual(r.state.waiting.map((w) => w.id), ["w2"]);
  assert.equal(r.problems.length, 0);
  // Twice: the second no longer fits.
  assert.equal(applyOps(state, [{ kind: "drop", dj: "w1" }, { kind: "drop", dj: "w1" }]).problems.length, 1);
});
