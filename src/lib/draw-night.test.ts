import assert from "node:assert/strict";
import test from "node:test";

import { denverNightOf } from "./dates.ts";
import {
  drawNightLabel,
  drawNightTimes,
  drawNightWindow,
  drawRefusal,
  findDrawNight,
  isDrawNight,
  type CalendarNight,
} from "./draw-night.ts";

const DRAW_ROUND = new Set(["r-draw"]);
const night = (id: string, startsAt: string, extra: Partial<CalendarNight> = {}): CalendarNight => ({
  id,
  label: id,
  kind: "lottery",
  starts_at: startsAt,
  ...extra,
});

// Wed Nov 4 and Wed Nov 11 2026, 9 PM MST.
const NOV_4 = "2026-11-05T04:00:00Z";
const NOV_11 = "2026-11-12T04:00:00Z";

test("draw nights: a draw round, or a draw-type night with no round; never cancelled", () => {
  assert.equal(isDrawNight(night("a", NOV_4), DRAW_ROUND), true);
  assert.equal(isDrawNight(night("b", NOV_4, { round_id: "r-draw", kind: "challenger" }), DRAW_ROUND), true);
  assert.equal(isDrawNight(night("c", NOV_4, { round_id: "r-1", kind: "lottery" }), DRAW_ROUND), false);
  assert.equal(isDrawNight(night("d", NOV_4, { kind: "challenger" }), DRAW_ROUND), false);
  assert.equal(isDrawNight(night("e", NOV_4, { status: "cancelled" }), DRAW_ROUND), false);
});

test("tonight's draw night is found by its Denver night, 1 AM included", () => {
  const nights = [night("n1", NOV_4), night("n2", NOV_11), night("x", NOV_11, { kind: "challenger" })];
  assert.equal(findDrawNight(nights, "2026-11-11", DRAW_ROUND)?.id, "n2");
  assert.equal(findDrawNight(nights, "2026-11-18", DRAW_ROUND), null);
  // A name drawn at 1 AM Thursday is still Wednesday night's.
  const late = new Date("2026-11-12T08:00:00Z"); // 1 AM MST Thursday
  assert.equal(findDrawNight(nights, denverNightOf(late), DRAW_ROUND)?.id, "n2");
});

test("a night the draw makes is called Night N, after the earlier draw nights", () => {
  const nights = [
    night("n1", NOV_4),
    night("gone", "2026-10-29T03:00:00Z", { status: "cancelled" }),
    night("r1", "2026-12-03T04:00:00Z", { kind: "challenger", round_id: "r-1" }),
  ];
  assert.equal(drawNightLabel(nights, "2026-11-11", DRAW_ROUND), "Night 2");
  assert.equal(drawNightLabel([], "2026-11-04", DRAW_ROUND), "Night 1");
  // Later draw nights already planned don't push the number up.
  assert.equal(drawNightLabel([...nights, night("n3", "2026-11-19T04:00:00Z")], "2026-11-11", DRAW_ROUND), "Night 2");
});

test("a made night: doors 7:30 PM, starts 8 PM Denver, either side of the clock change", () => {
  assert.deepEqual(drawNightTimes("2026-11-04"), {
    startsAt: "2026-11-05T03:00:00.000Z",
    doorsAt: "2026-11-05T02:30:00.000Z",
  });
  // Oct 28 is still daylight time.
  assert.equal(drawNightTimes("2026-10-28").startsAt, "2026-10-29T02:00:00.000Z");
});

test("window: the Friday after the night, noon to noon for 72 hours", () => {
  assert.deepEqual(drawNightWindow("2026-11-04"), {
    opensAt: "2026-11-06T19:00:00.000Z",
    closesAt: "2026-11-09T19:00:00.000Z",
  });
  assert.deepEqual(drawNightWindow("2026-11-11", 72), {
    opensAt: "2026-11-13T19:00:00.000Z",
    closesAt: "2026-11-16T19:00:00.000Z",
  });
});

test("window across the clock change stays noon to noon on the wall", () => {
  // Wed Oct 28: Fri Oct 30 noon MDT → Mon Nov 2 noon MST (73 real hours).
  assert.deepEqual(drawNightWindow("2026-10-28"), {
    opensAt: "2026-10-30T18:00:00.000Z",
    closesAt: "2026-11-02T19:00:00.000Z",
  });
  // Spring forward (Sun Mar 14 2027): Fri Mar 12 noon MST → Mon Mar 15 noon MDT (71 real hours).
  assert.equal(drawNightWindow("2027-03-10").opensAt, "2027-03-12T19:00:00.000Z");
  assert.equal(drawNightWindow("2027-03-10").closesAt, "2027-03-15T18:00:00.000Z");
});

test("window: other lengths and a night that isn't a Wednesday", () => {
  assert.equal(drawNightWindow("2026-11-04", 48).closesAt, "2026-11-08T19:00:00.000Z");
  assert.equal(drawNightWindow("2026-11-04", 36).closesAt, "2026-11-08T07:00:00.000Z");
  // A Friday night votes the next Friday, never the same night.
  assert.equal(drawNightWindow("2026-11-06").opensAt, "2026-11-13T19:00:00.000Z");
  // Nonsense hours fall back to 72.
  assert.equal(drawNightWindow("2026-11-04", 0).closesAt, "2026-11-09T19:00:00.000Z");
});

