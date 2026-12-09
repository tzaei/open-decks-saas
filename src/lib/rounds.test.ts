import assert from "node:assert/strict";
import test from "node:test";

import {
  JUDGES_ONLY_TEXT,
  MAX_SAVES,
  STANDARD_FORMAT,
  callCut,
  changedScoringRules,
  checkScore,
  checkVoteWindow,
  cutCalledSummary,
  cutCountWarning,
  cutRuleText,
  defaultVoteWindow,
  exactVotePoints,
  hasAnyScore,
  hasScoresInUse,
  inVoteWindow,
  isJudgesOnly,
  isOneNightRound,
  isOut,
  nightSteps,
  nightTotal,
  nightWithRound,
  rankNight,
  roundHasVoting,
  saveProblem,
  savesAllowed,
  savesHint,
  summarizeRound,
  validateRound,
  votePoints,
  votePointsFor,
  windowState,
  type NightRow,
  type RoundRules,
} from "./rounds.ts";

/*
 * The arithmetic of a round whose online votes count (Season 1's way, kept
 * working): Round 1's rules with votes worth up to 10. Season 2's standard
 * format is judges only; see the tests at the bottom.
 */
const round1: RoundRules = { ...STANDARD_FORMAT[1]!, votePointsMax: 10 };

const row = (name: string, judges: (number | null)[], over: Partial<NightRow> = {}): NightRow => ({
  djId: name.toLowerCase(),
  stageName: name,
  judges: [...judges, null, null, null, null, null].slice(0, 5),
  crowd: null,
  votes: 0,
  votePoints: 0,
  arrived: true,
  noShow: false,
  advanced: null,
  saved: false,
  ...over,
});

const top = (n: number, extra: Partial<RoundRules> = {}): RoundRules => ({
  ...round1,
  advanceCount: n,
  ...extra,
});

test("summary reads in plain English", () => {
  assert.equal(
    summarizeRound(round1),
    "Quarter Finals · 3 judges out of 10 · votes worth up to 10 · top 12 go through · up to 3 saves",
  );
  assert.equal(summarizeRound(STANDARD_FORMAT[3]!), "The Final Remix · 3 judges out of 10 · judges only · top score wins · no saves");
  assert.match(summarizeRound(STANDARD_FORMAT[0]!), /no scoring/);
  assert.equal(
    summarizeRound({ ...round1, judges: 1, crowdMax: 5, votePointsMax: 0, advanceMode: "min_score", minScore: 20, savesMax: 1 }),
    "Quarter Finals · 1 judge out of 10 · crowd out of 5 · judges only · 20+ goes through · up to 1 save",
  );
});

test("vote points scale to the most-voted DJ, one decimal, zero when nobody voted", () => {
  assert.equal(votePoints(30, 30, 10), 10);
  assert.equal(votePoints(10, 30, 10), 3.3);
  assert.equal(votePoints(20, 30, 10), 6.7);
  assert.equal(votePoints(0, 0, 10), 0);
  assert.equal(votePoints(5, 10, 0), 0);
  const m = votePointsFor(new Map([["a", 0], ["b", 0]]), 10);
  assert.deepEqual([...m.values()], [0, 0]);
});

test("totals: blank is not zero, crowd only when on, votes added", () => {
  assert.equal(nightTotal(row("A", [7, 8, null]), round1), null);
  assert.equal(nightTotal(row("A", [7, 8, 0], { votePoints: 3.3 }), round1), 18.3);
  const crowdOn = { ...round1, crowdMax: 5 };
  assert.equal(nightTotal(row("A", [7, 8, 9]), crowdOn), null);
  assert.equal(nightTotal(row("A", [7, 8, 9], { crowd: 4, votePoints: 0 }), crowdOn), 28);
  // Judge 4 is ignored on a three-judge round.
  assert.equal(nightTotal(row("A", [1, 1, 1, 9], { votePoints: 0 }), round1), 3);
});

