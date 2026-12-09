import assert from "node:assert/strict";
import test from "node:test";

import { S2_BOARD_MAX, s2Sample } from "./post-s2-content.ts";

const inputs = {
  dj: { name: "Mastermash", photo: null },
  djs: Array.from({ length: 11 }, (_, i) => ({ name: `DJ ${i + 1}`, photo: null })),
  prize: "6-Month Residency",
  season: "Season 2",
  url: "opendecks.taverndenver.com",
};
const templates = ["dj", "standings", "vote", "prize", "night"] as const;
const sizes = ["feed", "square", "story"] as const;

/** Every word a poster prints, whatever its layout. */
function words(p: ReturnType<typeof s2Sample>): string {
  if (p.layout === "dj") return [p.script, p.name, p.button].join(" ");
  if (p.layout === "board") return [p.script, p.title, p.line, ...p.djs.map((d) => d.name)].join(" ");
  return [p.script, ...p.blocks.map((b) => b.text)].join(" ");
}

test("no Season 2 post mentions voting, a date, or a clock time beyond the doors", () => {
  for (const t of templates) {
    for (const size of sizes) {
      const text = words(s2Sample(t, size, inputs)).toUpperCase();
      assert.ok(!/VOT/.test(text), `${t}/${size} mentions voting: ${text}`);
      assert.ok(!/\b(MON|TUE|THU|FRI|SAT|SUN)\b/.test(text), `${t}/${size} names a day: ${text}`);
      assert.ok(!/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/.test(text), `${t}/${size} names a month`);
    }
  }
});

test("the DJ post carries the name and the site address in the pill", () => {
  const p = s2Sample("dj", "feed", inputs);
  assert.equal(p.layout, "dj");
  if (p.layout !== "dj") return;
  assert.equal(p.name, "Mastermash");
  assert.equal(p.button, "OPENDECKS.TAVERNDENVER.COM");
  assert.equal(p.script, "Season 2");
});

test("the board holds at most eight and falls back to the prize when empty", () => {
  const full = s2Sample("standings", "feed", inputs);
  assert.equal(full.layout, "board");
  if (full.layout === "board") assert.equal(full.djs.length, S2_BOARD_MAX);

  const empty = s2Sample("standings", "feed", { ...inputs, djs: [] });
  assert.equal(empty.layout, "sign");
  assert.match(words(empty), /Grand prize/);
});

test("the prize post prints the prize staff set", () => {
  const p = s2Sample("prize", "story", { ...inputs, prize: "A Year Of Wednesdays" });
  assert.match(words(p), /A Year Of Wednesdays/);
  assert.match(words(p), /Enter the draw/);
});
