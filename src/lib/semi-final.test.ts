import assert from "node:assert/strict";
import test from "node:test";

import { drawSecondSet, drawSemi, topCut, type SemiEntrant } from "./semi-final.ts";

const e = (stageName: string, how: SemiEntrant["how"], total: number, byeSeed?: number): SemiEntrant => ({
  id: stageName.toLowerCase(),
  stageName,
  slug: stageName.toLowerCase(),
  photoUrl: null,
  tier: "direct",
  total,
  how,
  byeSeed,
});

const field: SemiEntrant[] = [
  e("Evasive", "bye", 104, 3),
  e("Refocuz", "bye", 111, 1),
  e("Degrees", "bye", 108, 2),
  ...Array.from({ length: 21 }, (_, i) => e(`Dj${String(i).padStart(2, "0")}`, i % 5 === 0 ? "saved" : "won", 80 + i)),
];

test("byes are seeded first in their own order, then everyone on Round Three score", () => {
  const { seeds } = drawSemi(field);
  assert.deepEqual(seeds.slice(0, 3).map((s) => s.stageName), ["Refocuz", "Degrees", "Evasive"]);
  assert.equal(seeds[3]!.stageName, "Dj20");
  assert.equal(seeds[23]!.stageName, "Dj00");
  assert.equal(seeds.length, 24);
});

test("twelve pairings, top against bottom", () => {
  const { matches } = drawSemi(field);
  assert.equal(matches.length, 12);
  assert.deepEqual([matches[0]!.top.seed, matches[0]!.bottom.seed], [1, 24]);
  assert.deepEqual([matches[11]!.top.seed, matches[11]!.bottom.seed], [12, 13]);
  const ids = matches.flatMap((m) => [m.top.id, m.bottom.id]);
  assert.equal(new Set(ids).size, 24);
});

test("an odd field refuses to draw", () => {
  assert.throws(() => drawSemi(field.slice(1)));
});

const rows = (totals: (number | null)[]) =>
  totals.map((t, i) => ({ id: `d${i}`, stageName: `D${i}`, total: t, arrived: true }));

test("the top six go through, in order", () => {
  const cut = topCut(rows([90, 100, 80, 95, 70, 99, 60, 98]));
  assert.equal(cut.problem, null);
  assert.deepEqual(cut.through, ["d1", "d5", "d7", "d3", "d0", "d2"]);
});

test("a tie across the line refuses", () => {
  const cut = topCut(rows([100, 99, 98, 97, 96, 90, 90, 50]));
  assert.deepEqual(cut.through, []);
  assert.match(cut.problem!, /Tied on 90/);
});

test("a tie inside the six is fine", () => {
  const cut = topCut(rows([100, 100, 98, 97, 96, 95, 90]));
  assert.equal(cut.problem, null);
  assert.equal(cut.through.length, 6);
});

test("an unscored competitor who was here blocks the cut; a no-show does not", () => {
  assert.match(topCut(rows([100, null, 98, 97, 96, 95, 90])).problem!, /Not scored yet: D1/);
  const withNoShow = [...rows([100, 99, 98, 97, 96, 95, 90]), { id: "x", stageName: "X", total: null, arrived: false }];
  assert.equal(topCut(withNoShow).problem, null);
});

test("the second set pairs the twelve on their first-set score, top against bottom", () => {
  const { seeds } = drawSemi(field);
  const twelve = seeds.slice(0, 12).map((s, i) => ({ ...s, firstSet: 50 + i }));
  const { matches, seeds: second } = drawSecondSet(twelve);
  assert.equal(matches.length, 6);
  // Highest first-set score is seed 1 now, whatever their old seed was.
  assert.equal(second[0]!.total, 61);
  assert.equal(second[0]!.seed, 1);
  assert.deepEqual([matches[0]!.top.total, matches[0]!.bottom.total], [61, 50]);
});

test("an odd second set refuses to pair; an even one with saves pairs", () => {
  const { seeds } = drawSemi(field);
  assert.throws(() => drawSecondSet(seeds.slice(0, 13).map((s) => ({ ...s, firstSet: 1 }))));
  assert.equal(drawSecondSet(seeds.slice(0, 14).map((s) => ({ ...s, firstSet: 1 }))).matches.length, 7);
});
