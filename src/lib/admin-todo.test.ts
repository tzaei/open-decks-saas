import assert from "node:assert/strict";
import { test } from "node:test";

import { buildTodos, nextWednesday } from "./admin-todo.ts";

// Sat Nov 7 2026, 3 PM Denver (22:00 UTC).
const SAT = Date.parse("2026-11-07T22:00:00Z");
const base = {
  nowMs: SAT,
  isSuper: true,
  events: [],
  lateEmails: 0,
  inboxWaiting: 0,
  autoPaused: false,
  lastCheck: "2026-11-07T21:05:00Z",
  votingStopped: false,
  votingWindowOpen: true,
  calendarPaused: false,
};

test("next Wednesday from a Saturday is the coming one", () => {
  assert.equal(nextWednesday(SAT), "2026-11-11");
});

test("an empty calendar asks for next Wednesday and the rest of the season", () => {
  const t = buildTodos(base);
  assert.deepEqual(
    t.map((x) => x.key),
    ["calendar-next", "calendar-season"],
  );
  assert.equal(t[0]!.title, "Add Wednesday, Nov 11 to the Calendar");
  assert.equal(t[0]!.href, "/admin/events");
});

test("next Wednesday on the calendar and later stages planned: nothing to do", () => {
  const t = buildTodos({
    ...base,
    events: [
      { label: "Night 2", kind: "lottery", starts_at: "2026-11-12T03:00:00Z", status: "scheduled" },
      { label: "Challenger Night 1", kind: "challenger", starts_at: "2026-12-03T03:00:00Z", status: "scheduled" },
    ],
  });
  assert.deepEqual(t, []);
});

test("a cancelled Wednesday still needs a night", () => {
  const t = buildTodos({
    ...base,
    events: [{ label: "Night 2", kind: "lottery", starts_at: "2026-11-12T03:00:00Z", status: "cancelled" }],
  });
  assert.ok(t.some((x) => x.key === "calendar-next"));
});

test("tonight's draw night comes first and is urgent", () => {
  const wedEvening = Date.parse("2026-11-12T02:00:00Z"); // Wed Nov 11, 7 PM Denver
  const t = buildTodos({
    ...base,
    nowMs: wedEvening,
    inboxWaiting: 2,
    events: [
      { label: "Night 2", kind: "lottery", starts_at: "2026-11-12T03:00:00Z", status: "scheduled" },
      { label: "Challenger Night 1", kind: "challenger", starts_at: "2026-12-03T03:00:00Z", status: "scheduled" },
    ],
  });
  assert.equal(t[0]!.key, "tonight");
  assert.equal(t[0]!.href, "/admin/signups");
  assert.equal(t.at(-1)!.key, "inbox");
});

test("staff accounts don't see owner-only jobs", () => {
  const t = buildTodos({ ...base, isSuper: false, inboxWaiting: 3, lateEmails: 1 });
  assert.ok(!t.some((x) => x.key === "inbox" || x.key === "late-email"));
});

test("a stopped hourly check is urgent", () => {
  const t = buildTodos({ ...base, lastCheck: "2026-11-07T18:00:00Z" });
  assert.equal(t[0]!.key, "hourly-check");
});

test("the Knockouts alert: lock, then confirm, then gone; never while Open Decks voting is on", () => {
  // Mon Nov 30 2026, 3 PM Denver: Open Decks voting closed at noon, Knockout Night 1 on Wednesday.
  const MON = Date.parse("2026-11-30T22:00:00Z");
  const events = [
    { label: "Knockout Night 1", kind: "challenger", starts_at: "2026-12-03T02:00:00Z", status: "scheduled" },
    { label: "Quarter Finals", kind: "showdown", starts_at: "2026-12-30T04:00:00Z", status: "scheduled" },
  ];
  const at = { ...base, nowMs: MON, events, votingWindowOpen: false };
  const lock = buildTodos({ ...at, knockouts: null }).find((t) => t.key === "knockouts");
  assert.ok(lock && lock.urgent);
  assert.match(lock.title, /lock the battles/);
  assert.match(lock.title, /Wednesday, Dec 2/);
  assert.equal(lock.href, "/admin/season#challenger-nights");
  const confirm = buildTodos({ ...at, knockouts: { locked: true, confirmed: false } }).find((t) => t.key === "knockouts");
  assert.match(confirm?.title ?? "", /Confirm the Knockout schedule/);
  assert.equal(buildTodos({ ...at, knockouts: { locked: true, confirmed: true } }).find((t) => t.key === "knockouts"), undefined);
  // Not for staff who can't lock, and not while fans are still voting.
  assert.equal(buildTodos({ ...at, isSuper: false }).find((t) => t.key === "knockouts"), undefined);
  assert.equal(buildTodos({ ...at, votingWindowOpen: true }).find((t) => t.key === "knockouts"), undefined);
});

test("a Knockout night that's over with no results published is urgent, until they're published", () => {
  // Thu Dec 10 2026, 7 AM Denver: Knockout Night 2 was last night (Wed Dec 9, 8 PM).
  const THU = Date.parse("2026-12-10T14:00:00Z");
  const night2 = { id: "n2", label: "Knockout Night 2", starts_at: "2026-12-10T03:00:00Z", status: "scheduled" };
  const at = { ...base, nowMs: THU, votingWindowOpen: false };
  const todo = buildTodos({ ...at, unpublishedKnockouts: [night2] }).find((t) => t.key === "results-n2");
  assert.ok(todo && todo.urgent);
  assert.match(todo.title, /Publish the results for Knockout Night 2 \(Wednesday, Dec 9\)/);
  assert.equal(todo.href, "/admin/tonight?night=n2");
  // Published (not passed in any more): gone.
  assert.equal(buildTodos({ ...at, unpublishedKnockouts: [] }).find((t) => t.key.startsWith("results-")), undefined);
  // On the night itself, "Tonight is…" covers it.
  const WED = Date.parse("2026-12-10T04:00:00Z");
  assert.equal(buildTodos({ ...at, nowMs: WED, unpublishedKnockouts: [night2] }).find((t) => t.key.startsWith("results-")), undefined);
  // A night still to come, or cancelled: nothing.
  const night3 = { id: "n3", label: "Knockout Night 3", starts_at: "2026-12-17T03:00:00Z", status: "scheduled" };
  assert.equal(buildTodos({ ...at, unpublishedKnockouts: [night3] }).find((t) => t.key.startsWith("results-")), undefined);
  assert.equal(
    buildTodos({ ...at, unpublishedKnockouts: [{ ...night2, status: "cancelled" }] }).find((t) => t.key.startsWith("results-")),
    undefined,
  );
});
