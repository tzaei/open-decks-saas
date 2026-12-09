import assert from "node:assert/strict";
import test from "node:test";

/**
 * The rule `upsertDj` now applies to social links.
 *
 * Absent from the form  → left alone.
 * Present and empty     → deliberately removed.
 * Present with a value  → replaced.
 *
 * The old behavior was "rebuild from the form", which with a form that
 * rendered one field deleted every other link a DJ had.
 */
function merge(
  existing: Record<string, string>,
  submitted: Record<string, string | undefined>,
  platforms: string[],
) {
  const out = { ...existing };
  for (const p of platforms) {
    if (!(p in submitted)) continue;
    const v = (submitted[p] ?? "").trim();
    if (!v) delete out[p];
    else out[p] = v;
  }
  return out;
}

const ALL = ["instagram", "soundcloud", "spotify", "youtube", "tiktok", "twitch", "website"];

test("a form with only Instagram keeps every other link", () => {
  const before = { instagram: "ig", soundcloud: "sc", spotify: "sp", website: "w" };
  const after = merge(before, { instagram: "ig2" }, ALL);
  assert.deepEqual(after, { instagram: "ig2", soundcloud: "sc", spotify: "sp", website: "w" });
});

test("clearing a box removes that one link", () => {
  const after = merge({ instagram: "ig", soundcloud: "sc" }, { soundcloud: "" }, ALL);
  assert.deepEqual(after, { instagram: "ig" });
});

test("the full form can set every platform", () => {
  const after = merge({}, {
    instagram: "ig", soundcloud: "sc", spotify: "sp",
    youtube: "yt", tiktok: "tt", twitch: "tw", website: "web",
  }, ALL);
  assert.equal(Object.keys(after).length, 7);
});

test("a DJ with no links stays empty rather than gaining blanks", () => {
  assert.deepEqual(merge({}, { instagram: "", soundcloud: "" }, ALL), {});
});
