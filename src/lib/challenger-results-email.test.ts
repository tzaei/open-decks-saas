import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import type { ChallengerScore } from "./challenger-results-email.ts";
import * as __challenger_results_email from "./challenger-results-email.ts";
const { challengerResultLetters, placeLabel, rankNight } = branded(__challenger_results_email);

const s = (
  stageName: string,
  judge1: number,
  judge2: number,
  judge3: number,
  crowd: number,
  guests: number,
): ChallengerScore => ({
  stageName,
  slug: stageName.toLowerCase().replace(/\W+/g, "-"),
  email: `${stageName}@x.com`,
  photoUrl: null,
  judge1,
  judge2,
  judge3,
  crowd,
  guests,
});

/** The real Challenger Week 1 top of the board, plus the tie on 102. */
const FIELD = [
  s("DA RA", 27, 17, 23, 8, 60),
  s("Mastermash", 16, 19, 17, 9, 50),
  s("Evasive", 21, 26, 24, 8, 35),
  s("Null.exe", 26, 22, 20, 8, 13),
  s("Dj Willie Will", 18, 16, 20, 8, 20),
];

const NIGHT = { label: "Challenger Week 1", secondNightOn: "Wednesday, September 9" };

test("the totals match what the board published", () => {
  const ranked = rankNight(FIELD);
  const byName = new Map(ranked.map((r) => [r.stageName, r]));
  assert.equal(byName.get("DA RA")!.judged, 75, "27+17+23 plus a crowd mark of 8");
  assert.equal(byName.get("DA RA")!.doorPoints, 120, "60 guests at 2 each");
  assert.equal(byName.get("DA RA")!.total, 195);
  assert.equal(byName.get("Evasive")!.total, 149);
});

test("equal totals share a place and the next one skips", () => {
  const ranked = rankNight(FIELD);
  const tied = ranked.filter((r) => r.total === 102);
  assert.equal(tied.length, 2, "Null.exe and Dj Willie Will both on 102");
  assert.deepEqual(tied.map((r) => r.place), [4, 4]);
  assert.ok(tied.every((r) => r.tied));
  assert.equal(placeLabel(tied[0]!, 5), "tied 4th of 5");
});

test("only a clear first place is told they won", () => {
  const [top, second] = challengerResultLetters(FIELD, NIGHT);
  assert.match(top!.subject, /you won Challenger Week 1/);
  assert.match(second!.subject, /here is your Challenger Week 1 score/);
  // Nineteen of twenty did not win, and their letter opens on the score
  // rather than the position — a placing in the first line reads as a
  // rejection notice. The number itself is in the artwork above it.
  assert.equal(second!.banner.title, `${second!.paragraphs.join(" ").match(/\*\*(\d+) points\*\*/)![1]} points`);
  assert.ok(!second!.paragraphs.some((p) => p.startsWith("# ")), "no heading repeating the banner");
});

test("every number that decided the night is in the letter", () => {
  const daRa = challengerResultLetters(FIELD, NIGHT)[0]!;
  const body = daRa.paragraphs.join("\n");
  for (const line of [
    "Judge 1: 27",
    "Judge 2: 17",
    "Judge 3: 23",
    "Crowd, judged (out of 10): 8",
    "Judges total: 75",
    "Total door points: 120",
    "Night total: 195",
  ]) {
    assert.ok(body.includes(line), `missing "${line}"`);
  }
});

test("the two halves of the score are two cards, not one", () => {
  const blocks = parseBody(
    challengerResultLetters(FIELD, NIGHT)[0]!.paragraphs.join("\n\n"),
  );
  const cards = blocks.filter((b) => b.kind === "facts");
  assert.equal(cards.length, 2, "what the judges gave, then what the door gave");
});

test("it points at the full board and promises the bracket", () => {
  const letter = challengerResultLetters(FIELD, NIGHT)[1]!;
  assert.equal(letter.cta.url, "https://opendecks.taverndenver.com/#challenger");
  const body = letter.paragraphs.join("\n");
  assert.match(body, /Wednesday, September 9/);
  assert.match(body, /you will get an email with your place in it/i);
  assert.match(body, /Nothing is decided until then/);
});

test("no head count and no rate reaches a competitor", () => {
  // Five of the twenty had a guest count that could not be a whole number of
  // people at any rate, so the figure stays internal and only the points it
  // produced are published. Every total is unaffected.
  const body = challengerResultLetters(FIELD, NIGHT)[0]!.paragraphs.join("\n");
  assert.ok(!/Guests at the door/.test(body));
  assert.ok(!/\b2 each\b/.test(body));
  assert.match(body, /Total door points: 120/);
  assert.match(body, /Night total: 195/);
});

test("a competitor nobody scored reads as unscored, never as zero", () => {
  const blank = { ...s("Ghost", 0, 0, 0, 0, 0), judge1: null, judge2: null, judge3: null, crowd: null, guests: null };
  const body = challengerResultLetters([blank], NIGHT)[0]!.paragraphs.join("\n");
  assert.match(body, /Judge 1: not scored/);
  assert.ok(!/Judge 1: 0\b/.test(body));
});
