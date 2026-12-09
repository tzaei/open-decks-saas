import assert from "node:assert/strict";
import test from "node:test";

import {
  knockoutResultLetters,
  outcomeFor,
  totalFor,
  type KnockoutNightCopy,
  type KnockoutScore,
} from "./knockout-results-email.ts";
import { parseBody } from "./email-blocks.ts";

const NIGHT: KnockoutNightCopy = {
  label: "Knockout Round One",
  playedOn: "Wednesday, September 16",
  otherHalfOn: "Wednesday, September 23",
  nextRoundOn: "Wednesday, September 30",
};

const base: KnockoutScore = {
  stageName: "Someone",
  slug: "someone",
  email: "someone@example.com",
  photoUrl: null,
  judge1: 20,
  judge2: 20,
  judge3: 20,
  crowd: null,
  advanced: false,
  saved: false,
  arrived: true,
  opponent: "Rival",
  matchNumber: 7,
};

const row = (over: Partial<KnockoutScore>): KnockoutScore => ({ ...base, ...over });

const lettersFor = (rows: KnockoutScore[]) => knockoutResultLetters(rows, NIGHT);
const only = (over: Partial<KnockoutScore>) => lettersFor([row(over)])[0]!;

test("the four outcomes are told apart", () => {
  assert.equal(outcomeFor(row({ advanced: true })), "through");
  assert.equal(outcomeFor(row({ advanced: false })), "out");
  assert.equal(
    outcomeFor(
      row({ advanced: false, arrived: false, judge1: null, judge2: null, judge3: null }),
    ),
    "no_show",
  );
  assert.equal(outcomeFor(row({ advanced: false, saved: true })), "saved");
});

test("a save outranks the match result it followed", () => {
  // They lost. The panel put them through. The letter must not read as a loss.
  const letter = only({ advanced: false, saved: true });
  assert.equal(letter.outcome, "saved");
  assert.match(letter.subject, /second chance/i);
});

test("somebody who played badly is not treated as a no-show", () => {
  // Zero points but they were in the room, so they get their score and a
  // thank-you rather than a letter about not turning up.
  const letter = only({
    arrived: true,
    judge1: 0,
    judge2: 0,
    judge3: 0,
    advanced: false,
  });
  assert.equal(letter.outcome, "out");
  assert.doesNotMatch(letter.paragraphs.join("\n"), /did not check in/i);
});

test("the no-show letter says what happened without a lecture", () => {
  const letter = only({
    arrived: false,
    judge1: null,
    judge2: null,
    judge3: null,
    advanced: false,
  });
  assert.equal(letter.outcome, "no_show");
  assert.match(letter.paragraphs.join("\n"), /did not check in/i);
});

test("no letter quotes a scoreline at anybody", () => {
  /*
   * A head to head is decided by who went through, not by a margin. Printing
   * judge marks under "your run ends here" starts an argument about
   * arithmetic instead of saying the thing the letter is for.
   */
  const all = lettersFor([
    row({ advanced: true }),
    row({ advanced: false }),
    row({ advanced: false, saved: true }),
    row({ arrived: false, judge1: null, judge2: null, judge3: null }),
  ]);
  for (const letter of all) {
    const visible = [
      letter.subject,
      letter.preheader,
      letter.banner.title,
      letter.banner.note,
      ...letter.paragraphs,
    ].join("\n");
    assert.doesNotMatch(visible, /Judge \d|Night total|\bpoints\b/i, letter.outcome);
  }
});

test("winners and the saved are both told which night they must attend", () => {
  for (const over of [{ advanced: true }, { advanced: false, saved: true }]) {
    const body = only(over).paragraphs.join("\n");
    assert.match(body, /Wednesday, September 23/);
    assert.match(body, /you are not required/i);
    assert.match(body, /required on Wednesday, September 30/i);
  }
});

