import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { renderableWith } from "./poster-text.ts";

/**
 * The posters drop any character the fonts "can't draw", judged by
 * metrics.json. It once listed plain ASCII only, so MOTHRĀ lost its Ā on
 * every social post. These pin it: rebuild metrics.json with
 * scripts/font-metrics.py whenever a font changes.
 */
const metrics = JSON.parse(readFileSync(new URL("../assets/fonts/metrics.json", import.meta.url), "utf8")) as Record<
  string,
  { widths: Record<string, number> }
>;
const anyFace = (ch: string) => Object.values(metrics).some((m) => m.widths[ch] !== undefined);
const keep = (t: string) => renderableWith(t.normalize("NFC"), anyFace);

test("accented names survive on posters", () => {
  for (const name of ["MOTHRĀ", "Beyoncé", "Søren", "Zoë", "NIÑO", "Łukasz", "Ševčík", "Ðaniel", "Müller", "François"]) {
    assert.equal(keep(name), name, name);
  }
});

test("an accent typed separately joins its letter", () => {
  assert.equal(keep("MOTHRĀ"), "MOTHRĀ");
});

test("emoji still drop, as before", () => {
  assert.equal(keep("DJ 🔥 Nova"), "DJ Nova");
});

test("the main poster fonts cover all of Latin-1 and Latin Extended-A", () => {
  for (const face of ["neon", "display", "mono"]) {
    const w = metrics[face]!.widths;
    const missing = [];
    for (let cp = 0xc0; cp <= 0x17f; cp++) if (cp !== 0xd7 && cp !== 0xf7 && w[String.fromCodePoint(cp)] === undefined) missing.push(String.fromCodePoint(cp));
    // The neon font lacks a handful (ĳ-style ligatures, long s, ŉ); the rest must be there.
    assert.ok(missing.length <= 6, `${face} is missing ${missing.join("")}`);
  }
});