test("a typed score is checked against the round's maximum", () => {
  assert.deepEqual(checkScore("", 10), { ok: true, value: null });
  assert.deepEqual(checkScore("0", 10), { ok: true, value: 0 });
  assert.equal(checkScore("11", 10).ok, false);
  assert.equal(checkScore("7.5", 10).ok, false);
  assert.equal(checkScore("-1", 10).ok, false);
});

test("ranking shares a place on equal totals and drops no-shows", () => {
  const ranked = rankNight(
    [row("A", [5, 5, 5]), row("B", [9, 9, 9]), row("C", [5, 5, 5]), row("D", [1, 1, 1], { noShow: true })],
    round1,
  );
  assert.deepEqual(ranked.map((r) => [r.stageName, r.rank]), [["B", 1], ["A", 2], ["C", 2]]);
});

test("the cut takes the top N", () => {
  const rows = [row("A", [9, 9, 9]), row("B", [8, 8, 8]), row("C", [7, 7, 7])];
  assert.deepEqual(callCut(rows, top(2)), { through: ["a", "b"], problem: null, tie: null });
});

test("the cut refuses while anyone who played is unscored", () => {
  const rows = [row("A", [9, 9, 9]), row("B", [8, null, 8]), row("C", [7, 7, 7], { noShow: true, judges: [null, null, null, null, null] })];
  const cut = callCut(rows, top(1));
  assert.deepEqual(cut.through, []);
  assert.match(cut.problem!, /Not scored yet: B/);
});

test("the cut refuses a tie across the line, allows one above it", () => {
  const tied = [row("A", [9, 9, 9]), row("B", [8, 8, 8]), row("C", [8, 8, 8])];
  const cut = callCut(tied, top(2));
  assert.deepEqual(cut.through, []);
  assert.match(cut.problem!, /Tied on 24 across the line .*: B, C\. 1 of them goes through\. You decide who/);
  assert.deepEqual(cut.tie, {
    tied: [{ djId: "b", stageName: "B" }, { djId: "c", stageName: "C" }],
    places: 1,
  });
  assert.deepEqual(callCut(tied, top(3)).through, ["a", "b", "c"]);
  const above = [row("A", [9, 9, 9]), row("B", [9, 9, 9]), row("C", [1, 1, 1])];
  assert.deepEqual(callCut(above, top(2)).through, ["a", "b"]);
});

test("vote points can break or make a tie", () => {
  const rows = [row("A", [8, 8, 8], { votes: 1 }), row("B", [8, 8, 8], { votes: 0 })];
  assert.deepEqual(callCut(rows, top(1)).through, ["a"]);
});

test("the cut waits for votes when they count", () => {
  const rows = [row("A", [9, 9, 9], { votes: null }), row("B", [8, 8, 8])];
  assert.match(callCut(rows, top(1)).problem!, /Count the votes/);
  assert.equal(callCut(rows, top(1, { votePointsMax: 0 })).problem, null);
});

test("min score: everyone at or over the line goes, ties don't matter", () => {
  const rows = [row("A", [9, 9, 9]), row("B", [7, 7, 6]), row("C", [7, 7, 6]), row("D", [5, 5, 5])];
  const r = { ...round1, advanceMode: "min_score" as const, minScore: 20, advanceCount: null };
  assert.deepEqual(callCut(rows, r).through, ["a", "b", "c"]);
});

