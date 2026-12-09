import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addDaysYmd,
  alignToWeekday,
  countDrawNights,
  isYmd,
  nextInSequence,
  nextNightAfter,
  nightTimes,
  planProblems,
  planSeason,
  shortDate,
  skipWeekFrom,
  weekdayOfYmd,
  type PlanExisting,
  type PlanRound,
} from "./season-plan.ts";

const ROUNDS: PlanRound[] = [
  { id: "r-final", name: "Final", kind: "final", position: 4 },
  { id: "r-draw", name: "Draw nights", kind: "draw", position: 1 },
  { id: "r-1", name: "Round 1", kind: "scored", position: 2 },
  { id: "r-2", name: "Round 2", kind: "scored", position: 3 },
];

const WED = 3;

test("plain dates: real dates only, weekdays, a week on", () => {
  assert.equal(isYmd("2026-11-11"), true);
  assert.equal(isYmd("2026-02-30"), false);
  assert.equal(isYmd("11/11/2026"), false);
  assert.equal(weekdayOfYmd("2026-11-11"), WED);
  assert.equal(addDaysYmd("2026-12-30", 7), "2027-01-06");
  assert.equal(alignToWeekday("2026-11-05", WED), "2026-11-11"); // a Thursday moves on to Wednesday
  assert.equal(alignToWeekday("2026-11-11", WED), "2026-11-11"); // a Wednesday stays
  assert.equal(shortDate("2026-11-11"), "Wed Nov 11");
});

test("an empty calendar: four draw nights, then each round in Season setup's order, weekly", () => {
  const plan = planSeason({ firstDate: "2026-10-14", weekday: WED, drawNights: 4, rounds: ROUNDS, existing: [] });
  assert.deepEqual(
    plan.nights.map((n) => [n.date, n.label, n.kind, n.roundId]),
    [
      ["2026-10-14", "Night 1", "lottery", "r-draw"],
      ["2026-10-21", "Night 2", "lottery", "r-draw"],
      ["2026-10-28", "Night 3", "lottery", "r-draw"],
      ["2026-11-04", "Night 4", "lottery", "r-draw"],
      ["2026-11-11", "Round 1", "showdown", "r-1"],
      ["2026-11-18", "Round 2", "showdown", "r-2"],
      ["2026-11-25", "Final", "special", "r-final"],
    ],
  );
  // Every one a Wednesday, the clock change on Nov 1 notwithstanding.
  for (const n of plan.nights) assert.equal(weekdayOfYmd(n.date), WED);
  assert.equal(new Set(plan.nights.map((n) => n.key)).size, plan.nights.length);
});

test("8 PM doors stays 8 PM in Denver across the end of daylight saving (Nov 1, 2026)", () => {
  // Oct 28 is MDT (UTC-6), Nov 4 is MST (UTC-7).
  const before = nightTimes("2026-10-28", "20:00", "21:00")!;
  const after = nightTimes("2026-11-04", "20:00", "21:00")!;
  assert.equal(before.doorsAt, "2026-10-29T02:00:00.000Z");
  assert.equal(before.startsAt, "2026-10-29T03:00:00.000Z");
  assert.equal(after.doorsAt, "2026-11-05T03:00:00.000Z");
  assert.equal(after.startsAt, "2026-11-05T04:00:00.000Z");
  // A week apart on the calendar is 169 hours apart in real time.
  assert.equal(Date.parse(after.doorsAt) - Date.parse(before.doorsAt), 169 * 3_600_000);
  // And back again in March (DST starts Mar 14, 2027).
  assert.equal(nightTimes("2027-03-10", "20:00", "21:00")!.doorsAt, "2027-03-11T03:00:00.000Z");
  assert.equal(nightTimes("2027-03-17", "20:00", "21:00")!.doorsAt, "2027-03-18T02:00:00.000Z");
  assert.equal(nightTimes("2026-02-30", "20:00", "21:00"), null);
  assert.equal(nightTimes("2026-11-04", "8pm", "21:00"), null);
});

