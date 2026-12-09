import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import { knockoutFixtureLetters } from "./knockout-fixture-email.ts";

const [l] = knockoutFixtureLetters(
  [{ stageName: "tldr", slug: "tldr", email: "t@example.com", photoUrl: null, opponent: "Degrees", matchNumber: 1 }],
  {
    name: "Knockout Round of 16",
    on: "Wednesday, October 14",
    arrive: "7:30 PM",
    start: "8:00 PM",
    setLength: "20 minutes",
    winnersBecome: "last 8",
    nextOn: "Wednesday, October 21",
  },
);
const text = [l!.subject, l!.preheader, l!.banner.kicker, l!.banner.title, l!.banner.note, ...l!.paragraphs].join("\n");

test("their opponent comes first, in the subject and the opening statement", () => {
  assert.match(l!.subject, /you vs Degrees/);
  assert.equal(l!.paragraphs[0], "# You vs Degrees");
  assert.match(l!.paragraphs[1]!, /match 1\*\* against \*\*Degrees/);
});

test("be there by 7:30, starts at 8, 20 minutes on the decks", () => {
  assert.match(text, /Be there by: 7:30 PM/);
  assert.match(text, /Starts: 8:00 PM/);
  assert.match(text, /Your set: 20 minutes/);
  assert.match(text, /20 minutes on the decks/);
  assert.match(l!.preheader, /Be there by 7:30 PM/);
});

test("winning sends them to October 21", () => {
  assert.match(text, /Win and you're in the last 8/);
  assert.match(text, /Wednesday, October 21/);
});

test("no scores, judges, saves, apologies or em dashes", () => {
  assert.doesNotMatch(text, /—/);
  assert.doesNotMatch(text, /judge|\bpoints?\b|sav(e|ed)|sorry/i);
});

test("the body parses as blocks", () => {
  assert.ok(parseBody(l!.paragraphs.join("\n\n")).length > 0);
});
