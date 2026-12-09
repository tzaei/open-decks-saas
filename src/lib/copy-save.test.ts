import assert from "node:assert/strict";
import test from "node:test";

import { planCopySave } from "./copy-save.ts";

const DEFAULTS = { a: "Alpha", b: "Bravo", c: "Charlie\nline two", d: "Delta" };

test("one edited box out of many is one change, not eleven resets", () => {
  const p = planCopySave({ a: "Alpha!", b: "Bravo", c: "Charlie\r\nline two", d: "" }, DEFAULTS, new Map());
  assert.deepEqual(p.upsert, [["a", "Alpha!"]]);
  assert.deepEqual(p.reset, []);
  assert.equal(p.summary, "Saved: 1 line changed.");
});

test("clearing a box with an override puts the original back", () => {
  const p = planCopySave({ a: "", b: "Bravo" }, DEFAULTS, new Map([["a", "Old words"], ["b", "B2"]]));
  assert.deepEqual(p.reset.sort(), ["a", "b"]);
  assert.equal(p.summary, "Saved: 2 lines back to the original wording.");
});

test("saving what is already live changes nothing", () => {
  const p = planCopySave({ a: "Same", b: "Bravo" }, DEFAULTS, new Map([["a", "Same"]]));
  assert.deepEqual(p.upsert, []);
  assert.equal(p.summary, "Nothing had changed, so nothing was saved.");
});

test("unknown keys are ignored; an override equal to the original is tidied quietly", () => {
  const p = planCopySave({ zzz: "x", d: "Delta" }, DEFAULTS, new Map([["d", "Delta"]]));
  assert.deepEqual(p.upsert, []);
  assert.deepEqual(p.tidy, ["d"]);
  assert.equal(p.summary, "Nothing had changed, so nothing was saved.");
});