test("nights already on the calendar aren't added again", () => {
  const existing: PlanExisting[] = [
    { id: "e1", date: "2026-11-11", label: "Draw Night 1", kind: "lottery", roundId: "r-draw" },
    { id: "e2", date: "2026-11-18", label: "Draw Night 2", kind: "lottery", roundId: "r-draw" },
    { id: "e3", date: "2026-12-16", label: "Round 2", kind: "challenger", roundId: "r-2" },
    // Cancelled nights don't count, and don't hold their date.
    { id: "e4", date: "2026-11-25", label: "Draw Night 3", kind: "lottery", roundId: "r-draw", cancelled: true },
  ];
  assert.equal(countDrawNights(existing, ROUNDS), 2);
  const plan = planSeason({ firstDate: "2026-11-11", weekday: WED, drawNights: 4, rounds: ROUNDS, existing });
  assert.equal(plan.existingDraws, 2);
  assert.deepEqual(plan.alreadyPlanned, ["Round 2"]);
  assert.deepEqual(
    plan.nights.map((n) => [n.date, n.label]),
    [
      // Nov 11 and 18 are taken, so the first new night is Nov 25.
      ["2026-11-25", "Night 3"],
      ["2026-12-02", "Night 4"],
      ["2026-12-09", "Round 1"],
      // Dec 16 has Round 2 on it already: stepped over.
      ["2026-12-23", "Final"],
    ],
  );
  assert.equal(planProblems(plan.nights, existing, "2026-11-05").size, 0);
});

test("asking for fewer draw nights than exist adds none; no draw round still plans draw nights", () => {
  const existing: PlanExisting[] = [
    { id: "e1", date: "2026-11-11", label: "Sign Up & Draw", kind: "lottery", roundId: null },
  ];
  const plan = planSeason({ firstDate: "2026-11-11", weekday: WED, drawNights: 1, rounds: ROUNDS, existing });
  assert.deepEqual(plan.nights.map((n) => n.label), ["Round 1", "Round 2", "Final"]);

  const noRounds = planSeason({ firstDate: "2026-11-11", weekday: WED, drawNights: 2, rounds: [], existing: [] });
  assert.deepEqual(
    noRounds.nights.map((n) => [n.label, n.kind, n.roundId]),
    [
      ["Night 1", "lottery", null],
      ["Night 2", "lottery", null],
    ],
  );
});

test("another weekday, and a nonsense first date plans nothing", () => {
  const plan = planSeason({ firstDate: "2026-11-05", weekday: 5, drawNights: 1, rounds: ROUNDS, existing: [] });
  assert.equal(plan.nights[0]!.date, "2026-11-06");
  for (const n of plan.nights) assert.equal(weekdayOfYmd(n.date), 5);
  assert.equal(planSeason({ firstDate: "", weekday: WED, drawNights: 4, rounds: ROUNDS, existing: [] }).nights.length, 0);
});

test("skip a week moves this night and every later one on seven days", () => {
  const plan = planSeason({ firstDate: "2026-11-18", weekday: WED, drawNights: 2, rounds: ROUNDS, existing: [] });
  const skipped = skipWeekFrom(plan.nights, 1);
  assert.deepEqual(
    skipped.map((n) => n.date),
    ["2026-11-18", "2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23"],
  );
  // The original list is untouched.
  assert.equal(plan.nights[1]!.date, "2026-11-25");
});

test("problems: past dates, clashes, blank names, a one-night round twice", () => {
  const existing: PlanExisting[] = [{ id: "e1", date: "2026-11-25", label: "Thanksgiving Eve", kind: "showcase", roundId: null }];
  const base = planSeason({ firstDate: "2026-11-11", weekday: WED, drawNights: 1, rounds: ROUNDS, existing: [] }).nights;
  const edited = base.map((n, i) =>
    i === 0
      ? { ...n, date: "2026-11-04" }
      : i === 1
        ? { ...n, label: "  " }
        : i === 2
          ? { ...n, date: "2026-11-25" }
          : n,
  );
  edited.push({ ...edited[1]!, key: "dup", date: "2027-01-06", label: "Round 1 again" });
  const p = planProblems(edited, existing, "2026-11-05");
  assert.equal(p.get(edited[0]!.key), "That date has passed.");
  assert.equal(p.get(edited[1]!.key), "Give it a name.");
  assert.equal(p.get(edited[2]!.key), "“Thanksgiving Eve” is already on that date.");
  assert.match(p.get("dup")!, /in the list twice/);
  assert.equal(p.has(edited[3]!.key), false);

  const same = base.map((n) => ({ ...n, date: "2026-12-02" }));
  assert.equal(planProblems(same, [], "2026-11-05").get(same[0]!.key), "Two nights in this list are on the same date.");
});

test("next name in sequence", () => {
  assert.equal(nextInSequence("Draw Night 3"), "Draw Night 4");
  assert.equal(nextInSequence("Draw Night 1", ["Draw Night 2", "draw night 3", "Round 1"]), "Draw Night 4");
  assert.equal(nextInSequence("Sign Up & Draw"), "Sign Up & Draw");
});

