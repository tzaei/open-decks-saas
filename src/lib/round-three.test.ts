import assert from "node:assert/strict";
import test from "node:test";

import { drawRoundThree, rankEntrants, type RoundThreeEntrant } from "./round-three.ts";

const dj = (stageName: string, total: number): RoundThreeEntrant => ({
  id: stageName,
  stageName,
  slug: stageName.toLowerCase(),
  photoUrl: null,
  tier: "direct",
  total,
  night: 1,
  how: "won",
});

// 37, as the real field: totals descending with no ties.
const field = Array.from({ length: 37 }, (_, i) => dj(`DJ${String(i + 1).padStart(2, "0")}`, 200 - i));

test("the top three get byes and do not appear in any match", () => {
  const draw = drawRoundThree(field);
  assert.deepEqual(draw.byes.map((s) => s.seed), [1, 2, 3]);
  const playing = draw.matches.flatMap((m) => [m.top.seed, m.bottom.seed]);
  for (const b of [1, 2, 3]) assert.ok(!playing.includes(b));
});

test("4 plays 37, 5 plays 36, and inward to 20 against 21", () => {
  const draw = drawRoundThree(field);
  assert.equal(draw.matches.length, 17);
  assert.deepEqual([draw.matches[0]!.top.seed, draw.matches[0]!.bottom.seed], [4, 37]);
  assert.deepEqual([draw.matches[1]!.top.seed, draw.matches[1]!.bottom.seed], [5, 36]);
  const last = draw.matches.at(-1)!;
  assert.deepEqual([last.top.seed, last.bottom.seed], [20, 21]);
  for (const m of draw.matches) assert.equal(m.top.seed + m.bottom.seed, 41);
});

test("everybody not on a bye plays exactly once", () => {
  const draw = drawRoundThree(field);
  const ids = draw.matches.flatMap((m) => [m.top.id, m.bottom.id]);
  assert.equal(ids.length, 34);
  assert.equal(new Set(ids).size, 34);
});

test("equal totals are broken alphabetically", () => {
  const ranked = rankEntrants([dj("Zed", 80), dj("alpha", 80), dj("Mid", 90)]);
  assert.deepEqual(ranked.map((r) => r.stageName), ["Mid", "alpha", "Zed"]);
});

test("an unpairable field refuses rather than leaving someone out", () => {
  assert.throws(() => drawRoundThree(field, 4), /cannot be paired/);
});