test("the two still-in letters say the same thing about the next two Wednesdays", () => {
  // They will compare notes. Two versions of "do I need to be there" is how
  // somebody misses a night.
  // Just the attendance block. What follows it is each letter's own close.
  const pull = (body: string) =>
    body.slice(
      body.indexOf("## Next Wednesday is not yours"),
      body.indexOf("## The bracket"),
    );
  const won = pull(only({ advanced: true }).paragraphs.join("\n"));
  assert.ok(won.length > 0);
  assert.equal(won, pull(only({ advanced: false, saved: true }).paragraphs.join("\n")));
});

test("an eliminated competitor is never told to come back and play", () => {
  const body = only({ advanced: false }).paragraphs.join("\n");
  assert.match(body, /ends here/i);
  assert.doesNotMatch(body, /required on/i);
  assert.doesNotMatch(body, /September 30/);
});

test("the score survives on the staff summary, which no competitor sees", () => {
  // Staff still need to scan the batch against the bracket.
  assert.equal(only({ advanced: false }).summary, "Out · 60");
});

test("no em dashes anywhere a reader can see one", () => {
  const all = lettersFor([
    row({ advanced: true }),
    row({ advanced: false }),
    row({ advanced: false, saved: true }),
    row({ arrived: false, judge1: null, judge2: null, judge3: null }),
  ]);
  for (const letter of all) {
    const visible = [
      letter.subject,
      letter.preheader,
      letter.summary,
      letter.cta.label,
      letter.banner.kicker,
      letter.banner.title,
      letter.banner.note,
      ...letter.paragraphs,
    ].join("\n");
    assert.doesNotMatch(visible, /—/, `em dash in ${letter.outcome} letter`);
  }
});

test("every letter's body parses as blocks", () => {
  const all = lettersFor([
    row({ advanced: true }),
    row({ advanced: false }),
    row({ advanced: false, saved: true }),
    row({ arrived: false, judge1: null, judge2: null, judge3: null }),
  ]);
  for (const letter of all) {
    assert.ok(parseBody(letter.paragraphs.join("\n\n")).length > 0);
  }
});

test("a competitor with no address still gets a letter built", () => {
  const letter = only({ email: null });
  assert.equal(letter.to, null);
  assert.ok(letter.subject.length > 0);
});

test("totals ignore the marks that were never entered", () => {
  assert.equal(totalFor(row({ judge3: null, crowd: 8 })), 48);
});

test("the opponent is named without being blamed", () => {
  const letter = only({ advanced: false, opponent: "Rival" });
  assert.match(letter.paragraphs.join("\n"), /Rival took the match/);
});

test("a missing opponent does not leave a hole in the sentence", () => {
  for (const over of [
    { advanced: false, opponent: null },
    { advanced: false, saved: true, opponent: null },
    { arrived: false, opponent: null, judge1: null, judge2: null, judge3: null },
  ]) {
    const body = only(over).paragraphs.join("\n");
    assert.doesNotMatch(body, /\bnull\b|undefined|\s{2,}/);
  }
});

test("no letter offers anybody their photographs", () => {
  // The venue is not sending photographs out, so nothing may imply it will.
  const all = lettersFor([
    row({ advanced: true }),
    row({ advanced: false }),
    row({ advanced: false, saved: true }),
    row({ arrived: false, judge1: null, judge2: null, judge3: null }),
  ]);
  for (const letter of all) {
    const visible = [letter.subject, letter.preheader, ...letter.paragraphs].join("\n");
    assert.doesNotMatch(visible, /photograph|photos?\b/i, letter.outcome);
  }
});

test("on the second night nobody is sent back to a Wednesday already played", () => {
  const second = knockoutResultLetters([row({ advanced: true }), row({ advanced: false, saved: true })], {
    ...NIGHT,
    label: "Knockout Round Two",
    playedOn: "Wednesday, September 23",
    otherHalfOn: null,
  });
  for (const letter of second) {
    const body = letter.paragraphs.join("\n");
    assert.doesNotMatch(body, /Next Wednesday is not yours/);
    assert.doesNotMatch(body, /September 16/);
    assert.match(body, /required on Wednesday, September 30/i);
    assert.match(body, /More details for next Wednesday will be coming out shortly/);
    assert.doesNotMatch(body, /\bnull\b|undefined/);
  }
});
