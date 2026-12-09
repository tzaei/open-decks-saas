import assert from "node:assert/strict";
import test from "node:test";

import { parseBody } from "./email-blocks.ts";
import {
  roundThreeResultLetters,
  type RoundThreeOutcome,
  type RoundThreeRow,
} from "./round-three-results-email.ts";

const NIGHT = { playedOn: "Wednesday, September 30", nextOn: "Wednesday, October 7", field: 37 };

const row = (outcome: RoundThreeOutcome, extra: Partial<RoundThreeRow> = {}): RoundThreeRow => ({
  stageName: "Sevz",
  slug: "sevz",
  email: "s@example.com",
  photoUrl: null,
  outcome,
  opponent: outcome === "bye" ? null : "NME",
  matchNumber: outcome === "bye" ? null : 4,
  ...extra,
});

const all = roundThreeResultLetters(
  (["bye", "through", "saved", "out", "no_show"] as const).map((o) => row(o)),
  NIGHT,
);
const by = (o: RoundThreeOutcome) => all.find((l) => l.outcome === o)!;
const text = (o: RoundThreeOutcome) => {
  const l = by(o);
  return [l.subject, l.preheader, l.banner.kicker, l.banner.title, l.banner.note, ...l.paragraphs].join("\n");
};

test("everybody still in is required on October 7 and told the bracket is coming", () => {
  for (const o of ["bye", "through", "saved"] as const) {
    assert.match(text(o), /You are required on Wednesday, October 7/, o);
    assert.match(text(o), /The draw for October 7 will be out soon/, o);
  }
});

test("nobody still in is promised a time or an opponent for next week", () => {
  for (const o of ["bye", "through", "saved"] as const) {
    assert.doesNotMatch(text(o), /7:30|8:00|\bvs\b/i, o);
  }
});

test("the out letters say it is over and invite nobody to October 7", () => {
  for (const o of ["out", "no_show"] as const) {
    assert.match(text(o), /run/i, o);
    assert.doesNotMatch(text(o), /October 7|required/, o);
    assert.match(text(o), /last thirty-seven/, o);
  }
});

test("a bye letter never mentions an opponent", () => {
  assert.doesNotMatch(text("bye"), /against|opponent/i);
});

test("the saved letter keeps the opponent's win and points at Survivor Sets", () => {
  assert.match(text("saved"), /NME won it/);
  assert.match(text("saved"), /Survivor Sets/);
});

test("no scores, no judges and no em dashes anywhere", () => {
  for (const l of all) {
    const t = text(l.outcome);
    assert.doesNotMatch(t, /—/);
    assert.doesNotMatch(t, /judge|\bpoints?\b|\btotal\b/i);
  }
});

test("every body parses as blocks", () => {
  for (const l of all) assert.ok(parseBody(l.paragraphs.join("\n\n")).length > 0);
});