test("saves: below the line only, never past the limit", () => {
  const r = top(1, { savesMax: 2 });
  const rows = [
    row("A", [9, 9, 9], { advanced: true }),
    row("B", [8, 8, 8], { advanced: false, saved: true }),
    row("C", [7, 7, 7], { advanced: false }),
    row("D", [6, 6, 6], { advanced: false }),
    row("E", [0, 0, 0], { advanced: false, noShow: true }),
  ];
  assert.match(saveProblem(rows, "a", r)!, /already through/);
  assert.match(saveProblem(rows, "e", r)!, /didn't play/);
  assert.equal(saveProblem(rows, "c", r), null);
  const full = rows.map((x) => (x.djId === "c" ? { ...x, saved: true } : x));
  assert.match(saveProblem(full, "d", r)!, /All 2 saves are used/);
  assert.match(saveProblem(rows, "c", { ...r, savesMax: 0 })!, /no saves/);
  assert.match(saveProblem(rows.map((x) => ({ ...x, advanced: null })), "c", r)!, /Call the cut/);
  assert.deepEqual(full.filter(isOut).map((x) => x.djId), ["d", "e"]);
});

test("steps open one after another", () => {
  assert.deepEqual(nightSteps([], round1, false).map((s) => s.open), [true, false, false, false, false, false]);
  const notIn = [row("A", [null, null, null], { arrived: false })];
  assert.deepEqual(nightSteps(notIn, round1, false).map((s) => s.open), [true, true, false, false, false, false]);
  const scored = [row("A", [1, 2, 3])];
  assert.deepEqual(nightSteps(scored, round1, false).map((s) => s.open), [true, true, true, true, false, false]);
  const cut = [row("A", [1, 2, 3], { advanced: true })];
  assert.deepEqual(nightSteps(cut, round1, false).map((s) => s.open), [true, true, true, true, true, true]);
  assert.equal(nightSteps(cut, round1, true)[5]!.done, true);
});

test("the line-up isn't done while DJs still in are missing, but check-in still opens", () => {
  const some = [row("A", [null, null, null], { arrived: false })];
  const steps = nightSteps(some, round1, false, 2);
  assert.equal(steps[0]!.done, false);
  assert.equal(steps[0]!.todo, "2 DJs still in aren't on the line-up.");
  assert.equal(steps[1]!.open, true);
  assert.equal(nightSteps(some, round1, false, 1)[0]!.todo, "1 DJ still in isn't on the line-up.");
  const all = nightSteps(some, round1, false, 0);
  assert.equal(all[0]!.done, true);
  assert.equal(all[0]!.todo, null);
  // Nobody on it yet: nothing else opens, whatever is missing.
  assert.deepEqual(nightSteps([], round1, false, 5).map((s) => s.open), [true, false, false, false, false, false]);
});

test("round validation", () => {
  const ok = validateRound({
    name: "Round 1", kind: "scored", judges: "3", judge_max: "10", crowd_max: "0",
    vote_points_max: "10", advance_mode: "top_n", advance_count: "12", saves_max: "3",
  });
  assert.equal(ok.ok, true);
  assert.equal(validateRound({ name: "", kind: "scored" }).ok, false);
  assert.equal(validateRound({ name: "X", kind: "scored", judges: "6", judge_max: "10" }).ok, false);
  assert.equal(validateRound({ name: "X", kind: "scored", judges: "3", judge_max: "10", advance_mode: "top_n", advance_count: "0" }).ok, false);
  const tooHigh = validateRound({ name: "X", kind: "scored", judges: "3", judge_max: "10", advance_mode: "min_score", min_score: "31" });
  assert.equal(tooHigh.ok, false);
  const draw = validateRound({ name: "Draw", kind: "draw", judges: "9" });
  assert.equal(draw.ok && draw.value.judges, null);
});

/* ------------------------------------------------ ranking and ties */

test("vote points: exact for ranking, one decimal for showing, exact when frozen", () => {
  assert.equal(exactVotePoints(10, 30, 10), 10 / 3);
  assert.equal(votePoints(10, 30, 10), 3.3);
  const m = votePointsFor(new Map([["a", 30], ["b", 10], ["c", 0]]), 10);
  assert.equal(m.get("a"), 10);
  assert.equal(m.get("b"), 10 / 3);
  assert.equal(m.get("c"), 0);
});

test("ranking uses unrounded vote points: level after rounding is not a tie", () => {
  // 100 and 101 of 300 votes both show as 3.3 points, but they differ.
  const rows = [
    row("A", [8, 8, 8], { votes: 100 }),
    row("B", [8, 8, 8], { votes: 101 }),
    row("Top", [9, 9, 9], { votes: 300 }),
  ];
  const ranked = rankNight(rows, top(2));
  assert.deepEqual(ranked.map((r) => [r.stageName, r.rank]), [["Top", 1], ["B", 2], ["A", 3]]);
  assert.equal(ranked[1]!.exact! > ranked[2]!.exact!, true);
  assert.deepEqual(callCut(rows, top(2)).through, ["top", "b"]);
});

test("tie-breaks: judges' total, then crowd, then raw votes", () => {
  // Level on 25: A got more of it from the judges.
  const crowdOn: RoundRules = { ...top(1), crowdMax: 10, votePointsMax: 0 };
  const judgesFirst = [row("A", [7, 7, 7], { crowd: 4 }), row("B", [6, 6, 6], { crowd: 7 })];
  assert.deepEqual(callCut(judgesFirst, crowdOn).through, ["a"]);

  // Level on 33 with the same judges: A's crowd mark beats B's extra votes.
  const r: RoundRules = { ...top(2), crowdMax: 10, votePointsMax: 10 };
  const crowdNext = [
    row("Top", [10, 10, 10], { crowd: 10, votes: 100 }),
    row("A", [8, 8, 8], { crowd: 5, votes: 40 }), // 24 + 5 + 4
    row("B", [8, 8, 8], { crowd: 4, votes: 50 }), // 24 + 4 + 5
  ];
  assert.deepEqual(callCut(crowdNext, r).through, ["top", "a"]);

  // Judges trade off against votes: level total, judges decide.
  const traded = [
    row("A", [9, 9, 9], { votes: 0 }), // 27 + 0
    row("B", [8, 8, 8], { votes: 30 }), // 24 + 3
    row("Top", [10, 10, 10], { votes: 100 }),
  ];
  assert.deepEqual(callCut(traded, top(2, { votePointsMax: 10 })).through, ["top", "a"]);
});

test("raw votes only break ties when votes count", () => {
  // Votes off: counted raw votes are ignored, so this is a real tie.
  const off: RoundRules = { ...top(1), crowdMax: 10, votePointsMax: 0 };
  const counted = [row("A", [5, 5, 5], { crowd: 3, votes: 9 }), row("B", [5, 5, 5], { crowd: 3, votes: 2 })];
  assert.equal(callCut(counted, off).tie?.tied.length, 2);
  // Votes on but nobody voted: level on everything, flagged.
  const on: RoundRules = { ...off, votePointsMax: 10 };
  const none = [row("A", [5, 5, 5], { crowd: 3, votes: 0 }), row("B", [5, 5, 5], { crowd: 3, votes: 0 })];
  assert.equal(callCut(none, on).tie?.tied.length, 2);
});

test("a tie still level at the line is flagged, never settled, until the admin picks", () => {
  const rows = [
    row("A", [9, 9, 9]),
    row("B", [7, 7, 7]),
    row("C", [7, 7, 7]),
    row("D", [7, 7, 7]),
    row("E", [1, 1, 1]),
  ];
  const r = top(3);
  const flagged = callCut(rows, r);
  assert.deepEqual(flagged.through, []);
  assert.deepEqual(flagged.tie?.tied.map((t) => t.djId), ["b", "c", "d"]);
  assert.equal(flagged.tie?.places, 2);
  assert.match(flagged.problem!, /2 of them go through/);
  // Wrong number of picks, or somebody not in the tie: still refused.
  assert.match(callCut(rows, r, ["b"]).problem!, /Pick exactly 2/);
  assert.match(callCut(rows, r, ["b", "e"]).problem!, /Pick exactly 2/);
  assert.match(callCut(rows, r, ["b", "c", "d"]).problem!, /Pick exactly 2/);
  // The admin's decision goes through as made.
  const decided = callCut(rows, r, ["d", "b"]);
  assert.equal(decided.problem, null);
  assert.deepEqual(decided.through, ["a", "d", "b"]);
  // A tie wholly above the line needs nobody to decide.
  assert.deepEqual(callCut(rows, top(4)).through, ["a", "b", "c", "d"]);
});

test("ranks are shared only when every tie-break is level", () => {
  const rows = [row("A", [5, 5, 5]), row("B", [5, 5, 5]), row("C", [6, 5, 4]), row("D", [9, 9, 9])];
  // C has the same total as A and B; judges' total is the same too, so all share.
  const ranked = rankNight(rows, { ...round1, votePointsMax: 0 });
  assert.deepEqual(ranked.map((r) => [r.stageName, r.rank]), [["D", 1], ["A", 2], ["B", 2], ["C", 2]]);
});

test("min score compares the unrounded total", () => {
  const r = { ...round1, advanceMode: "min_score" as const, minScore: 27.5, advanceCount: null };
  // 24 + 10*350/1000 = 27.5 exactly; 24 + 10*349/1000 = 27.49 shows as 27.5 but is not enough.
  const rows = [
    row("A", [8, 8, 8], { votes: 350 }),
    row("B", [8, 8, 8], { votes: 349 }),
    row("Top", [9, 9, 9], { votes: 1000 }),
  ];
  assert.deepEqual(callCut(rows, r).through, ["top", "a"]);
});

/* ------------------------------------------------------------- saves */

test("save limits: at most 3, none on draw nights or in a final", () => {
  assert.equal(MAX_SAVES, 3);
  assert.equal(savesAllowed(top(1, { savesMax: 3 })), 3);
  assert.equal(savesAllowed(top(1, { savesMax: 9 })), 3);
  assert.equal(savesAllowed(STANDARD_FORMAT[0]!), 0);
  assert.equal(savesAllowed({ kind: "final", savesMax: 3 }), 0);

  const rows = [
    row("A", [9, 9, 9], { advanced: true }),
    row("B", [5, 5, 5], { advanced: false }),
  ];
  assert.match(saveProblem(rows, "b", { ...STANDARD_FORMAT[3]!, savesMax: 3 })!, /A final has no saves/);
  assert.match(saveProblem(rows, "b", { ...STANDARD_FORMAT[0]! })!, /no saves/);

  // A fourth save is refused even if the round was somehow set higher.
  const four = [
    row("A", [9, 9, 9], { advanced: true }),
    ...["B", "C", "D"].map((n) => row(n, [5, 5, 5], { advanced: false, saved: true })),
    row("E", [4, 4, 4], { advanced: false }),
  ];
  assert.match(saveProblem(four, "e", top(1, { savesMax: 10 }))!, /All 3 saves are used/);
});

test("validation: saves 0 to 3, and a final's saves are forced to 0", () => {
  const base = { name: "R", kind: "scored", judges: "3", judge_max: "10", advance_mode: "top_n", advance_count: "4" };
  assert.equal(validateRound({ ...base, saves_max: "3" }).ok, true);
  assert.equal(validateRound({ ...base, saves_max: "4" }).ok, false);
  const final = validateRound({ ...base, kind: "final", saves_max: "3" });
  assert.equal(final.ok && final.value.savesMax, 0);
  assert.match(summarizeRound({ ...STANDARD_FORMAT[3]!, savesMax: 2 }), /no saves$/);
});

test("a round with no saves has no Saves step", () => {
  const cut = [row("A", [1, 2, 3], { advanced: true })];
  const final = nightSteps(cut, STANDARD_FORMAT[3]!, false);
  assert.deepEqual(final.map((s) => s.key), ["lineup", "checkin", "score", "cut", "publish"]);
  assert.equal(final.at(-1)!.open, true);
  assert.equal(nightSteps(cut, round1, false).length, 6);
});

/* ------------------------------------------------- rules and line-up */

test("changed scoring rules are named; name and note aren't rules", () => {
  assert.deepEqual(changedScoringRules(round1, { ...round1, name: "R1", notes: "x" }), []);
  assert.deepEqual(changedScoringRules(round1, { ...round1, judges: 5, savesMax: 1 }), [
    "number of judges",
    "saves",
  ]);
});

test("only the judge boxes a round uses count as scores in use", () => {
  const stray = row("A", [null, null, null, 7]);
  assert.equal(hasScoresInUse(stray, round1), false);
  assert.equal(hasAnyScore(stray), true);
  assert.equal(hasScoresInUse(row("A", [null, 4, null]), round1), true);
  assert.equal(hasScoresInUse(row("A", [null, null, null], { crowd: 3 }), round1), false);
  assert.equal(hasScoresInUse(row("A", [null, null, null], { crowd: 3 }), { ...round1, crowdMax: 5 }), true);
  assert.equal(hasAnyScore(row("A", [null], { votes: null })), false);
});

/* ------------------------------------------------------ vote windows */

const denver = (iso: string) => Date.parse(iso);

test("default vote window: the Friday noon to Monday noon before the night, Denver time", () => {
  // Wednesday Nov 11 2026, 8 PM MST.
  const w = defaultVoteWindow(denver("2026-11-11T20:00:00-07:00"));
  assert.equal(w.opensMs, denver("2026-11-06T12:00:00-07:00"));
  assert.equal(w.closesMs, denver("2026-11-09T12:00:00-07:00"));
  assert.equal(w.closesMs - w.opensMs, 72 * 3_600_000);
});

test("default vote window across the clocks going back is still noon to noon", () => {
  // Wednesday Nov 4 2026: opens Fri Oct 30 noon MDT, closes Mon Nov 2 noon MST.
  const w = defaultVoteWindow(denver("2026-11-04T20:00:00-07:00"));
  assert.equal(w.opensMs, denver("2026-10-30T12:00:00-06:00"));
  assert.equal(w.closesMs, denver("2026-11-02T12:00:00-07:00"));
  assert.equal(w.closesMs - w.opensMs, 73 * 3_600_000);
});

test("default vote window for a Monday night closes that noon; a Monday-morning night gets the week before", () => {
  const evening = defaultVoteWindow(denver("2026-11-09T20:00:00-07:00"));
  assert.equal(evening.closesMs, denver("2026-11-09T12:00:00-07:00"));
  const morning = defaultVoteWindow(denver("2026-11-09T11:00:00-07:00"));
  assert.equal(morning.closesMs, denver("2026-11-02T12:00:00-07:00"));
  // A Saturday night never counts votes cast after it: the weekend before.
  const saturday = defaultVoteWindow(denver("2026-11-14T20:00:00-07:00"));
  assert.equal(saturday.opensMs, denver("2026-11-06T12:00:00-07:00"));
  assert.equal(saturday.closesMs, denver("2026-11-09T12:00:00-07:00"));
});

test("vote window checks and membership", () => {
  const ok = checkVoteWindow("2026-11-06T12:00", "2026-11-09T12:00");
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.value.opensMs, denver("2026-11-06T12:00:00-07:00"));
  assert.equal(checkVoteWindow("2026-11-09T12:00", "2026-11-06T12:00").ok, false);
  assert.equal(checkVoteWindow("2026-11-06T12:00", "").ok, false);
  assert.equal(checkVoteWindow("2026-11-06T12:00", "2027-11-09T12:00").ok, false);
  // Opens inclusive, closes exclusive: a vote at the stroke of noon Monday is out.
  assert.equal(inVoteWindow(ok.value.opensMs, ok.value), true);
  assert.equal(inVoteWindow(ok.value.closesMs - 1, ok.value), true);
  assert.equal(inVoteWindow(ok.value.closesMs, ok.value), false);
  assert.equal(inVoteWindow(ok.value.opensMs - 1, ok.value), false);
});