test("add the next one: a week on, next name, the right round", () => {
  const existing: PlanExisting[] = [
    { id: "a", date: "2026-10-28", label: "Draw Night 1", kind: "lottery", roundId: "r-draw" },
    { id: "b", date: "2026-11-11", label: "Draw Night 2", kind: "lottery", roundId: "r-draw" },
    { id: "c", date: "2026-11-18", label: "Round 1", kind: "challenger", roundId: "r-1" },
  ];
  // Across the clock change, and past a taken week.
  assert.deepEqual(nextNightAfter(existing[0]!, ROUNDS, existing), {
    date: "2026-11-04",
    label: "Draw Night 3",
    kind: "lottery",
    roundId: "r-draw",
    roundName: "Draw nights",
  });
  // The week after Draw Night 2 is Round 1's, and a draw night after the
  // rounds have started is no use: nothing to add.
  assert.equal(nextNightAfter(existing[1]!, ROUNDS, existing), null);
  assert.deepEqual(nextNightAfter(existing[2]!, ROUNDS, existing), {
    date: "2026-11-25",
    label: "Round 2",
    kind: "showdown",
    roundId: "r-2",
    roundName: "Round 2",
  });
  const final = { id: "f", date: "2026-12-02", label: "Final", kind: "special", roundId: "r-final" };
  assert.equal(nextNightAfter(final, ROUNDS, [...existing, final]), null);
  // A night with no round keeps its type and name.
  assert.deepEqual(
    nextNightAfter({ date: "2026-12-09", label: "Showcase", kind: "showcase", roundId: null }, ROUNDS, existing),
    { date: "2026-12-16", label: "Showcase", kind: "showcase", roundId: null, roundName: null },
  );
});

test("a draw night planned after the rounds have started is refused", () => {
  const existing: PlanExisting[] = [
    { id: "a", date: "2026-11-04", label: "Draw Night 4", kind: "lottery", roundId: "r-draw" },
    { id: "b", date: "2026-11-11", label: "Round 1", kind: "challenger", roundId: "r-1" },
  ];
  const late = { key: "k1", date: "2026-12-30", label: "Draw Night 5", kind: "lottery" as const, roundId: "r-draw", roundName: "Draw nights", roundKind: "draw" as const };
  const early = { ...late, key: "k2", date: "2026-11-10", label: "Draw Night 0" };
  const p = planProblems([late, early], existing, "2026-11-05", ROUNDS);
  assert.match(p.get("k1") ?? "", /Draw nights go before the rounds, and “Round 1” is Wed Nov 11/);
  assert.equal(p.has("k2"), false);
  // Without the rounds (old callers) nothing changes.
  assert.equal(planProblems([late], existing, "2026-11-05").size, 0);
});

test("a planned round counts: draw nights after a round in the same list are refused", () => {
  const plan = [
    { key: "r", date: "2026-11-18", label: "Round 1", kind: "challenger" as const, roundId: "r-1", roundName: "Round 1", roundKind: "scored" as const },
    { key: "d", date: "2026-11-25", label: "Draw Night 1", kind: "lottery" as const, roundId: "r-draw", roundName: "Draw nights", roundKind: "draw" as const },
  ];
  assert.ok(planProblems(plan, [], "2026-11-05", ROUNDS).has("d"));
});

test("add the next one after the last draw night: nothing once the rounds have started", () => {
  const existing: PlanExisting[] = [
    { id: "a", date: "2026-11-04", label: "Draw Night 4", kind: "lottery", roundId: "r-draw" },
    { id: "b", date: "2026-11-11", label: "Round 1", kind: "challenger", roundId: "r-1" },
  ];
  assert.equal(nextNightAfter(existing[0]!, ROUNDS, existing), null);
  // With a free week before Round 1, a draw night still fits.
  const roomy = [existing[0]!, { ...existing[1]!, date: "2026-11-18" }];
  assert.equal(nextNightAfter(roomy[0]!, ROUNDS, roomy)!.date, "2026-11-11");
});

