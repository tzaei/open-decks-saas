import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import type { ReminderNight, ReminderRow } from "./challenger-reminder-email.ts";
import * as __challenger_reminder_email from "./challenger-reminder-email.ts";
const { reminderLetters } = branded(__challenger_reminder_email);
import { parseBody } from "./email-blocks.ts";

const NIGHT: ReminderNight = {
  label: "Challenger Week 2",
  on: "Wednesday, September 9",
  note: "SEP 9 · DOORS 8 PM",
  doors: "8:00 PM",
  field: 20,
};

const ROWS: ReminderRow[] = [
  {
    stageName: "Bender",
    slug: "bender",
    email: "bender@example.com",
    photoUrl: "https://opendecks.taverndenver.com/djs/bender/photo/press@480",
  },
  { stageName: "ow3ns", slug: "ow3ns", email: null, photoUrl: null },
];

test("every competitor gets a letter, addressed or not", () => {
  const letters = reminderLetters(ROWS, NIGHT);
  assert.equal(letters.length, 2);
  assert.equal(letters[1]!.to, null, "no address is reported, not invented");
  assert.equal(letters[1]!.photo, null);
});

test("the night is named everywhere somebody might read it", () => {
  const [b] = reminderLetters(ROWS, NIGHT);
  assert.match(b!.subject, /^Bender, /);
  assert.match(b!.preheader, /Challenger Week 2/);
  assert.ok(
    b!.paragraphs.join(" ").includes("Wednesday, September 9"),
    "the date is in the body, not only in the artwork",
  );
  assert.equal(b!.banner.note, NIGHT.note);
  // The artwork announces the night. The ask is a heading inside the letter,
  // not the poster line.
  assert.equal(b!.banner.title, "You're up Wednesday");
  assert.ok(
    !b!.banner.title.toLowerCase().includes("bring"),
    "the headline is the night, not the favor",
  );
  assert.ok(
    b!.paragraphs.some((p) => p.startsWith("## ") && /bring your people/i.test(p)),
    "the ask still has its own heading in the body",
  );
});

test("it asks for the room, and says why", () => {
  const body = reminderLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n");
  assert.ok(body.includes("4 points to 120"), "the spread that made the point");
  assert.ok(
    body.includes("gives your name at the door"),
    "the mechanism, without which turnout scores nothing",
  );
});

test("nobody else's night is named", () => {
  const body = reminderLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n");
  for (const name of ["DA RA", "REFOCUZ", "Mastermash"]) {
    assert.ok(!body.includes(name), `${name} is not this competitor's business`);
  }
});

test("it renders as blocks the email shell can lay out", () => {
  const blocks = parseBody(reminderLetters(ROWS, NIGHT)[0]!.paragraphs.join("\n\n"));
  assert.equal(
    blocks.filter((b) => b.kind === "facts").length,
    1,
    "one card: when, where, how many",
  );
  assert.ok(blocks.some((b) => b.kind === "mark"), "the two headings survive");
});
