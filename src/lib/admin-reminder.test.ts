import assert from "node:assert/strict";
import { test } from "node:test";

import { branded } from "./test-brand.ts";

import * as __admin_reminder from "./admin-reminder.ts";
const { denverMidnight, planReminder } = branded(__admin_reminder);
import type { Todo } from "./admin-todo.ts";

const todo = (key: string, title = `Do ${key}`): Todo => ({ key, title, detail: "Why.", href: "/admin/events", cta: "Go", urgent: false });
// Mon Nov 9 2026, 7 AM and 10 AM Denver.
const EARLY = Date.parse("2026-11-09T14:00:00Z");
const MORNING = Date.parse("2026-11-09T17:00:00Z");
const NEXT_MORNING = MORNING + 86_400_000;

test("a new job sends straight away, even before 9 AM", () => {
  const p = planReminder([todo("a")], {}, EARLY);
  assert.equal(p.send?.length, 1);
  assert.equal(p.morning, false);
  assert.equal(p.send?.[0]?.isNew, true);
});

test("the morning email goes once a day from 9 AM, even with nothing to do", () => {
  const first = planReminder([], {}, MORNING);
  assert.equal(first.morning, true);
  assert.deepEqual(first.send, []);
  const again = planReminder([], first.log, MORNING + 3_600_000);
  assert.equal(again.send, null);
  assert.equal(planReminder([], again.log, NEXT_MORNING).morning, true);
});

test("before 9 AM, no morning email", () => {
  assert.equal(planReminder([], {}, EARLY).send, null);
});

test("a job already emailed doesn't send again until the morning email", () => {
  const first = planReminder([todo("a")], {}, EARLY);
  const again = planReminder([todo("a")], first.log, EARLY + 1_800_000);
  assert.equal(again.send, null);
  const morning = planReminder([todo("a")], again.log, MORNING);
  assert.equal(morning.morning, true);
  assert.equal(morning.send?.[0]?.isNew, false);
});

test("after the morning email, a new job still sends at once, the old one listed too", () => {
  const morning = planReminder([todo("a")], {}, MORNING);
  const p = planReminder([todo("a"), todo("b")], morning.log, MORNING + 3_600_000);
  assert.equal(p.morning, false);
  assert.deepEqual(p.send?.map((l) => l.isNew), [false, true]);
});

test("a job reworded (a new date) counts as new", () => {
  const first = planReminder([todo("calendar-next", "Add Wednesday, Nov 11")], {}, EARLY);
  const p = planReminder([todo("calendar-next", "Add Wednesday, Nov 18")], first.log, EARLY + 60_000);
  assert.equal(p.send?.[0]?.isNew, true);
});

test("Denver midnight, standard and daylight time", () => {
  assert.equal(new Date(denverMidnight("2026-11-09")).toISOString(), "2026-11-09T07:00:00.000Z");
  assert.equal(new Date(denverMidnight("2026-07-04")).toISOString(), "2026-07-04T06:00:00.000Z");
});

test("the to-do email carries the Season 2 OPEN DECKS logo header", async () => {
  const { adminTodoS2, S2_HEADER_URL } = await import("./email-s2.ts");
  const e = adminTodoS2({ todos: [{ title: "Add Wednesday, Nov 11 to the Calendar", detail: "Why.", href: "/admin/events", isNew: true }] });
  assert.ok(e.html.includes(`src="${S2_HEADER_URL}"`));
  assert.equal(e.subject, "To do: Add Wednesday, Nov 11 to the Calendar");
});

test("the morning email: subject, sections, logo", async () => {
  const { adminDigestS2, S2_HEADER_URL } = await import("./email-s2.ts");
  const e = adminDigestS2({
    todos: [],
    facts: {
      yesterday: { signups: 2, votes: 340, emails: [{ name: "Voting closed", count: 20 }] },
      today: { tonight: "Open Decks Night 2, doors 8 PM", emails: [{ name: "Still in the hat", count: 31, time: "10 AM" }], next: "Open Decks Night 3, Wed, Nov 18, 9 PM" },
    },
  });
  assert.equal(e.subject, "Good morning: nothing to do · Open Decks Night 2 tonight");
  assert.ok(e.html.includes(`src="${S2_HEADER_URL}"`));
  assert.ok(e.text.includes("2 new sign-ups · 340 votes cast"));
  assert.ok(e.text.includes("“Still in the hat” to 31 around 10 AM"));
});
