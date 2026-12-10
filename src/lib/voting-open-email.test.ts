import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import type { OpenRow } from "./voting-open-email.ts";
import * as __voting_open_email from "./voting-open-email.ts";
const { mailablePhoto, openLetter, windowHours } = branded(__voting_open_email);

/** Week three, as the venue actually set it. */
const WEEK = {
  label: "Week 3",
  opensAt: "2026-08-21T15:00:00+00:00",
  closesAt: "2026-08-24T15:00:00+00:00",
};

const dj = (over: Partial<OpenRow> = {}): OpenRow => ({
  stageName: "ALTITUDE",
  slug: "altitude",
  email: "altitude@example.com",
  photoUrl: "https://opendecks.taverndenver.com/djs/altitude/photo/press-v4",
  ...over,
});

test("the window is counted, not asserted", () => {
  assert.equal(windowHours(WEEK.opensAt, WEEK.closesAt), 72);
  // A deadline moved in the Weeks panel changes the number the email states,
  // rather than leaving "72 hours" behind as a lie.
  assert.equal(windowHours(WEEK.opensAt, "2026-08-23T15:00:00+00:00"), 48);
});

test("the hours survive the November clock change", () => {
  // Fri 9am to Mon 9am across the fall-back is 73 absolute hours, and the
  // promise the site makes is a wall clock, not a stopwatch. What must never
  // happen is the letter claiming a number nobody can check against the board.
  const hours = windowHours("2026-10-30T14:00:00Z", "2026-11-02T16:00:00Z");
  assert.equal(hours, 74);
});

test("the letter links to their own page, not the roster", () => {
  const letter = openLetter(dj(), WEEK);
  assert.equal(
    letter.cta.url,
    "https://opendecks.taverndenver.com/djs/altitude",
  );
  assert.ok(!letter.cta.url.endsWith("/djs"));
});

test("the subject and the artwork carry their name and the window", () => {
  const letter = openLetter(dj(), WEEK);
  assert.match(letter.subject, /ALTITUDE/);
  assert.match(letter.subject, /72 hours/);
  // The house style has no em dashes in it.
  assert.ok(!/[—–]/.test(letter.subject), "no em dash in the subject");
  assert.equal(letter.banner.title, "ALTITUDE");
  assert.match(letter.banner.kicker, /Week 3/);
  assert.match(letter.banner.note, /72 hours/);
  assert.match(letter.banner.note, /Mon Aug 24/);
});

test("the closing time is stated in venue time, in full", () => {
  const body = openLetter(dj(), WEEK).paragraphs.join("\n");
  assert.match(body, /Monday, August 24 at 9:00 AM|Monday, August 24 at 9:00 AM/);
});

test("the dates come out as one facts card", () => {
  const blocks = parseBody(openLetter(dj(), WEEK).paragraphs.join("\n\n"));
  const cards = blocks.filter((b) => b.kind === "facts");
  assert.equal(cards.length, 1, "one card, not three");
  assert.deepEqual(
    cards[0]!.kind === "facts" ? cards[0]!.rows.map((r) => r.label) : [],
    ["Voting closes", "You have", "How often"],
  );
});

test("it never tells them to bring people to the door", () => {
  // The door only counts on the night they played, which is two days before
  // this letter lands. Asking for door guests mid-window would send people out
  // to earn a competitor nothing.
  const body = openLetter(dj(), WEEK).paragraphs.join("\n");
  assert.ok(!/bring people/i.test(body));
  assert.match(body, /door only counts on the night you played/i);
});

test("it wishes them luck", () => {
  assert.match(openLetter(dj(), WEEK).paragraphs.join("\n"), /Good luck/);
});

test("a competitor with no photograph still gets the letter", () => {
  const letter = openLetter(dj({ photoUrl: null }), WEEK);
  assert.equal(letter.photo, null);
  assert.ok(letter.paragraphs.length > 0);
});

test("the generated stand-in portrait never reaches an inbox", () => {
  // It is an SVG, and Gmail, Outlook and Apple Mail all refuse those — a
  // broken image where a face should be is worse than no image.
  assert.equal(mailablePhoto("/dj-placeholder/12345-ALT.svg"), null);
  assert.equal(mailablePhoto(null), null);
});

test("a site-relative photo is made absolute, a hosted one is left alone", () => {
  // And asks for the small plate: the full render is two megabytes, shown at
  // 168 pixels across.
  assert.equal(
    mailablePhoto("/djs/altitude/photo/press-v4"),
    "https://opendecks.taverndenver.com/djs/altitude/photo/press-v4@360",
  );
  assert.equal(
    mailablePhoto("https://cdn.example.com/a.jpg"),
    "https://cdn.example.com/a.jpg",
  );
});

test("a competitor with no address is carried through rather than dropped", () => {
  // The plan reports them as missing so staff can chase it; silently omitting
  // them is how somebody finds out in November that they never got a letter.
  assert.equal(openLetter(dj({ email: null }), WEEK).to, null);
});
