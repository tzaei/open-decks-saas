import assert from "node:assert/strict";
import test from "node:test";

import { roundThreeFixtureLetters, type FixtureNight } from "./round-three-fixture-email.ts";
import { parseBody } from "./email-blocks.ts";

const NIGHT: FixtureNight = {
  on: "Wednesday, September 30",
  doors: "8:00 PM",
  callTime: "7:30",
  cutoff: "8:00 PM",
  nextOn: "Wednesday, October 7",
  note: "WED SEP 30 · ARRIVE 7:30",
};

const letters = roundThreeFixtureLetters(
  [
    { stageName: "Enve won", slug: "enve-won", email: "e@example.com", photoUrl: null, opponent: "NME", matchNumber: 1 },
    { stageName: "NME", slug: "nme", email: null, photoUrl: null, opponent: "Enve won", matchNumber: 1 },
  ],
  NIGHT,
);

test("it names their own opponent, in the subject and the opening", () => {
  assert.match(letters[0]!.subject, /up against NME/);
  assert.match(letters[0]!.paragraphs[0]!, /against \*\*NME\*\* in match 1/);
  assert.match(letters[1]!.subject, /up against Enve won/);
});

test("nobody is told to play themselves", () => {
  for (const l of letters) assert.doesNotMatch(l.subject, new RegExp(`against ${l.stageName}$`));
});

test("be there by 7:30 is in the preview line and the body", () => {
  for (const l of letters) {
    assert.match(l.preheader, /Be there by 7:30/);
    assert.match(l.paragraphs.join("\n"), /Arrive by 7:30/);
  }
});

test("the button goes to the brackets", () => {
  assert.equal(letters[0]!.cta.label, "See the brackets");
  assert.match(letters[0]!.cta.url, /#knockouts$/);
});

test("no scores and no em dashes", () => {
  for (const l of letters) {
    const visible = [l.subject, l.preheader, l.banner.kicker, l.banner.title, l.banner.note, ...l.paragraphs].join("\n");
    assert.doesNotMatch(visible, /—/);
    assert.doesNotMatch(visible, /\bpoints?\b|\b\d{2,3}\s*pts\b/i);
  }
});

test("the body parses as blocks", () => {
  assert.ok(parseBody(letters[0]!.paragraphs.join("\n\n")).length > 0);
});

test("the 8pm check-in rule is the big statement, near the top", () => {
  const paras = letters[0]!.paragraphs;
  const i = paras.findIndex((p) => p.startsWith("# "));
  assert.equal(i, 1, "the statement comes straight after the opening line");
  assert.match(paras[i]!, /Check in by 8:00 PM to keep your spot\./);
  assert.match(letters[0]!.preheader, /check in by 8:00 PM to keep your spot/);
  // The consequence is still stated plainly, once, in the body.
  assert.match(paras.join("\n"), /\*\*We can't hold a spot past 8:00 PM\*\*, so anyone who hasn't checked in by then won't be able to play\./);
});

test("the reminder carries the same information, opened as a reminder", () => {
  const [r] = roundThreeFixtureLetters(
    [{ stageName: "Enve won", slug: "enve-won", email: "e@example.com", photoUrl: null, opponent: "NME", matchNumber: 1 }],
    NIGHT,
    { reminder: true },
  );
  const [f] = letters;
  assert.match(r!.subject, /this Wednesday: you're up against NME/);
  assert.match(r!.paragraphs[0]!, /a reminder/);
  assert.doesNotMatch(r!.subject + r!.paragraphs.join("\n"), /tomorrow/i);
  // Everything after the opening line is identical to the fixture letter.
  assert.deepEqual(r!.paragraphs.slice(1), f!.paragraphs.slice(1));
  assert.deepEqual(r!.cta, f!.cta);
});
