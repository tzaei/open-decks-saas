import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import { semiFixtureLetters } from "./semi-final-fixture-email.ts";

const [l] = semiFixtureLetters(
  [{ stageName: "Sevz", slug: "sevz", email: "s@example.com", photoUrl: null, opponent: "WLLTECH", pairing: 5 }],
  { on: "Wednesday, October 7", checkIn: "6:30 PM", start: "7:00 PM", lastCall: "8:00 PM", finalOn: "Wednesday, October 14" },
);
const text = [l!.subject, l!.preheader, l!.banner.kicker, l!.banner.title, l!.banner.note, ...l!.paragraphs].join("\n");

test("who they are up against comes first: subject and the opening statement", () => {
  assert.match(l!.subject, /paired with WLLTECH/);
  assert.equal(l!.paragraphs[0], "# You vs WLLTECH");
  assert.match(l!.paragraphs[1]!, /pairing 5\*\* with \*\*WLLTECH/);
});

test("check in by 6:30, 8:00 is last call, and come early", () => {
  assert.match(text, /Check in by: 6:30 PM/);
  assert.match(text, /Last call: 8:00 PM/);
  assert.match(text, /\*\*8:00 PM is last call\.\*\* Anyone not checked in by then won't be able to play\./);
  assert.match(text, /as early as you can/);
  assert.match(l!.preheader, /Check in by 6:30 PM/);
});

test("the night: 24 play, top 12 live, a second set, top 6 to the Final, two sets ready", () => {
  assert.match(text, /All 24 DJs play 10 minutes each/);
  assert.match(text, /Announced live: The 12 highest scores/);
  assert.match(text, /Those 12 play another 10 minutes/);
  assert.match(text, /The top 6, on Wednesday, October 14/);
  assert.match(text, /two 10 minute sets/);
});

test("nothing about saves, eight finalists, scores or em dashes", () => {
  assert.doesNotMatch(text, /sav(e|ed|ing)|survivor|eight|top 8/i);
  assert.doesNotMatch(text, /\bpoints?\b/i);
  assert.doesNotMatch(text, /—/);
});

test("the body parses into blocks, with the times as one card", () => {
  const blocks = parseBody(l!.paragraphs.join("\n\n"));
  assert.equal(blocks[0]!.kind, "statement");
  assert.ok(blocks.filter((b) => b.kind === "facts").length >= 2);
});

test("it asks them to bring people, because the room's energy counts", () => {
  assert.match(text, /## Bring your people/);
  assert.match(text, /energy in the room counts toward your score/);
});