test("no draw on a night that is already a judged round, the final or a special night", () => {
  const NOV_18 = "2026-11-19T04:00:00Z";
  const nights = [
    night("n1", NOV_4, { label: "Night 1", round_id: "r-draw" }),
    night("r1", NOV_11, { label: "Round 1", kind: "challenger", round_id: "r-1" }),
    night("f", NOV_18, { label: "The Final", kind: "special", round_id: "r-final" }),
  ];
  assert.equal(
    drawRefusal(nights, "2026-11-11", DRAW_ROUND),
    "Tonight is Round 1, not a draw night. Draws only happen on Open Decks nights.",
  );
  assert.match(drawRefusal(nights, "2026-11-18", DRAW_ROUND)!, /^Tonight is The Final, not a draw night\./);
  // A special night with no round is not a draw night either.
  const special = [night("s", NOV_11, { label: "Showcase", kind: "showcase" })];
  assert.match(drawRefusal(special, "2026-11-11", DRAW_ROUND)!, /^Tonight is Showcase,/);
  // 1 AM Thursday is still Wednesday's round: still refused.
  assert.ok(drawRefusal(nights, denverNightOf(new Date("2026-11-12T08:00:00Z")), DRAW_ROUND));
  // A draw night tonight: fine. Nothing on the calendar tonight: fine (the draw makes its night).
  assert.equal(drawRefusal(nights, "2026-11-04", DRAW_ROUND), null);
  assert.equal(drawRefusal(nights, "2026-11-25", DRAW_ROUND), null);
  // A draw night and a round on the same date: the draw night wins.
  assert.equal(drawRefusal([...nights, night("n2", NOV_11, { label: "Night 2" })], "2026-11-11", DRAW_ROUND), null);
  // A cancelled round doesn't stop a draw.
  assert.equal(drawRefusal([night("x", NOV_11, { label: "Round 1", kind: "challenger", status: "cancelled" })], "2026-11-11", DRAW_ROUND), null);
});

test("a draw the day after a night goes on that night, not a new one", async () => {
  const { drawTarget } = await import("./draw-night.ts");
  const n2 = { id: "n2", label: "Open Decks Night 2", kind: "lottery", starts_at: "2026-11-12T04:00:00Z", vote_opens_at: "2026-11-13T19:00:00Z", vote_closes_at: "2026-11-16T19:00:00Z" };
  const n3 = { id: "n3", label: "Open Decks Night 3", kind: "lottery", starts_at: "2026-11-19T04:00:00Z" };
  const none = new Set<string>();
  // Wed Nov 11: tonight.
  assert.equal(drawTarget([n2, n3], "2026-11-11", none, Date.parse("2026-11-12T03:00:00Z")).kind, "tonight");
  // Fri Nov 13, before voting opens: late, Night 2.
  const late = drawTarget([n2, n3], "2026-11-13", none, Date.parse("2026-11-13T17:00:00Z"));
  assert.equal(late.kind, "late");
  assert.equal(late.kind === "late" && late.night.id, "n2");
  // Tue Nov 17, Night 2's voting closed: a new night (still asks to confirm).
  assert.equal(drawTarget([n2, n3], "2026-11-17", none, Date.parse("2026-11-17T20:00:00Z")).kind, "new");
  // A cancelled night is never the target.
  assert.equal(drawTarget([{ ...n2, status: "cancelled" }], "2026-11-13", none, Date.parse("2026-11-13T17:00:00Z")).kind, "new");
});

test("a DJ can be moved only to an Open Decks night still to vote", async () => {
  const { movableNights } = await import("./draw-night.ts");
  const base = { kind: "lottery", status: "scheduled", hidden: false };
  const now = Date.parse("2026-11-16T19:00:00Z");
  const events = [
    { ...base, id: "n1", label: "Night 1", starts_at: "2026-11-05T04:00:00Z", vote_opens_at: "2026-11-06T19:00:00Z", vote_closes_at: "2026-11-09T19:00:00Z" },
    { ...base, id: "n2", label: "Open Decks Night 2", starts_at: "2026-11-12T03:00:00Z", vote_opens_at: "2026-11-13T19:00:00Z", vote_closes_at: "2026-11-16T19:00:00Z" },
    { ...base, id: "n3", label: "Open Decks Night 3", starts_at: "2026-11-19T03:00:00Z", vote_opens_at: null, vote_closes_at: null },
    { ...base, id: "c1", kind: "challenger", label: "Challenger Night 1", starts_at: "2026-12-03T03:00:00Z", vote_opens_at: null, vote_closes_at: null },
    { ...base, id: "x", status: "cancelled", label: "Cancelled", starts_at: "2026-11-26T03:00:00Z", vote_opens_at: null, vote_closes_at: null },
  ];
  assert.deepEqual(movableNights(events, now).map((n) => n.id), ["n3"]);
  // Not the night they're already on.
  assert.deepEqual(movableNights(events, Date.parse("2026-11-13T12:00:00Z"), "n2").map((n) => n.id), ["n3"]);
});
