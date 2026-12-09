import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import { roundResultLetters, type RoundOutcome } from "./round-results-email.ts";

const all = roundResultLetters(
  (["through", "saved", "out"] as const).map((outcome) => ({
    stageName: "TY", slug: "ty", email: "t@x.com", photoUrl: null, outcome, opponent: "ViaLOBO",
  })),
  { name: "Knockout Round of 16", playedOn: "Wednesday, October 14", nextOn: "Wednesday, October 21", reached: "last sixteen" },
);
const text = (o: RoundOutcome) => {
  const l = all.find((x) => x.outcome === o)!;
  return [l.subject, l.preheader, l.banner.kicker, l.banner.title, l.banner.note, ...l.paragraphs].join("\n");
};

test("through and saved are required on October 21, with more information in a few days", () => {
  for (const o of ["through", "saved"] as const) {
    assert.match(text(o), /required on Wednesday, October 21/, o);
    assert.match(text(o), /More information will go out in a few days\./, o);
  }
});

test("the saved letter keeps the opponent's win", () => {
  assert.match(text("saved"), /ViaLOBO won it/);
});

test("the out letter thanks them and asks nothing of them on October 21", () => {
  assert.match(text("out"), /Thank you, genuinely/);
  assert.match(text("out"), /last sixteen/);
  assert.doesNotMatch(text("out"), /required|October 21/);
});

test("no scores, judges, apologies or em dashes", () => {
  for (const o of ["through", "saved", "out"] as const) {
    assert.doesNotMatch(text(o), /—|sorry|judge|\bpoints?\b|\btotal\b/i);
  }
});

test("every body parses as blocks", () => {
  for (const l of all) assert.ok(parseBody(l.paragraphs.join("\n\n")).length > 0);
});
