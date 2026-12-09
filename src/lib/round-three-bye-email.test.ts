import assert from "node:assert/strict";
import test from "node:test";

import { byeLetters, type ByeNight } from "./round-three-bye-email.ts";
import { parseBody } from "./email-blocks.ts";

const NIGHT: ByeNight = {
  skipOn: "Wednesday, September 30",
  nextOn: "Wednesday, October 7",
  playing: 34,
};
const [letter] = byeLetters(
  [{ stageName: "REFOCUZ", slug: "refocuz", email: "r@example.com", photoUrl: null }],
  NIGHT,
);
const body = letter!.paragraphs.join("\n");

test("it says plainly they are not required on the skipped night", () => {
  assert.match(body, /not required on Wednesday, September 30/);
});

test("it invites them to come and support anyway", () => {
  assert.match(body, /love you there anyway/i);
});

test("it names the night they are required", () => {
  assert.match(body, /required on Wednesday, October 7/);
  assert.match(letter!.subject, /October 7/);
});

test("no score and no placing number", () => {
  assert.doesNotMatch(body, /\b\d{2,3}\s*points?\b|#\s*\d|\b(1st|2nd|3rd)\b/i);
});

test("no em dashes anywhere a reader can see one", () => {
  const visible = [
    letter!.subject,
    letter!.preheader,
    letter!.banner.kicker,
    letter!.banner.title,
    letter!.banner.note,
    ...letter!.paragraphs,
  ].join("\n");
  assert.doesNotMatch(visible, /—/);
});

test("the body parses as blocks", () => {
  assert.ok(parseBody(letter!.paragraphs.join("\n\n")).length > 0);
});
