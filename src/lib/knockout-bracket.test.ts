import assert from "node:assert/strict";
import test from "node:test";

import {
  buildBracket,
  pairSeeds,
  seedField,
  splitNights,
  type Contender,
} from "./knockout-bracket.ts";

const make = (
  tier: Contender["tier"],
  rankInTier: number,
  tierField: number,
): Contender => ({
  id: `${tier}-${rankInTier}`,
  stageName: `${tier}${rankInTier}`,
  slug: `${tier}-${rankInTier}`,
  photoUrl: null,
  tier,
  rankInTier,
  tierField,
  figure: 100 - rankInTier,
});

/** Four from each tier, twelve in all, so pairing is even. */
const FIELD: Contender[] = [
  ...[1, 2, 3, 4].map((r) => make("challenger1", r, 4)),
  ...[1, 2, 3, 4].map((r) => make("challenger2", r, 4)),
  ...[1, 2, 3, 4].map((r) => make("direct", r, 4)),
];

test("tiers stack, they do not interleave", () => {
  const seeds = seedField(FIELD);
  assert.deepEqual(
    seeds.map((s) => s.slug),
    [
      "challenger1-1", "challenger1-2", "challenger1-3", "challenger1-4",
      "challenger2-1", "challenger2-2", "challenger2-3", "challenger2-4",
      "direct-1", "direct-2", "direct-3", "direct-4",
    ],
  );
  assert.equal(seeds[0]!.seed, 1);
  assert.equal(seeds[11]!.seed, 12);
});

test("the last of a stronger tier still outranks the best of a weaker one", () => {
  const seeds = seedField(FIELD);
  const worstOfOne = seeds.find((s) => s.slug === "challenger1-4")!;
  const bestOfTwo = seeds.find((s) => s.slug === "challenger2-1")!;
  assert.ok(worstOfOne.seed < bestOfTwo.seed);
});

test("the top seed draws the bottom seed, and it works inward", () => {
  const pairs = pairSeeds(seedField(FIELD));
  assert.equal(pairs.length, 6);
  assert.deepEqual(
    pairs.map((p) => [p.top.seed, p.bottom.seed]),
    [[1, 12], [2, 11], [3, 10], [4, 9], [5, 8], [6, 7]],
  );
});

test("an odd field refuses to pair rather than dropping somebody", () => {
  const odd = seedField(FIELD).slice(0, 11);
  assert.throws(() => pairSeeds(odd), /bye/);
});

test("nobody is left out and nobody plays twice", () => {
  const { matches } = buildBracket(FIELD);
  const slugs = matches.flatMap((m) => [m.top.slug, m.bottom.slug]);
  assert.equal(slugs.length, FIELD.length);
  assert.equal(new Set(slugs).size, FIELD.length);
});

test("the nights alternate, so neither is all the strong matches", () => {
  const { matches } = buildBracket(FIELD);
  assert.deepEqual(
    matches.map((m) => m.night),
    [1, 2, 1, 2, 1, 2],
  );
});

test("an override moves a competitor and says why", () => {
  const { matches } = buildBracket(FIELD, [
    { slug: "challenger1-1", night: 2, because: "cannot make the first night" },
  ]);
  const moved = matches.find((m) => m.top.slug === "challenger1-1")!;
  assert.equal(moved.night, 2);
  assert.match(moved.movedBecause!, /cannot make/);
});

test("moving a match pulls another back, so the nights stay level", () => {
  const before = buildBracket(FIELD).matches;
  const after = buildBracket(FIELD, [
    { slug: "challenger1-1", night: 2, because: "away" },
  ]).matches;

  const count = (ms: typeof before, n: 1 | 2) => ms.filter((m) => m.night === n).length;
  assert.equal(count(after, 1), count(before, 1));
  assert.equal(count(after, 2), count(before, 2));
});

test("an override for a night somebody is already on changes nothing", () => {
  const plain = buildBracket(FIELD).matches;
  const same = buildBracket(FIELD, [
    { slug: "challenger1-1", night: 1, because: "already here" },
  ]).matches;
  assert.deepEqual(
    same.map((m) => `${m.number}:${m.night}`),
    plain.map((m) => `${m.number}:${m.night}`),
  );
  assert.ok(!same.some((m) => m.movedBecause));
});

test("two overrides on the same night both land", () => {
  const { matches } = buildBracket(FIELD, [
    { slug: "challenger1-1", night: 2, because: "away" },
    { slug: "challenger1-3", night: 2, because: "away" },
  ]);
  assert.equal(matches.find((m) => m.top.slug === "challenger1-1")!.night, 2);
  assert.equal(matches.find((m) => m.top.slug === "challenger1-3")!.night, 2);
  // Still six matches, still everybody once.
  const slugs = matches.flatMap((m) => [m.top.slug, m.bottom.slug]);
  assert.equal(new Set(slugs).size, FIELD.length);
});

test("splitNights leaves the match numbering in seed order", () => {
  const pairs = pairSeeds(seedField(FIELD));
  const matches = splitNights(pairs, [
    { slug: "direct-4", night: 1, because: "away" },
  ]);
  assert.deepEqual(matches.map((m) => m.number), [1, 2, 3, 4, 5, 6]);
});
