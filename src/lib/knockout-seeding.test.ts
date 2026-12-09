import assert from "node:assert/strict";
import test from "node:test";

import { afterMoveBattle, afterMoveDj, afterSwapBattles, afterSwapDjs, pairingSum, seedingWarnings, type SeedBattle } from "./knockout-seeding.ts";

// 24 DJs seeded 1 v 24, 2 v 23 … 12 v 13 (every pair adds up to 25), dealt
// over two nights so the top seeds are shared out.
const dj = (s: number) => ({ id: `d${s}`, name: `DJ${s}`, seed: s });
const field: SeedBattle[] = Array.from({ length: 12 }, (_, i) => ({
  id: `b${i + 1}`,
  eventId: i % 2 === 0 ? "n1" : "n2",
  djs: [dj(i + 1), dj(24 - i)],
}));
const nights = [
  { id: "n1", label: "Night 1" },
  { id: "n2", label: "Night 2" },
];

test("the seeded pairing sum is top + bottom", () => {
  assert.equal(pairingSum(field), 25);
});

test("swapping two DJs with close seeds raises nothing", () => {
  const after = afterSwapDjs(field, "d10", "d11");
  assert.deepEqual(seedingWarnings(field, after, ["b10", "b11"], nights), []);
});

test("swapping a top seed with a middle seed warns both battles are lopsided", () => {
  const after = afterSwapDjs(field, "d1", "d12");
  const w = seedingWarnings(field, after, ["b1", "b12"], nights);
  assert.ok(w.some((x) => /DJ12 \(#12\) would face DJ24 \(#24\)/.test(x)), w.join("\n"));
  assert.ok(w.some((x) => /DJ1 \(#1\) would face DJ13 \(#13\).*harder/.test(x)), w.join("\n"));
});

test("a top seed in a three-way is called out", () => {
  const three: SeedBattle[] = [...field.slice(0, 11), { id: "b12", eventId: "n2", djs: [dj(12), dj(13), dj(25)] }];
  const after = afterMoveDj(afterSwapDjs(three, "d25", "d2"), "d25", "b1");
  const w = seedingWarnings(three, after, ["b1", "b2", "b12"], nights);
  assert.ok(w.some((x) => /DJ2 \(#2\).*three-way/.test(x)), w.join("\n"));
});

test("swapping battles that puts the top seeds on one night warns about the spread", () => {
  // b2 (#2 v #23, night 2) and b3 (#3 v #22, night 1) trade nights: no change in spread.
  assert.deepEqual(seedingWarnings(field, afterSwapBattles(field, "b2", "b3"), ["b2", "b3"], nights), []);
  // b2 (#2) and b11 (#11 v #14, night 1): night 1 gains a top-8 seed, night 2 loses one.
  const w = seedingWarnings(field, afterSwapBattles(field, "b2", "b11"), ["b2", "b11"], nights);
  assert.ok(w.some((x) => /Night 1 would have \d+ of the top 8 seeds/.test(x)), w.join("\n"));
});

test("moving a battle without a trade says the nights are uneven", () => {
  const w = seedingWarnings(field, afterMoveBattle(field, "b12", "n1"), ["b12"], nights);
  assert.ok(w.some((x) => /same number of battles/.test(x)), w.join("\n"));
});

test("rescheduling a DJ into a later battle: a filler keeps their old battle going", async () => {
  const { afterReschedule } = await import("./knockout-seeding.ts");
  const three: SeedBattle[] = [...field.slice(0, 11), { id: "b12", eventId: "n2", djs: [dj(12), dj(13), dj(25)] }];
  const after = afterReschedule(three, "d5", "b2", "d25");
  assert.deepEqual(after.find((b) => b.id === "b5")!.djs.map((d) => d.seed), [25, 20]);
  assert.deepEqual(after.find((b) => b.id === "b2")!.djs.map((d) => d.seed), [2, 23, 5]);
  assert.deepEqual(after.find((b) => b.id === "b12")!.djs.map((d) => d.seed), [12, 13]);
  const w = seedingWarnings(three, after, ["b5", "b2", "b12"], nights);
  assert.ok(w.some((x) => /DJ5 \(#5\).*three-way/.test(x)), w.join("\n"));
});

test("rescheduling with a walkover leaves the opponent on their own", async () => {
  const { afterReschedule } = await import("./knockout-seeding.ts");
  const after = afterReschedule(field, "d5", "b2", null);
  assert.deepEqual(after.find((b) => b.id === "b5")!.djs.map((d) => d.seed), [20]);
});
