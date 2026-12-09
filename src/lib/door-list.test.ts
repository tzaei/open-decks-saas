import assert from "node:assert/strict";
import { test } from "node:test";

import { alphabetical, letterOf, matchesSearch } from "./door-list.ts";

const battles = [
  { id: "b1", n: 1, djs: [{ id: "1", name: "GRVF", tickets: 0 }, { id: "2", name: "bout Dat", tickets: 2 }] },
  { id: "b2", n: 2, djs: [{ id: "3", name: "Jay Nin9s", tickets: 0 }, { id: "4", name: "JBAN$", tickets: 0 }, { id: "5", name: "4Tet", tickets: 0 }] },
  { id: "b3", n: 3, djs: [{ id: "6", name: "AETHRYX", tickets: 0 }, { id: "7", name: "NSFW", tickets: 0 }] },
];

test("A to Z, ignoring capitals, numbers and symbols last", () => {
  assert.deepEqual(
    alphabetical(battles).map((d) => d.name),
    ["AETHRYX", "bout Dat", "GRVF", "Jay Nin9s", "JBAN$", "NSFW", "4Tet"],
  );
});

test("each DJ knows their battle and who they're up against", () => {
  const jay = alphabetical(battles).find((d) => d.name === "Jay Nin9s")!;
  assert.equal(jay.battle, 2);
  assert.equal(jay.vs, "JBAN$ & 4Tet");
});

test("search ignores capitals, spaces and symbols", () => {
  assert.ok(matchesSearch("Jay Nin9s", "jayn"));
  assert.ok(matchesSearch("Jay Nin9s", "nin9"));
  assert.ok(matchesSearch("JBAN$", "jban"));
  assert.ok(!matchesSearch("GRVF", "jay"));
  assert.ok(matchesSearch("anything", ""));
  assert.equal(letterOf("4Tet"), "#");
  assert.equal(letterOf("bout Dat"), "B");
});
