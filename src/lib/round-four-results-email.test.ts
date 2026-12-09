import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import { roundFourResultLetters, type RoundFourOutcome } from "./round-four-results-email.ts";

const all = roundFourResultLetters(
  (["through", "saved", "out"] as const).map((outcome) => ({
    stageName: "Sevz",
    slug: "sevz",
    email: "s@example.com",
    photoUrl: null,
    outcome,
    opponent: "WLLTECH",
  })),
);
const text = (o: RoundFourOutcome) => {
  const l = all.find((x) => x.outcome === o)!;
  return [l.subject, l.preheader, l.banner.kicker, l.banner.title, l.banner.note, ...l.paragraphs].join("\n");
};

test("everybody still in gets the new schedule and is required on October 14", () => {
  for (const o of ["through", "saved"] as const) {
    assert.match(text(o), /Oct 14: Sixteen become eight/, o);
    assert.match(text(o), /Oct 21: Eight become four/, o);
    assert.match(text(o), /Oct 28: The Final Remix, 10 PM to 2 AM/, o);
    assert.match(text(o), /full room of up to 1,000 people/, o);
    assert.match(text(o), /required on Wednesday, October 14/, o);
    assert.match(text(o), /More information, including who you are up against and your set length, will go out in a few days\./, o);
  }
});

test("the out letter thanks them and asks nothing of them on October 14", () => {
  assert.match(text("out"), /Thank you, genuinely/);
  assert.doesNotMatch(text("out"), /required|October 14/);
});

test("the saved letter keeps the opponent's win", () => {
  assert.match(text("saved"), /WLLTECH won it/);
});

test("no scores, no judges, no apology, no 'over 1,000', no em dashes", () => {
  for (const o of ["through", "saved", "out"] as const) {
    const t = text(o);
    assert.doesNotMatch(t, /—/);
    assert.doesNotMatch(t, /judge|\bpoints?\b|\btotal\b/i);
    assert.doesNotMatch(t, /sorry|apolog/i);
    assert.doesNotMatch(t, /over 1,000/);
  }
});

test("every body parses as blocks", () => {
  for (const l of all) assert.ok(parseBody(l.paragraphs.join("\n\n")).length > 0);
});
