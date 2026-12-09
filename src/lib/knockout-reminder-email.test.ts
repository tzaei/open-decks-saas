import assert from "node:assert/strict";
import test from "node:test";

import {
  knockoutReminderLetters,
  type KnockoutReminderNight,
  type KnockoutReminderRow,
} from "./knockout-reminder-email.ts";
import { parseBody } from "./email-blocks.ts";

const NIGHT: KnockoutReminderNight = {
  label: "Knockout Round Two",
  on: "Wednesday, September 23",
  note: "SEP 23 · ARRIVE 7:30",
  doors: "8:00 PM",
  callTime: "7:30",
  field: 32,
  nextRoundOn: "Wednesday, September 30",
};

const ROWS: KnockoutReminderRow[] = [
  {
    stageName: "Mastermash",
    slug: "mastermash",
    email: "mastermash@example.com",
    photoUrl: "https://opendecks.taverndenver.com/djs/mastermash/photo/p1@480",
    opponent: "Groundscore",
    matchNumber: 2,
  },
  {
    stageName: "Groundscore",
    slug: "groundscore",
    email: null,
    photoUrl: null,
    opponent: "Mastermash",
    matchNumber: 2,
  },
];

test("every competitor gets a letter, addressed or not", () => {
  const letters = knockoutReminderLetters(ROWS, NIGHT);
  assert.equal(letters.length, 2);
  assert.equal(letters[1]!.to, null);
  assert.ok(letters[1]!.subject.length > 0);
});

test("the letter names their own opponent and match", () => {
  const [letter] = knockoutReminderLetters(ROWS, NIGHT);
  const body = letter!.paragraphs.join("\n");
  assert.match(body, /Groundscore/);
  assert.match(body, /match 2/);
});

test("nobody is told to play themselves", () => {
  for (const letter of knockoutReminderLetters(ROWS, NIGHT)) {
    const opening = letter.paragraphs[0]!;
    const mine = new RegExp(`against \\*\\*${letter.stageName}\\*\\*`);
    assert.doesNotMatch(opening, mine);
  }
});

test("the check-in instruction is in every letter", () => {
  // The whole reason this letter exists. Six were called absent last time.
  for (const letter of knockoutReminderLetters(ROWS, NIGHT)) {
    assert.match(letter.paragraphs.join("\n"), /check in/i);
  }
});

test("the call time is in the subject, not buried", () => {
  for (const letter of knockoutReminderLetters(ROWS, NIGHT)) {
    assert.match(letter.subject, /7:30/);
  }
});

test("both outcomes of the night are stated", () => {
  const body = knockoutReminderLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n");
  assert.match(body, /Wednesday, September 30/);
  assert.match(body, /run ends tonight/i);
});

test("a missing opponent does not leave a hole in the sentence", () => {
  const [letter] = knockoutReminderLetters(
    [{ ...ROWS[0]!, opponent: null, matchNumber: null }],
    NIGHT,
  );
  const body = letter!.paragraphs.join("\n");
  assert.doesNotMatch(body, /\bnull\b|undefined|\s{2,}/);
  assert.doesNotMatch(letter!.preheader, /\bnull\b|undefined/);
});

test("no em dashes anywhere a reader can see one", () => {
  for (const letter of knockoutReminderLetters(ROWS, NIGHT)) {
    const visible = [
      letter.subject,
      letter.preheader,
      letter.cta.label,
      letter.banner.kicker,
      letter.banner.title,
      letter.banner.note,
      ...letter.paragraphs,
    ].join("\n");
    assert.doesNotMatch(visible, /—/);
  }
});

test("the body parses as blocks", () => {
  for (const letter of knockoutReminderLetters(ROWS, NIGHT)) {
    assert.ok(parseBody(letter.paragraphs.join("\n\n")).length > 0);
  }
});