/* ------------------------------------------- plain words and windows */

test("only scored rounds and finals are one night each", () => {
  assert.equal(isOneNightRound("draw"), false);
  assert.equal(isOneNightRound("scored"), true);
  assert.equal(isOneNightRound("final"), true);
});

test("a top-N that can't cut anybody is flagged", () => {
  assert.match(cutCountWarning(round1, 11)!, /Top 12 go through, but only 11 DJs/);
  assert.match(cutCountWarning(round1, 12)!, /nobody would be cut/);
  assert.equal(cutCountWarning(round1, 13), null);
  assert.equal(cutCountWarning(round1, 0), null);
  assert.equal(cutCountWarning(STANDARD_FORMAT[0]!, 3), null);
  // A final with one winner always cuts (or is a walkover); not flagged.
  assert.equal(cutCountWarning(STANDARD_FORMAT[3]!, 1), null);
  assert.equal(cutCountWarning({ kind: "scored", advanceMode: "min_score", advanceCount: null }, 2), null);
});

test("the cut rule reads in plain words, naming only the tie-breaks in use", () => {
  assert.equal(
    cutRuleText(round1),
    "The top 12 go through. Ties are broken by judges' total, then online votes. Still tied? You pick.",
  );
  assert.equal(
    cutRuleText({ ...round1, crowdMax: 10, votePointsMax: 0 }),
    "The top 12 go through. Ties are broken by judges' total, then crowd score. Still tied? You pick.",
  );
  assert.equal(
    cutRuleText({ ...round1, votePointsMax: 0 }),
    "The top 12 go through. Ties are broken by judges' total. Still tied? You pick.",
  );
  assert.match(cutRuleText(STANDARD_FORMAT[3]!), /^Highest total wins\. /);
  assert.equal(cutRuleText({ ...round1, advanceMode: "min_score", minScore: 20 }), "Everyone scoring 20 or more goes through.");
});

