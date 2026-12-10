import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import type { KnockoutSide } from "./knockout-email.ts";
import * as __knockout_email from "./knockout-email.ts";
const { knockoutLetter, lettersForMatch } = branded(__knockout_email);

const DA_RA: KnockoutSide = {
  stageName: "DA RA",
  slug: "da-ra",
  email: "dara@example.com",
  photoUrl: "https://opendecks.taverndenver.com/djs/da-ra/photo/press-v5@480",
  seed: 1,
};

const RY: KnockoutSide = {
  stageName: "Ry",
  slug: "ry",
  email: null,
  photoUrl: null,
  seed: 62,
};

const NIGHT = {
  on: "Wednesday, September 16",
  note: "SEP 16 · DOORS 8 PM",
  doors: "8:00 PM",
  callTime: "7:30 PM",
  nextRoundOn: "Wednesday, September 30",
  field: 62,
};

test("the subject names the opponent, because that is the news", () => {
  const letter = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY });
  assert.equal(letter.subject, "DA RA, you are drawn against Ry");
  assert.match(letter.preheader, /September 16/);
});

test("the night, the set length and both seeds are all in the card", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  for (const line of [
    "Your night: Wednesday, September 16",
    "Doors: 8:00 PM",
    "Be there by: 7:30 PM",
    "Your set: 10 minutes",
    "Your seed: 1",
    "Their seed: 62",
  ]) {
    assert.ok(body.includes(line), `missing "${line}"`);
  }
});

test("the call time is asked for, and the reason is given", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  assert.ok(/\*\*Be in the building by 7:30 PM\*\*/.test(body), "the ask is bolded");
  assert.ok(body.includes("Be there by: 7:30 PM"), "and it is in the card too");
  assert.ok(/fitting a lot of DJs/.test(body), "and it says why");
  assert.ok(/\*\*ten minutes prepared\*\*/.test(body), "come ready to play");
});

test("the letter says where the seeding came from, both routes in", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  assert.ok(/score they ended that night with/.test(body), "a challenger finisher is told it was their score");
  assert.ok(/votes they earned across the OPEN DECKS weeks/.test(body), "a direct entry is told it was votes");
  assert.ok(/works inward from both ends/.test(body), "and how the pairing works");
});

test("the seeding is never described as a verdict on anybody", () => {
  // Written from the last seed's side: they read this too.
  const body = knockoutLetter({
    ...NIGHT,
    dj: { ...RY, email: "ry@example.com" },
    opponent: DA_RA,
  }).paragraphs.join("\n");

  for (const bruise of [/softest/i, /strongest/i, /weakest/i, /of 62/, /last/i, /bottom seed/i]) {
    assert.ok(!bruise.test(body), `nothing that reads as a ranking: ${bruise}`);
  }
  assert.ok(/counts for exactly zero once the music starts/.test(body));
  assert.ok(/same ten minutes/.test(body), "both sides get the same night");
});

test("checking in is asked for, and the cost of not doing it is stated", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  assert.ok(/\*\*Check in with us as soon as you arrive\.\*\*/.test(body), "the ask is bolded");
  assert.ok(/assume you are not in the room/.test(body), "and what follows if they do not");
});

test("ten minutes is stated in the body as well as the card", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  assert.ok(/\*\*ten minutes\*\*/i.test(body), "the set length is said in words too");
});

test("both outcomes are spelled out, and the next night is named", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  assert.ok(body.includes("Wednesday, September 30"), "the next round is dated");
  assert.ok(/comes to an end/.test(body), "losing is said plainly");
});

test("with no next night set, the letter still says winning goes through", () => {
  const body = knockoutLetter({
    ...NIGHT,
    nextRoundOn: null,
    dj: DA_RA,
    opponent: RY,
  }).paragraphs.join("\n");
  assert.ok(/through to the next round/.test(body));
  assert.ok(!/\*\*null\*\*/.test(body), "no placeholder leaks into the copy");
});

test("no count of judges reaches a competitor", () => {
  const body = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n");
  assert.ok(!/three judges/i.test(body));
  assert.ok(!/\bthree\b/i.test(body), "no number of judges at all");
});

test("no em dashes in anything a competitor reads", () => {
  const letter = knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY });
  const read = [letter.subject, letter.preheader, ...letter.paragraphs].join(" ");
  assert.ok(!read.includes("—"), "house voice: no em dashes");
});

test("a match produces one letter each way, each addressed to its own DJ", () => {
  const [first, second] = lettersForMatch(DA_RA, RY, NIGHT);
  assert.equal(first!.stageName, "DA RA");
  assert.match(first!.subject, /against Ry/);
  assert.equal(second!.stageName, "Ry");
  assert.match(second!.subject, /against DA RA/);
  // The one with no address is reported as such rather than invented.
  assert.equal(second!.to, null);
  assert.equal(second!.photo, null);
});

test("it renders as blocks the email shell can lay out", () => {
  const blocks = parseBody(
    knockoutLetter({ ...NIGHT, dj: DA_RA, opponent: RY }).paragraphs.join("\n\n"),
  );
  assert.equal(
    blocks.filter((b) => b.kind === "facts").length,
    1,
    "one card holding the fixture",
  );
  assert.equal(
    blocks.filter((b) => b.kind === "heading").length,
    5,
    "where your seed came from, how it is decided, what happens after, get there by, bring your people",
  );
  assert.ok(blocks.some((b) => b.kind === "mark"), "the divider survives");
});
