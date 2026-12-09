import assert from "node:assert/strict";
import test from "node:test";

import { parseBody, renderBlocks } from "./email-blocks.ts";
import { hatLetter, type HatRow, type LastNight } from "./last-night-email.ts";

const NIGHT: LastNight = {
  startsAt: "2026-08-27T02:00:00+00:00", // Wed Aug 26, 8pm Denver
  doorsAt: "2026-08-27T02:00:00+00:00",
  weekLabel: "Week 4 · Open Decks",
  finalOn: "Wednesday, October 14",
  grandPrize: "$12,000",
};

const dj = (over: Partial<HatRow> = {}): HatRow => ({
  stageName: "ALTITUDE",
  email: "altitude@example.com",
  photoUrl: "https://opendecks.taverndenver.com/x.jpg",
  ...over,
});

test("the night is stated in venue time, not UTC", () => {
  // 02:00 UTC is still Wednesday evening in Denver. Getting this wrong would
  // send sixty-six people down on the Thursday.
  const body = hatLetter(dj(), NIGHT).paragraphs.join("\n");
  assert.match(body, /Wednesday, August 26/);
  assert.ok(!/August 27/.test(body));
});

test("only one prize figure is ever printed", () => {
  const everything = [
    ...hatLetter(dj(), NIGHT).paragraphs,
    hatLetter(dj(), NIGHT).subject,
  ].join("\n");
  // Must not end on the comma in "$12,000, a booked gig".
  const amounts = everything.match(/\$[\d,]*\d/g) ?? [];
  // $12,000 and the $1,000 a month that explains it. Nothing else — a second
  // total invites adding it to the first, which is how $12,000 became $32,000.
  assert.deepEqual(amounts, ["$12,000", "$1,000"]);
  assert.ok(!/\$20,000/.test(everything), "the pool figure stays out");
});

test("the extra prizes are mentioned without a number, and quietly", () => {
  const blocks = parseBody(hatLetter(dj(), NIGHT).paragraphs.join("\n\n"));
  const small = blocks.filter((b) => b.kind === "fine");
  assert.equal(small.length, 1);
  assert.match(
    small[0]!.kind === "fine" ? small[0]!.text : "",
    /other prizes go out across the season/,
  );
});

test("it says the board leads to paid work outside the competition", () => {
  const body = hatLetter(dj(), NIGHT).paragraphs.join("\n");
  assert.match(body, /paid gigs at The Warehouse and the Tavern/);
  assert.match(body, /outside OPEN DECKS/);
});

test("the paid work is offered as a possibility, never as a promise", () => {
  // Nobody is owed a booking. An entrant who reads this as guaranteed and
  // never gets one has been misled, so the hedge is pinned here rather than
  // left to survive the next edit on good intentions.
  const body = hatLetter(dj(), NIGHT).paragraphs.join("\n");
  assert.match(body, /Competitors may get/);
  assert.match(body, /not part of the prize and it is not promised to anyone/);
  assert.ok(!/Competitors get \*\*paid gigs/.test(body), "never the flat claim");
});

test("the artwork says it is the last draw, not the last night", () => {
  // There are seven Wednesdays after this one. "The last night" reads as an
  // ending the recipient is not part of.
  assert.equal(hatLetter(dj(), NIGHT).banner.title, "The last draw night");
});

test("the grand prize is one row on its own, not a list of numbers", () => {
  const blocks = parseBody(hatLetter(dj(), NIGHT).paragraphs.join("\n\n"));
  const cards = blocks.filter((b) => b.kind === "facts");
  const prize = cards.find(
    (c) => c.kind === "facts" && c.rows.some((r) => /Grand prize/.test(r.label)),
  );
  assert.ok(prize && prize.kind === "facts");
  assert.equal(prize.rows.length, 1);
});

test("a competitor with no photograph still gets the letter", () => {
  const letter = hatLetter(dj({ photoUrl: null }), NIGHT);
  assert.equal(letter.photo, null);
  assert.ok(letter.paragraphs.length > 0);
});

test("small print renders quieter than body copy", () => {
  const html = renderBlocks(parseBody("Loud.\n\n~ Quiet."));
  assert.match(html, /font-size:16px[^<]*>Loud\./);
  assert.match(html, /font-size:13\.5px[^<]*>Quiet\./);
});

test("a tilde that is not a marker is left as prose", () => {
  assert.deepEqual(parseBody("~tilde no space"), [
    { kind: "para", text: "~tilde no space" },
  ]);
});