test("the saves hint names the number for staff, and none for a final", () => {
  assert.match(savesHint(round1)!, /up to 3 saves/);
  assert.match(savesHint(round1)!, /never announce the number publicly/);
  assert.equal(savesHint(STANDARD_FORMAT[3]!), null);
  assert.equal(savesHint(STANDARD_FORMAT[0]!), null);
});

test("window state: unset, upcoming, open (opens inclusive), closed (closes exclusive)", () => {
  assert.equal(windowState(null, 10, 5), "unset");
  assert.equal(windowState("not a date", "2026-01-01T00:00:00Z", 5), "unset");
  assert.equal(windowState(10, 20, 9), "upcoming");
  assert.equal(windowState(10, 20, 10), "open");
  assert.equal(windowState(10, 20, 19), "open");
  assert.equal(windowState(10, 20, 20), "closed");
  assert.equal(windowState("2026-11-06T19:00:00Z", "2026-11-09T19:00:00Z", Date.parse("2026-11-07T00:00:00Z")), "open");
});

test("saves stay open (not 'done') while someone who played is below the line and a save is left", () => {
  const r = { ...round1, savesMax: 1 };
  const below = [row("A", [9, 9, 9], { advanced: true }), row("B", [5, 5, 5], { advanced: false })];
  let steps = nightSteps(below, r, false);
  assert.equal(steps[4]!.key, "saves");
  assert.equal(steps[4]!.done, false);
  assert.equal(steps[5]!.open, true, "Publish still opens: saves are optional");
  // The save used: done.
  steps = nightSteps([below[0]!, { ...below[1]!, saved: true }], r, false);
  assert.equal(steps[4]!.done, true);
  // Only a no-show below the line: nobody to save, done.
  steps = nightSteps([below[0]!, row("C", [null, null, null], { advanced: false, arrived: false, noShow: true })], r, false);
  assert.equal(steps[4]!.done, true);
  // Published: done.
  assert.equal(nightSteps(below, r, true)[4]!.done, true);
});

