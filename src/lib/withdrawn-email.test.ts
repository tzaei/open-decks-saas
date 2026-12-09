import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import { withdrawnLetters, type WithdrawnNight, type WithdrawnRow } from "./withdrawn-email.ts";

const NIGHT: WithdrawnNight = { label: "Challenger Week 2", on: "Wednesday, September 9" };
const ROWS: WithdrawnRow[] = [
  { stageName: "PATCHD", slug: "patchd", email: "p@example.com", photoUrl: "https://x/p.png" },
  { stageName: "Nobody", slug: "nobody", email: null, photoUrl: null },
];

test("it says the run has ended, once and without hedging", () => {
  const body = withdrawnLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n");
  assert.ok(body.includes("your run in this competition has ended"));
  for (const hedge of ["may have", "we think", "unless", "appeal", "might still"]) {
    assert.ok(!body.toLowerCase().includes(hedge), `no hedging: "${hedge}"`);
  }
});

test("no scores and no ranking reach somebody who did not play", () => {
  const l = withdrawnLetters(ROWS, NIGHT)[0]!;
  const all = [l.subject, l.preheader, ...l.paragraphs].join(" ");
  assert.ok(!/\bjudge \d|points|of 20|\d+(st|nd|rd|th)\b/i.test(all), "nothing numeric about a set nobody played");
});

test("it names the night and the date it was played", () => {
  const body = withdrawnLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n");
  assert.ok(body.includes("Challenger Week 2"));
  assert.ok(body.includes("Wednesday, September 9"));
});

test("an address that isn't there is reported, not invented", () => {
  const [, second] = withdrawnLetters(ROWS, NIGHT);
  assert.equal(second!.to, null);
  assert.equal(second!.photo, null);
});

test("it renders as blocks the shell can lay out", () => {
  const blocks = parseBody(withdrawnLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n\n"));
  assert.ok(blocks.some((b) => b.kind === "mark"), "the two headings survive");
  assert.equal(blocks.filter((b) => b.kind === "facts").length, 0, "no score card");
});