test("Night 1, put on the calendar by the draw itself, counts: the plan carries on from Night 2", () => {
  // The draw adds its night on the draw round, or as a draw-type night with
  // no round when Season setup has none. Either way it's a draw night.
  for (const roundId of ["r-draw", null]) {
    const existing: PlanExisting[] = [{ id: "n1", date: "2026-11-04", label: "Night 1", kind: "lottery", roundId }];
    assert.equal(countDrawNights(existing, ROUNDS), 1);
    const plan = planSeason({ firstDate: "2026-11-11", weekday: WED, drawNights: 3, rounds: ROUNDS, existing });
    assert.deepEqual(
      plan.nights.filter((n) => n.kind === "lottery").map((n) => [n.date, n.label]),
      [
        ["2026-11-11", "Night 2"],
        ["2026-11-18", "Night 3"],
      ],
    );
  }
  assert.equal(nextInSequence("Night 1", ["Night 2"]), "Night 3");
});

/* ------------------------------------------------- the owner's format */

import { formatProblems, planFormat, suggestChallengerNights, suggestKnockouts } from "./season-plan.ts";

test("the format plan: Open Decks named on from Night 1, then Knockouts, Quarter & Semi Finals, The Final Remix, weekly", () => {
  const plan = planFormat({
    firstDate: "2026-11-11",
    weekday: 3,
    openDecks: 2,
    challengerNights: 2,
    knockouts: [12, 5],
    final: true,
    existing: [{ id: "n1", date: "2026-11-04", label: "Night 1", kind: "lottery", roundId: null }],
    existingOpenDecks: 1,
  });
  assert.deepEqual(
    plan.map((n) => [n.date, n.label, n.kind]),
    [
      ["2026-11-11", "Night 2", "lottery"],
      ["2026-11-18", "Night 3", "lottery"],
      ["2026-11-25", "Knockout Night 1", "challenger"],
      ["2026-12-02", "Knockout Night 2", "challenger"],
      ["2026-12-09", "Quarter Finals", "showdown"],
      ["2026-12-16", "Semi Finals", "showdown"],
      ["2026-12-23", "The Final Remix", "special"],
    ],
  );
  assert.deepEqual(plan[5]!.knockout, { index: 1, goThrough: 5 });
  assert.equal(formatProblems(plan, [], "2026-11-07").size, 0);
});

test("Quarter / Semi Final nights are named from the end", () => {
  const plan = planFormat({ firstDate: "2026-11-11", weekday: 3, openDecks: 0, challengerNights: 0, knockouts: [16, 10, 5], final: false, existing: [] });
  assert.deepEqual(plan.map((n) => n.label), ["Finals Round 1", "Quarter Finals", "Semi Finals"]);
  const one = planFormat({ firstDate: "2026-11-11", weekday: 3, openDecks: 0, challengerNights: 0, knockouts: [5], final: false, existing: [] });
  assert.deepEqual(one.map((n) => n.label), ["Semi Finals"]);
});

test("the format plan steps over dates already taken, and flags clashes", () => {
  const existing = [{ id: "x", date: "2026-11-18", label: "Holiday Party", kind: "showcase", roundId: null }];
  const plan = planFormat({ firstDate: "2026-11-11", weekday: 3, openDecks: 2, challengerNights: 0, knockouts: [], final: false, existing });
  assert.deepEqual(plan.map((n) => n.date), ["2026-11-11", "2026-11-25"]);
  const moved = plan.map((n, i) => (i === 1 ? { ...n, date: "2026-11-18" } : n));
  assert.match(formatProblems(moved, existing, "2026-11-07").get(moved[1]!.key) ?? "", /Holiday Party/);
});

test("the format plan checks order and that each Quarter / Semi Final narrows the field", () => {
  const plan = planFormat({ firstDate: "2026-11-11", weekday: 3, openDecks: 1, challengerNights: 1, knockouts: [6, 8], final: true, existing: [] });
  const p = formatProblems(plan, [], "2026-11-07");
  assert.match(p.get(plan[3]!.key) ?? "", /Fewer than the 6 from Quarter Finals/);
  const swapped = plan.map((n, i) => (i === 0 ? { ...n, date: "2026-12-30" } : n));
  assert.match(formatProblems(swapped, [], "2026-11-07").get(swapped[0]!.key) ?? "", /stages go in order: Open Decks, Knockouts, Quarter & Semi Finals, The Final Remix/);
});

test("suggestions: 2 or 3 Knockout nights, Quarter / Semi Finals down to the finalists", () => {
  assert.equal(suggestChallengerNights(10), 2);
  assert.equal(suggestChallengerNights(40), 2);
  assert.equal(suggestChallengerNights(60), 3);
  assert.equal(suggestChallengerNights(200), 3);
  assert.deepEqual(suggestKnockouts(40), [12, 5]);
  assert.deepEqual(suggestKnockouts(20, 4), [4]);
});