test("night and round names are said once, never nested", () => {
  assert.equal(nightWithRound("Round 2", "Round 2 (Semis)"), "Round 2 (Semis)");
  assert.equal(nightWithRound("Round 1", "Round 1"), "Round 1");
  assert.equal(nightWithRound("The Final", "Final"), "The Final");
  assert.equal(nightWithRound("Night 1", "Semi-final"), "Night 1 · Semi-final");
  assert.equal(nightWithRound("Round 1", "Round 12"), "Round 1 · Round 12");
  assert.equal(nightWithRound("Round 3", ""), "Round 3");
});

test("the called cut is read back from the saved rows, in rank order", () => {
  const before = [row("A", [7, 7, 7]), row("B", [9, 9, 9])];
  assert.equal(cutCalledSummary(before, top(1)), null);
  const called = [
    row("A", [7, 7, 7], { advanced: true }),
    row("B", [9, 9, 9], { advanced: true }),
    row("C", [5, 5, 5], { advanced: false }),
    row("D", [null], { arrived: false, noShow: true, advanced: false }),
  ];
  assert.equal(cutCalledSummary(called, top(2)), "Cut called: 2 through: B, A. 1 below the line.");
  const final = { ...top(1), kind: "final" as const };
  assert.equal(
    cutCalledSummary([row("A", [9, 9, 9], { advanced: true }), row("B", [5, 5, 5], { advanced: false })], final),
    "Result called: A wins. 1 below the line.",
  );
});

