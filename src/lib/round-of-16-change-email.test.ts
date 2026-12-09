import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import { roundOf16ChangeLetters, type ChangeKind } from "./round-of-16-change-email.ts";

const letters = roundOf16ChangeLetters([
  { kind: "new_opponent", stageName: "tldr", slug: "tldr", email: "a@x.com", photoUrl: null, opponent: "DA RA", previousOpponent: "Degrees", matchNumber: 1, playoffWith: [] },
  { kind: "brought_back", stageName: "Bender", slug: "bender", email: "b@x.com", photoUrl: null, opponent: "The Kid Frankie", previousOpponent: null, matchNumber: 6, playoffWith: [] },
  { kind: "excused", stageName: "Degrees", slug: "degrees", email: "c@x.com", photoUrl: null, opponent: null, previousOpponent: null, matchNumber: null, playoffWith: ["DJ JT", "KAIZEN"] },
]);
const text = (k: ChangeKind) => {
  const l = letters.find((x) => x.kind === k)!;
  return [l.subject, l.preheader, l.banner.kicker, l.banner.title, l.banner.note, ...l.paragraphs].join("\n");
};

test("a new opponent is named first, with who changed and why", () => {
  assert.match(text("new_opponent"), /# You vs DA RA/);
  assert.match(text("new_opponent"), /Degrees is excused for a prior booking/);
  assert.match(text("new_opponent"), /now up against \*\*DA RA/);
});

test("Bender is told he is back, tonight, against whom", () => {
  assert.match(text("brought_back"), /# You're back in/);
  assert.match(text("brought_back"), /saved\*\* into the Round of 16/);
  assert.match(text("brought_back"), /against \*\*The Kid Frankie/);
});

test("the excused are still in and told about the October 21 play-off", () => {
  assert.match(text("excused"), /excused from tonight's Round of 16 for your prior booking/);
  assert.match(text("excused"), /still in/);
  assert.match(text("excused"), /play-off between you, DJ JT and KAIZEN/);
  assert.match(text("excused"), /last place in the final eight/);
});

test("tonight's letters carry 7:30, 8:00 and 20 minutes", () => {
  for (const k of ["new_opponent", "brought_back"] as const) {
    assert.match(text(k), /Be there by: 7:30 PM/);
    assert.match(text(k), /Starts: 8:00 PM/);
    assert.match(text(k), /20 minutes/);
  }
});

test("no weddings, scores, judges, apologies, match numbers or em dashes", () => {
  for (const k of ["new_opponent", "brought_back", "excused"] as const) {
    assert.doesNotMatch(text(k), /match \d|seed \d/i);
    assert.doesNotMatch(text(k), /wedding|—|sorry|judge|\bpoints?\b/i);
  }
});

test("every body parses as blocks", () => {
  for (const l of letters) assert.ok(parseBody(l.paragraphs.join("\n\n")).length > 0);
});
