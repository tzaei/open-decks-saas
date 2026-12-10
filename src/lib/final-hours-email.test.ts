import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import type { StandingRow } from "./final-hours-email.ts";
import * as __final_hours_email from "./final-hours-email.ts";
const { finalHoursLetters, hoursLeft, placeLabel } = branded(__final_hours_email);

const WEEK = { label: "Week 3", closesAt: "2026-08-24T15:00:00+00:00" };
/** Sunday 9pm Denver — twelve hours out. */
const NOW = Date.parse("2026-08-24T03:00:00+00:00");

const row = (stageName: string, votes: number): StandingRow => ({
  stageName,
  slug: stageName.toLowerCase(),
  email: `${stageName.toLowerCase()}@example.com`,
  votes,
  doorVotes: 0,
  doorGuests: 0,
  photoUrl: null,
});

const FIELD: StandingRow[] = [
  row("Altitude", 300),
  row("Refocuz", 200),
  row("Patchd", 200),
  row("Nme", 10),
];

test("the clock is counted at send time, not written into the wording", () => {
  assert.equal(hoursLeft(WEEK.closesAt, NOW), 12);
  // A tick that lands three hours late says three hours less, rather than
  // insisting on the number the job was armed for.
  assert.equal(hoursLeft(WEEK.closesAt, NOW + 3 * 3_600_000), 9);
  assert.equal(hoursLeft(WEEK.closesAt, Date.parse("2026-08-25T00:00:00Z")), 0);
});

test("shared counts share a position", () => {
  const letters = finalHoursLetters(FIELD, WEEK, NOW);
  assert.deepEqual(
    letters.map((l) => `${l.stageName} ${l.place}`),
    [
      "Altitude 1st of 4",
      "Patchd tied 2nd of 4",
      "Refocuz tied 2nd of 4",
      "Nme 4th of 4",
    ],
  );
  assert.equal(placeLabel(3, 17, false), "3rd of 17");
  assert.equal(placeLabel(3, 17, true), "tied 3rd of 17");
});

test("no vote count reaches the recipient, anywhere", () => {
  // The whole point: a competitor who knows the gap can organize a push to
  // close it, which is the behavior the vote rules exist to stop.
  for (const letter of finalHoursLetters(FIELD, WEEK, NOW)) {
    const everything = [
      letter.subject,
      letter.preheader,
      letter.banner.kicker,
      letter.banner.title,
      letter.banner.note,
      ...letter.paragraphs,
    ].join("\n");
    for (const count of ["300", "200", "10 votes"]) {
      assert.ok(
        !everything.includes(count),
        `"${count}" leaked into ${letter.stageName}'s letter`,
      );
    }
  }
});

test("it promises the numbers at the close, and says why not before", () => {
  const body = finalHoursLetters(FIELD, WEEK, NOW)[0]!.paragraphs.join("\n");
  assert.match(body, /final count goes out with the results/i);
  assert.match(body, /not publishing vote counts while the window is open/i);
});

test("the leader is told something different from everyone else", () => {
  const letters = finalHoursLetters(FIELD, WEEK, NOW);
  const first = letters[0]!.paragraphs.join("\n");
  const last = letters[letters.length - 1]!.paragraphs.join("\n");
  assert.match(first, /top of the week/i);
  assert.ok(!/top of the week/i.test(last));
});

test("the subject leads with the clock and the placing", () => {
  const [top] = finalHoursLetters(FIELD, WEEK, NOW);
  assert.equal(top!.subject, "12 hours left, Altitude. You're 1st of 4.");
  assert.ok(!/[—–]/.test(top!.subject), "no em dash in the subject");
});

test("the facts come out as one card", () => {
  const blocks = parseBody(
    finalHoursLetters(FIELD, WEEK, NOW)[0]!.paragraphs.join("\n\n"),
  );
  const cards = blocks.filter((b) => b.kind === "facts");
  assert.equal(cards.length, 1);
  assert.deepEqual(
    cards[0]!.kind === "facts" ? cards[0]!.rows.map((r) => r.label) : [],
    ["Right now you are", "Voting closes", "Time left"],
  );
});

test("one hour left is an hour, not hours", () => {
  const letters = finalHoursLetters(
    FIELD,
    WEEK,
    Date.parse("2026-08-24T14:00:00Z"),
  );
  assert.match(letters[0]!.paragraphs.join("\n"), /1 hour\b/);
});

test("it links each competitor to their own page", () => {
  for (const letter of finalHoursLetters(FIELD, WEEK, NOW)) {
    assert.equal(
      letter.cta.url,
      `https://opendecks.taverndenver.com/djs/${letter.slug}`,
    );
  }
});