/* ------------------------------------------- judges only after the draws */

test("standard format: fans vote only on draw nights; every round after them, and the final, is judges only", () => {
  assert.deepEqual(
    STANDARD_FORMAT.map((r) => [r.kind, r.votePointsMax]),
    [["draw", 0], ["scored", 0], ["scored", 0], ["final", 0]],
  );
  assert.equal(
    summarizeRound(STANDARD_FORMAT[1]!),
    "Quarter Finals · 3 judges out of 10 · judges only · top 12 go through · up to 3 saves",
  );
  assert.ok(STANDARD_FORMAT.every((r) => !roundHasVoting(r)));
  assert.equal(cutRuleText(STANDARD_FORMAT[1]!), "The top 12 go through. Ties are broken by judges' total. Still tied? You pick.");
});

test("Season 2 on: a scored round or the final is judges only, whatever the form sends", () => {
  const form = {
    name: "Round 1", kind: "scored", judges: "3", judge_max: "10", crowd_max: "0",
    vote_points_max: "10", advance_mode: "top_n", advance_count: "12", saves_max: "3",
  };
  const s2 = validateRound(form, 2);
  assert.equal(s2.ok && s2.value.votePointsMax, 0);
  const final = validateRound({ ...form, kind: "final", advance_count: "1" }, 2);
  assert.equal(final.ok && final.value.votePointsMax, 0);
  // Nothing to get wrong: a missing or nonsense votes box is fine too.
  const missing = validateRound({ ...form, vote_points_max: undefined }, 3);
  assert.equal(missing.ok && missing.value.votePointsMax, 0);
  const junk = validateRound({ ...form, vote_points_max: "lots" }, 2);
  assert.equal(junk.ok && junk.value.votePointsMax, 0);
  // A minimum score counts judges and crowd only.
  assert.equal(validateRound({ ...form, advance_mode: "min_score", min_score: "31" }, 2).ok, false);
  // Season 1 (or no season given) is untouched.
  const s1 = validateRound(form, 1);
  assert.equal(s1.ok && s1.value.votePointsMax, 10);
  const none = validateRound(form);
  assert.equal(none.ok && none.value.votePointsMax, 10);
  assert.equal(validateRound({ ...form, vote_points_max: "lots" }).ok, false);
});

test("judges only: draw rounds never; scored and final from Season 2", () => {
  assert.equal(isJudgesOnly("scored", 2), true);
  assert.equal(isJudgesOnly("final", 2), true);
  assert.equal(isJudgesOnly("draw", 2), false);
  assert.equal(isJudgesOnly("scored", 1), false);
  assert.equal(isJudgesOnly("scored", null), false);
  assert.match(JUDGES_ONLY_TEXT, /fans vote only on draw nights/);
});

test("a judges-only night has no voting: no window, no Count votes, ranked on judges and crowd", () => {
  assert.equal(roundHasVoting(STANDARD_FORMAT[1]!), false);
  assert.equal(roundHasVoting(round1), true);
  assert.equal(roundHasVoting({ kind: "draw", votePointsMax: 10 }), false);
  const judgesOnly: RoundRules = { ...STANDARD_FORMAT[1]!, advanceCount: 1, crowdMax: 10 };
  // Votes on the rows are ignored entirely, and the cut never asks for a count.
  const rows = [
    row("A", [8, 8, 8], { crowd: 5, votes: null, votePoints: null }),
    row("B", [8, 8, 8], { crowd: 6, votes: 999, votePoints: 10 }),
  ];
  const ranked = rankNight(rows, judgesOnly);
  assert.deepEqual(ranked.map((r) => [r.stageName, r.total]), [["B", 30], ["A", 29]]);
  assert.deepEqual(callCut(rows, judgesOnly), { through: ["b"], problem: null, tie: null });
});
