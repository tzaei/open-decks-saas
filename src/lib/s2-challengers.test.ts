import assert from "node:assert/strict";
import test from "node:test";

import {
  drawKey,
  assignmentRef,
  autoSplit,
  battleCount,
  BATTLE_SKIP,
  battleDecisions,
  battlePlanned,
  battleStages,
  battleScores,
  battleWinners,
  buildPublicChallengers,
  challengerLine,
  decideBattle,
  djPoints,
  knockoutResult,
  KNOCKOUT_SAVES_PER_NIGHT,
  previewRows,
  savesOf,
  savesUsed,
  simulateBattles,
  layoutChanges,
  moveBattle,
  nightOrder,
  pairSeeds,
  parseTotal,
  placesOnNight,
  publishBattleNight,
  recheckBattle,
  reminderMoment,
  RESULT_FRESH_MS,
  resultMoment,
  seedChallengers,
  settledTieOrder,
  shiftBattle,
  scoreSum,
  sideWords,
  splitSizes,
  suggestNights,
  TICKET_POINTS,
  ticketLine,
  topScore,
  typedTotal,
  DEFAULT_JUDGES,
  judgeCount,
  judgeInputs,
  parseJudgeScore,
  sameJudgeValues,
  MAX_JUDGE_SCORE,
  readJudgeSheet,
  readStoredJudgeScores,
  SCORES_NEEDED,
  sumScores,
  tieOrderFrom,
  unpublishBattleNight,
  type Assignment,
  type Slot,
  type BattleState,
  type DrawNight,
  type PublicBattleRow,
} from "./s2-challengers.ts";

const dj = (djId: string, votes: number, status = "active") => ({ djId, stageName: djId.toUpperCase(), status, votes });

const night1: DrawNight = {
  eventId: "n1",
  label: "Night 1",
  startsAt: "2026-11-05T03:00:00Z",
  djs: [dj("a", 50), dj("b", 30), dj("c", 10), dj("x", 99, "withdrawn")],
};
const night2: DrawNight = {
  eventId: "n2",
  label: "Night 2",
  startsAt: "2026-11-12T03:00:00Z",
  djs: [dj("d", 80), dj("e", 30), dj("f", 5)],
};

/* ---------------------------------------------------------------- seeding */

test("places on a night count only DJs still in, ties shared", () => {
  const n: DrawNight = { ...night1, djs: [dj("a", 9), dj("b", 9), dj("c", 4), dj("z", 50, "eliminated")] };
  assert.deepEqual(
    placesOnNight(n).map((c) => [c.djId, c.place]),
    [
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ],
  );
});

test("seeding: all the #1s, then the #2s, level places by votes on their own night", () => {
  const s = seedChallengers([night2, night1]);
  // #1s: d (80) then a (50); #2s: b (30, Night 1 earlier) then e (30, Night 2); #3s: c (10) then f (5).
  assert.deepEqual(
    s.seeds.map((x) => [x.seed, x.djId]),
    [
      [1, "d"],
      [2, "a"],
      [3, "b"],
      [4, "e"],
      [5, "c"],
      [6, "f"],
    ],
  );
  assert.equal(s.problem, null);
  assert.deepEqual(s.ties, []);
});

test("withdrawn and eliminated DJs get no seed", () => {
  const s = seedChallengers([night1]);
  assert.ok(!s.seeds.some((x) => x.djId === "x"));
});

test("a real tie (same night, same votes) is settled by the draw and never blocks", () => {
  const n: DrawNight = { ...night1, djs: [dj("p", 20), dj("q", 20), dj("r", 5)] };
  const s = seedChallengers([n]);
  assert.equal(s.ties.length, 1);
  assert.equal(s.unresolved, 1);
  assert.equal(s.ties[0]!.resolved, false);
  assert.equal(s.problem, null);
  assert.deepEqual(s.ties[0]!.djs.map((d) => d.djId), ["p", "q"]);
  // The draw's order, the same every time it's worked out (so the preview is what locks).
  const drawn = ["p", "q"].sort((a, b) => drawKey(a) - drawKey(b));
  assert.deepEqual(s.seeds.map((x) => x.djId), [...drawn, "r"]);
  assert.deepEqual(seedChallengers([n]).seeds.map((x) => x.djId), s.seeds.map((x) => x.djId));
  assert.deepEqual(settledTieOrder(s), drawn);
  // The admin's order settles it: q above p.
  const done = seedChallengers([n], ["q", "p"]);
  assert.equal(done.problem, null);
  assert.equal(done.unresolved, 0);
  assert.deepEqual(done.seeds.map((x) => x.djId), ["q", "p", "r"]);
  assert.equal(done.ties[0]!.resolved, true);
  assert.deepEqual(settledTieOrder(done), ["q", "p"]);
  // And the other way round: the admin always wins over the draw.
  assert.deepEqual(seedChallengers([n], ["p", "q"]).seeds.map((x) => x.djId), ["p", "q", "r"]);
});

test("the tie draw favours no name: it doesn't follow the alphabet", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `dj-${String(i).padStart(2, "0")}`);
  const drawn = [...ids].sort((a, b) => drawKey(a) - drawKey(b));
  assert.notDeepEqual(drawn, ids);
  assert.notDeepEqual(drawn, [...ids].reverse());
  assert.equal(drawKey("abc"), drawKey("abc"));
});

test("same place and votes on different nights is not a tie: the earlier night goes first", () => {
  const a: DrawNight = { eventId: "n1", label: "Night 1", startsAt: "2026-11-05T03:00:00Z", djs: [dj("p", 20)] };
  const b: DrawNight = { eventId: "n2", label: "Night 2", startsAt: "2026-11-12T03:00:00Z", djs: [dj("q", 20)] };
  const s = seedChallengers([b, a]);
  assert.deepEqual(s.seeds.map((x) => x.djId), ["p", "q"]);
  assert.deepEqual(s.ties, []);
});

test("tie order from the form: a half-filled tie is dropped and explained", () => {
  const n: DrawNight = { ...night1, djs: [dj("p", 20), dj("q", 20)] };
  const { ties } = seedChallengers([n]);
  assert.deepEqual(tieOrderFrom(["q", "p"], ties), { order: ["q", "p"], problems: [] });
  assert.deepEqual(tieOrderFrom(["", ""], ties), { order: [], problems: [] });
  const bad = tieOrderFrom(["q", "q"], ties);
  assert.deepEqual(bad.order, []);
  assert.equal(bad.problems.length, 1);
});

test("fewer than two DJs can't make battles", () => {
  const s = seedChallengers([{ ...night1, djs: [dj("a", 1)] }]);
  assert.match(s.problem ?? "", /At least two/);
});

/* ---------------------------------------------------------------- pairings */

test("pairings: top v bottom, meeting in the middle", () => {
  assert.deepEqual(pairSeeds(6), [
    { position: 1, a: 1, b: 6 },
    { position: 2, a: 2, b: 5 },
    { position: 3, a: 3, b: 4 },
  ]);
  assert.equal(pairSeeds(40).length, 20);
  assert.deepEqual(pairSeeds(40)[0], { position: 1, a: 1, b: 40 });
  assert.deepEqual(pairSeeds(40).at(-1), { position: 20, a: 20, b: 21 });
});

test("an odd field: no bye, the three lowest seeds play one three-way, last", () => {
  const p73 = pairSeeds(73);
  assert.equal(p73.length, 36);
  assert.deepEqual(p73[0], { position: 1, a: 1, b: 70 });
  assert.deepEqual(p73[34], { position: 35, a: 35, b: 36 });
  assert.deepEqual(p73.at(-1), { position: 36, a: 71, b: 72, c: 73 });
  assert.equal(p73.filter((p) => p.c !== undefined).length, 1);
  assert.deepEqual(pairSeeds(7), [
    { position: 1, a: 1, b: 4 },
    { position: 2, a: 2, b: 3 },
    { position: 3, a: 5, b: 6, c: 7 },
  ]);
  assert.deepEqual(pairSeeds(3), [{ position: 1, a: 1, b: 2, c: 3 }]);
  assert.deepEqual(pairSeeds(5), [
    { position: 1, a: 1, b: 2 },
    { position: 2, a: 3, b: 4, c: 5 },
  ]);
  assert.deepEqual(pairSeeds(1), []);
  assert.deepEqual(pairSeeds(0), []);
});

test("an even field is unchanged", () => {
  assert.deepEqual(pairSeeds(4), [
    { position: 1, a: 1, b: 4 },
    { position: 2, a: 2, b: 3 },
  ]);
  assert.deepEqual(pairSeeds(2), [{ position: 1, a: 1, b: 2 }]);
});

test("every DJ is in exactly one battle, and n/2 rounded down battles", () => {
  for (const n of [2, 3, 4, 5, 9, 10, 39, 40, 73]) {
    const seen = pairSeeds(n).flatMap((p) => [p.a, p.b, ...(p.c === undefined ? [] : [p.c])]);
    assert.deepEqual([...seen].sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i + 1), `n=${n}`);
    assert.equal(battleCount(n), pairSeeds(n).length, `n=${n}`);
    assert.equal(battleCount(n), Math.floor(n / 2), `n=${n}`);
  }
  assert.equal(battleCount(1), 0);
});

/* ---------------------------------------------------------- the schedule */

test("how many nights to suggest: about 12 battles a night at most", () => {
  assert.equal(suggestNights(0), 0);
  assert.equal(suggestNights(8), 1);
  assert.equal(suggestNights(12), 1);
  assert.equal(suggestNights(19), 2);
  assert.equal(suggestNights(24), 2);
  assert.equal(suggestNights(30), 3);
});

test("split sizes are even, earlier nights take the extra", () => {
  assert.deepEqual(splitSizes(19, 2), [10, 9]);
  assert.deepEqual(splitSizes(20, 3), [7, 7, 6]);
  assert.deepEqual(splitSizes(5, 0), []);
});

test("auto-split goes in seed order: the top seeds' battles on the first night", () => {
  const ids = ["b1", "b2", "b3", "b4", "b5"];
  const layout = autoSplit(ids, ["w1", "w2"]);
  // Dealt in a snake (b1→w1, b2→w2, b3→w2, b4→w1, b5→w1), each night strongest first.
  assert.deepEqual(nightOrder(layout, "w1").map((s) => s.id), ["b1", "b4", "b5"]);
  assert.deepEqual(nightOrder(layout, "w2").map((s) => s.id), ["b2", "b3"]);
  assert.deepEqual(nightOrder(layout, "w2").map((s) => s.position), [1, 2]);
  assert.deepEqual(autoSplit(["b1"], []), [{ id: "b1", eventId: null, position: 1 }]);
});

test("36 Knockout battles over 3 nights: 12 each, the top DJs spread out, strength level", () => {
  const ids = Array.from({ length: 36 }, (_, i) => `b${i + 1}`);
  const layout = autoSplit(ids, ["n1", "n2", "n3"]);
  const nights = ["n1", "n2", "n3"].map((n) => nightOrder(layout, n).map((s) => Number(s.id.slice(1))));
  assert.deepEqual(nights.map((x) => x.length), [12, 12, 12]);
  // The top three battles land on three different nights, and so do the bottom three.
  for (const group of [[1, 2, 3], [34, 35, 36]]) {
    assert.deepEqual(new Set(group.map((b) => nights.findIndex((x) => x.includes(b)))).size, 3);
  }
  // Every night has the same total seed strength (snake deal), and opens with its best battle.
  const sums = nights.map((x) => x.reduce((a, b) => a + b, 0));
  assert.ok(Math.max(...sums) - Math.min(...sums) <= 3, String(sums));
  for (const x of nights) assert.equal(x[0], Math.min(...x));
});

test("moving a battle puts it last on the new night and closes up the old one", () => {
  const layout: Slot[] = [
    { id: "b1", eventId: "w1", position: 1 },
    { id: "b2", eventId: "w1", position: 2 },
    { id: "b3", eventId: "w2", position: 1 },
    { id: "b4", eventId: "w2", position: 2 },
  ];
  const moved = moveBattle(layout, "b1", "w2");
  assert.deepEqual(nightOrder(moved, "w1").map((s) => [s.id, s.position]), [["b2", 1]]);
  assert.deepEqual(nightOrder(moved, "w2").map((s) => [s.id, s.position]), [
    ["b3", 1],
    ["b4", 2],
    ["b1", 3],
  ]);
  assert.deepEqual(layoutChanges(layout, moved).map((s) => s.id).sort(), ["b1", "b2"]);
  // Moving to where it already is changes nothing.
  assert.deepEqual(layoutChanges(layout, moveBattle(layout, "b3", "w2")), []);
});

test("reordering swaps with the neighbour and stops at the ends", () => {
  const layout: Slot[] = ["b1", "b2", "b3"].map((id, i) => ({ id, eventId: "w1", position: i + 1 }));
  const down = shiftBattle(layout, "b1", 1);
  assert.deepEqual(nightOrder(down, "w1").map((s) => s.id), ["b2", "b1", "b3"]);
  const up = shiftBattle(down, "b3", -1);
  assert.deepEqual(nightOrder(up, "w1").map((s) => s.id), ["b2", "b3", "b1"]);
  assert.deepEqual(layoutChanges(up, shiftBattle(up, "b2", -1)), []);
});

/* ------------------------------------------------------------- results */

test("a judges' total as typed: blank is not entered yet", () => {
  assert.deepEqual(parseTotal(""), { ok: true, value: null });
  assert.deepEqual(parseTotal(" 27 "), { ok: true, value: 27 });
  assert.deepEqual(parseTotal("27,5"), { ok: true, value: 27.5 });
  assert.equal(parseTotal("-3").ok, false);
  assert.equal(parseTotal("ten").ok, false);
});

test("deciding a battle: the judges' totals are required, the top score wins", () => {
  // No scores, or only some: nothing is decided, whatever is picked.
  for (const [a, b, pick] of [
    [null, null, "b"],
    [null, null, null],
    [26, null, "a"],
    [null, 26, null],
  ] as const) {
    const r = decideBattle(a, b, pick);
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.problem : "", /every judge's score/);
  }
  assert.deepEqual(decideBattle(28, 25, null), { ok: true, winner: "a" });
  assert.deepEqual(decideBattle(28, 25, "a"), { ok: true, winner: "a" });
  // A pick against the points is refused.
  const wrong = decideBattle(28, 25, "b");
  assert.equal(wrong.ok, false);
  assert.match(!wrong.ok ? wrong.problem : "", /28 to 25/);
  // Level: the judges pick, and the page is told who is tied.
  const level = decideBattle(26, 26, null);
  assert.equal(level.ok, false);
  assert.deepEqual(!level.ok ? level.tie : null, { at: 26, sides: ["a", "b"] });
  assert.match(!level.ok ? level.problem : "", /Tied at 26/);
  assert.deepEqual(decideBattle(26, 26, "b"), { ok: true, winner: "b" });
  assert.equal(decideBattle(28, 25, "c").ok, false); // no third DJ in a battle of two
});

test("deciding the three-way: one top score wins, a tie at the top is the judges' pick", () => {
  const three = (c: number | null) => ({ scoreC: c });
  // The single top total wins, picked or not.
  assert.deepEqual(decideBattle(24, 26, null, three(28)), { ok: true, winner: "c" });
  assert.deepEqual(decideBattle(24, 29, "b", three(28)), { ok: true, winner: "b" });
  // A pick against the points is refused.
  const wrong = decideBattle(24, 26, "a", three(28));
  assert.equal(wrong.ok, false);
  assert.match(!wrong.ok ? wrong.problem : "", /28 to 26 to 24/);
  // Level at the top: the pick has to be one of the two on top.
  const level = decideBattle(27, 27, null, three(20));
  assert.equal(level.ok, false);
  assert.deepEqual(!level.ok ? level.tie : null, { at: 27, sides: ["a", "b"] });
  assert.deepEqual(decideBattle(27, 27, "b", three(20)), { ok: true, winner: "b" });
  const notTied = decideBattle(27, 27, "c", three(20));
  assert.equal(notTied.ok, false);
  assert.match(!notTied.ok ? notTied.problem : "", /tied at the top/);
  assert.deepEqual(decideBattle(25, 25, "c", three(25)), { ok: true, winner: "c" });
  // Every DJ's total is needed.
  for (const [a, b, c] of [
    [27, 25, null],
    [27, null, 25],
    [null, null, null],
  ] as const) {
    const r = decideBattle(a, b, "a", three(c));
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.problem : "", /every judge's score/);
  }
});

/* -------------------------------------------------------- judges' scores */

test("how many judges: 3 unless the night says 1 to 9", () => {
  assert.equal(DEFAULT_JUDGES, 3);
  assert.equal(judgeCount(null), 3);
  assert.equal(judgeCount(undefined), 3);
  assert.equal(judgeCount(5), 5);
  assert.equal(judgeCount("4"), 4);
  assert.equal(judgeCount(0), 3);
  assert.equal(judgeCount(10), 3);
  assert.equal(judgeCount(2.5), 3);
});

test("one judge's score as typed", () => {
  assert.deepEqual(parseJudgeScore(""), { ok: true, value: null });
  assert.deepEqual(parseJudgeScore(" 9 "), { ok: true, value: 9 });
  assert.deepEqual(parseJudgeScore("8,5"), { ok: true, value: 8.5 });
  assert.equal(parseJudgeScore("-3").ok, false);
  assert.equal(parseJudgeScore("nine").ok, false);
  assert.equal(parseJudgeScore("1000").ok, false);
});

test("judges' scores add up to the total, live as they're typed", () => {
  assert.equal(sumScores([9, 8, 9]), 26);
  assert.equal(sumScores([8.5, 8.7]), 17.2);
  assert.equal(typedTotal(["9", "8", "9"], 3), 26);
  assert.equal(typedTotal(["9", "", "9"], 3), null);
  assert.equal(typedTotal(["9", "8"], 3), null);
  assert.equal(typedTotal(["9", "x", "9"], 3), null);
  assert.equal(typedTotal(["9", "8", "9", "7"], 3), 26); // a box past tonight's judges is ignored
});

test("reading a battle's judge boxes: every judge, every DJ", () => {
  const ok = readJudgeSheet({ a: ["9", "8", "9"], b: ["7", "8,5", "8"] }, 3, false);
  assert.deepEqual(ok, { ok: true, scores: { a: [9, 8, 9], b: [7, 8.5, 8] }, totals: { a: 26, b: 23.5, c: null } });
  const blank = readJudgeSheet({ a: ["9", "8", "9"], b: ["7", "", "8"] }, 3, false);
  assert.deepEqual(blank, { ok: false, message: "Type a score for every judge.", side: "b", judge: 1 });
  const bad = readJudgeSheet({ a: ["9", "eight"], b: ["7", "8"] }, 2, false);
  assert.equal(bad.ok, false);
  assert.match(!bad.ok ? bad.message : "", /a number/);
  // The three-way needs the third DJ's too.
  assert.equal(readJudgeSheet({ a: ["9"], b: ["8"] }, 1, true).ok, false);
  const three = readJudgeSheet({ a: ["9"], b: ["8"], c: ["10"] }, 1, true);
  assert.deepEqual(three.ok ? three.totals : null, { a: 9, b: 8, c: 10 });
});

test("saved judge scores fill the boxes; older totals and a changed judge count are handled", () => {
  assert.deepEqual(readStoredJudgeScores({ a: [9, 8], b: [7, 8] }), { a: [9, 8], b: [7, 8] });
  assert.deepEqual(readStoredJudgeScores({ a: [9], b: [7], c: [8] }), { a: [9], b: [7], c: [8] });
  assert.equal(readStoredJudgeScores(null), null);
  assert.equal(readStoredJudgeScores({ a: [9, "x"], b: [7] }), null);
  assert.equal(readStoredJudgeScores([1, 2]), null);

  assert.deepEqual(judgeInputs([9, 8, 9], 26, 3), { values: ["9", "8", "9"], note: null });
  assert.deepEqual(judgeInputs([9, 8], 17, 3), { values: ["9", "8", ""], note: "resized" });
  assert.deepEqual(judgeInputs([9, 8, 9], 26, 2), { values: ["9", "8"], note: "resized" });
  assert.deepEqual(judgeInputs(null, 26, 3), { values: ["26", "", ""], note: "total-only" });
  assert.deepEqual(judgeInputs(null, 26, 1), { values: ["26"], note: null });
  assert.deepEqual(judgeInputs(null, null, 2), { values: ["", ""], note: null });
});

test("the top score and who has it", () => {
  assert.deepEqual(topScore([{ side: "a", score: 30 }, { side: "b", score: 28 }]), { at: 30, sides: ["a"] });
  assert.deepEqual(topScore([{ side: "a", score: 30 }, { side: "b", score: 30 }, { side: "c", score: 2 }]), {
    at: 30,
    sides: ["a", "b"],
  });
  assert.equal(topScore([{ side: "a", score: 30 }, { side: "b", score: null }]), null);
});

/* ---------------------------------------------------------- door tickets */

test("door tickets are 2 points each, added to the judges' total", () => {
  assert.equal(TICKET_POINTS, 2);
  const s = battleScores({ a: 20, b: 24 }, { a: 3, b: 0 });
  assert.deepEqual(s, [
    { side: "a", judges: 20, tickets: 3, door: 6, score: 26 },
    { side: "b", judges: 24, tickets: 0, door: 0, score: 24 },
  ]);
  assert.equal(scoreSum(s[0]!), "20 + 6 = 26");
  assert.equal(scoreSum(s[1]!), "24");
  assert.equal(ticketLine(3), "3 tickets · +6");
  assert.equal(ticketLine(1), "1 ticket · +2");
  assert.equal(ticketLine(0), "0 tickets");
  assert.equal(sideWords("GRVF", s[0]!), "GRVF: judges 20 + door 6 = 26 points");
  assert.equal(sideWords("KALEIDO", s[1]!, true), "KALEIDO: judges 24 + door 0 = 24 points");
  assert.equal(sideWords("KALEIDO", s[1]!), "KALEIDO: judges 24 points");
  assert.equal(sideWords("GRVF", { side: "a", judges: null, tickets: 3, door: 6, score: null }), "GRVF: 3 tickets · +6 points");
  // No totals yet: door points still show, the score waits for the judges.
  assert.deepEqual(battleScores({ a: null, b: null }, { a: 2, b: 1 })[0], { side: "a", judges: null, tickets: 2, door: 4, score: null });
  // Absent tickets count as none.
  assert.equal(battleScores({ a: 20, b: 20, c: 20 }, null, true)[2]!.score, 20);
});

test("a battle with door tickets still needs the judges' totals", () => {
  const t = { a: 1, b: 0 };
  for (const pick of ["a", "b", null] as const) {
    const r = decideBattle(null, null, pick, null, t);
    assert.equal(r.ok, false);
    assert.equal(!r.ok ? r.problem : "", SCORES_NEEDED);
  }
  // Tickets on the third DJ of the three-way count too.
  assert.equal(decideBattle(null, null, "a", { scoreC: null }, { a: 0, b: 0, c: 2 }).ok, false);
});

test("door tickets can flip the winner", () => {
  // 24 to 20 on the judges, but 3 tickets put A on 26.
  assert.deepEqual(decideBattle(20, 24, null, null, { a: 3, b: 0 }), { ok: true, winner: "a" });
  const wrong = decideBattle(20, 24, "b", null, { a: 3, b: 0 });
  assert.equal(wrong.ok, false);
  assert.match(!wrong.ok ? wrong.problem : "", /with door tickets added \(26 to 24\)/);
  // Without the tickets B would have won.
  assert.deepEqual(decideBattle(20, 24, null), { ok: true, winner: "b" });
});

test("level at the top after door tickets: the judges' pick decides", () => {
  // 22 + 4 = 26 and 26 + 0 = 26.
  const level = decideBattle(22, 26, null, null, { a: 2, b: 0 });
  assert.equal(level.ok, false);
  assert.match(!level.ok ? level.problem : "", /Tied at 26 with door tickets added/);
  assert.deepEqual(decideBattle(22, 26, "a", null, { a: 2, b: 0 }), { ok: true, winner: "a" });
  assert.deepEqual(decideBattle(22, 26, "b", null, { a: 2, b: 0 }), { ok: true, winner: "b" });
});

test("the three-way with door tickets: top combined score wins, level on top goes to the tap", () => {
  const c = (scoreC: number | null) => ({ scoreC });
  // Judges 24, 26, 25; tickets 0, 0, 1: C on 27 wins.
  assert.deepEqual(decideBattle(24, 26, null, c(25), { a: 0, b: 0, c: 1 }), { ok: true, winner: "c" });
  assert.equal(decideBattle(24, 26, "b", c(25), { a: 0, b: 0, c: 1 }).ok, false);
  // A 24 + 2 = 26, B 26, C 20 + 4 = 24: A and B level on top.
  const t = { a: 1, b: 0, c: 2 };
  assert.equal(decideBattle(24, 26, null, c(20), t).ok, false);
  assert.deepEqual(decideBattle(24, 26, "a", c(20), t), { ok: true, winner: "a" });
  const notTop = decideBattle(24, 26, "c", c(20), t);
  assert.equal(notTop.ok, false);
  assert.match(!notTop.ok ? notTop.problem : "", /tied at the top \(26 to 26 to 24\)/);
  // Totals still all three or none.
  assert.equal(decideBattle(24, null, "a", c(20), t).ok, false);
});

test("publish checks every winner again: tickets added after the pick", () => {
  const base: BattleState = { id: "x", eventId: "w1", a: "s1", b: "s2", winner: "s2", publishedAt: null, loserPrior: null };
  // Picked on totals 20 to 24; then A's people turned up: 3 tickets.
  const after = { ...base, scoreA: 20, scoreB: 24, ticketsA: 3, ticketsB: 0 };
  assert.match(recheckBattle(after) ?? "", /26 to 24/);
  const r = publishBattleNight([after], new Map(), "w1", "now");
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.problem : "", /1 battle needs checking/);
  // Decided before judges' scores were required (no totals): publish refuses it.
  assert.match(recheckBattle(base) ?? "", /No judges' scores are saved/);
  assert.match(recheckBattle({ ...base, ticketsB: 1 }) ?? "", /No judges' scores are saved/);
  // Still standing: publish goes ahead.
  assert.equal(recheckBattle({ ...after, ticketsB: 2 }), null);
  assert.ok(publishBattleNight([{ ...after, ticketsB: 2 }], new Map(), "w1", "now").ok);
  // The three-way's third DJ.
  const three: BattleState = { ...base, c: "s3", winner: "s3", scoreA: 25, scoreB: 25, scoreC: 24, ticketsC: 1 };
  assert.equal(recheckBattle(three), null);
  assert.ok(recheckBattle({ ...three, ticketsA: 1 }));
});

/* ------------------------------------------------------ publish and undo */

// Every decided battle carries its judges' totals, the winner on top: publish needs them.
const battles: BattleState[] = [
  { id: "bye", eventId: null, a: "s1", b: null, winner: "s1", publishedAt: "locked", loserPrior: null },
  { id: "x", eventId: "w1", a: "s2", b: "s5", winner: "s5", publishedAt: null, loserPrior: null, scoreA: 24, scoreB: 27 },
  { id: "y", eventId: "w1", a: "s3", b: "s4", winner: "s3", publishedAt: null, loserPrior: null, scoreA: 28, scoreB: 25 },
];

test("publishing marks the losers out, and undo puts back exactly that", () => {
  const statuses = new Map([
    ["s1", "active"],
    ["s2", "active"],
    ["s3", "active"],
    ["s4", "withdrawn"],
    ["s5", "active"],
  ]);
  const pub = publishBattleNight(battles, statuses, "w1", "now");
  assert.ok(pub.ok);
  if (!pub.ok) return;
  assert.deepEqual(pub.changed, ["s2"]); // s4 had already withdrawn: left as it was
  assert.equal(pub.statuses.get("s2"), "eliminated");
  assert.equal(pub.statuses.get("s4"), "withdrawn");
  assert.deepEqual(pub.through, ["s5", "s3"]);
  assert.equal(publishBattleNight(pub.battles, pub.statuses, "w1", "again").ok, false);

  // Someone reinstated s2 by hand after publishing: undo leaves them alone.
  const undo = unpublishBattleNight(pub.battles, pub.statuses, "w1");
  assert.ok(undo.ok);
  if (!undo.ok) return;
  assert.deepEqual(undo.changed, ["s2"]);
  assert.deepEqual([...undo.statuses], [...statuses]);
  assert.ok(undo.battles.filter((b) => b.eventId === "w1").every((b) => !b.publishedAt && b.winner));
  assert.equal(unpublishBattleNight(undo.battles, undo.statuses, "w1").ok, false);
});

test("publishing needs a winner for every battle", () => {
  const open = battles.map((b) => (b.id === "y" ? { ...b, winner: null } : b));
  const r = publishBattleNight(open, new Map(), "w1", "now");
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.problem : "", /1 still to go/);
});

test("who's through to the Quarter Finals: the bye and published winners", () => {
  assert.deepEqual(battleWinners(battles), { through: ["s1"], waiting: 2 });
  const pub = publishBattleNight(battles, new Map(), "w1", "now");
  assert.ok(pub.ok);
  if (pub.ok) assert.deepEqual(battleWinners(pub.battles), { through: ["s1", "s5", "s3"], waiting: 0 });
});

const withThree: BattleState[] = [
  { id: "x", eventId: "w1", a: "s1", b: "s4", winner: "s1", publishedAt: null, loserPrior: null, scoreA: 28, scoreB: 25 },
  // A three-way level at the top on 27: the judges' pick (s6, or s7 below) stands.
  { id: "t", eventId: "w1", a: "s5", b: "s6", c: "s7", winner: "s6", publishedAt: null, loserPrior: null, scoreA: 24, scoreB: 27, scoreC: 27 },
];

test("the three-way: publish marks both losers out, undo puts both back", () => {
  const statuses = new Map(["s1", "s4", "s5", "s6", "s7"].map((id) => [id, "active"]));
  const pub = publishBattleNight(withThree, statuses, "w1", "now");
  assert.ok(pub.ok);
  if (!pub.ok) return;
  assert.deepEqual(pub.changed, ["s4", "s5", "s7"]);
  assert.deepEqual(pub.through, ["s1", "s6"]);
  for (const id of ["s4", "s5", "s7"]) assert.equal(pub.statuses.get(id), "eliminated");
  assert.equal(pub.statuses.get("s6"), "active");
  const t = pub.battles.find((b) => b.id === "t")!;
  assert.deepEqual(t.losersPrior, { s5: "active", s7: "active" });
  assert.equal(t.loserPrior, "active");
  assert.deepEqual(battleWinners(pub.battles), { through: ["s1", "s6"], waiting: 0 });

  // s7 was changed by hand since: undo leaves them alone.
  const hand = new Map(pub.statuses).set("s7", "withdrawn");
  const undo = unpublishBattleNight(pub.battles, hand, "w1");
  assert.ok(undo.ok);
  if (!undo.ok) return;
  assert.deepEqual(undo.changed, ["s4", "s5"]);
  assert.equal(undo.statuses.get("s5"), "active");
  assert.equal(undo.statuses.get("s7"), "withdrawn");
  assert.ok(undo.battles.every((b) => !b.publishedAt && !b.losersPrior && b.winner));
});

test("the three-way: the winner has to be one of its three", () => {
  const r = publishBattleNight(
    withThree.map((b) => (b.id === "t" ? { ...b, winner: "s1" } : b)),
    new Map(),
    "w1",
    "now",
  );
  assert.equal(r.ok, false);
  const c = publishBattleNight(withThree.map((b) => (b.id === "t" ? { ...b, winner: "s7" } : b)), new Map(), "w1", "now");
  assert.ok(c.ok);
  if (c.ok) assert.deepEqual(c.through, ["s1", "s7"]);
});

test("a battle published before 0052 (loserPrior only) still undoes", () => {
  const old: BattleState[] = [{ id: "x", eventId: "w1", a: "s1", b: "s4", winner: "s1", publishedAt: "then", loserPrior: "active" }];
  const undo = unpublishBattleNight(old, new Map([["s4", "eliminated"]]), "w1");
  assert.ok(undo.ok);
  if (undo.ok) assert.deepEqual(undo.changed, ["s4"]);
});

/* -------------------------------------------------------------- emails */

const WED = "2026-11-26T03:00:00Z"; // Wed Nov 25, 8 PM Denver
const DOORS = "2026-11-26T03:00:00Z";
const confirmed = Date.parse("2026-11-17T18:00:00Z");
const me: Assignment = { djId: "s2", eventId: "w1", startsAt: WED, doorsAt: DOORS, opponentId: "s5" };

test("the reminder is 10 AM Denver on the battle day, good until doors", () => {
  const r = reminderMoment(WED, DOORS);
  assert.equal(r.seq, 20261125);
  assert.equal(new Date(r.at).toISOString(), "2026-11-25T17:00:00.000Z");
  assert.equal(r.until, Date.parse(DOORS));
});

test("confirming sends the battle email once, then the reminder on the day", () => {
  const stages = battleStages(me, [], confirmed);
  assert.deepEqual(
    stages.map((s) => [s.kind, s.seq]),
    [
      ["challenger_battle", 0],
      ["challenger_reminder", 20261125],
    ],
  );
  assert.equal(stages[0]!.ref, assignmentRef(me));
  const now = confirmed + 3600_000;
  assert.deepEqual(
    battleDecisions(stages, [], now).map((d) => [d.stage.kind, d.action]),
    [["challenger_battle", "send"]],
  );
  // Once it's in the log, nothing more until the morning of.
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) }];
  assert.deepEqual(battleDecisions(battleStages(me, sent, confirmed), sent, now), []);
  const morning = Date.parse("2026-11-25T17:30:00Z");
  assert.deepEqual(
    battleDecisions(battleStages(me, sent, confirmed), sent, morning).map((d) => [d.stage.kind, d.action]),
    [["challenger_reminder", "send"]],
  );
});

test("a moved battle sends one corrected email, and only once", () => {
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) }];
  const moved: Assignment = { ...me, eventId: "w2", startsAt: "2026-12-03T03:00:00Z", doorsAt: "2026-12-03T03:00:00Z" };
  const stages = battleStages(moved, sent, confirmed);
  assert.deepEqual(stages[0], {
    kind: "challenger_moved",
    seq: 1,
    at: confirmed,
    // Changes are emailed until 10 AM Denver on the battle day (Dec 2), not up to the start.
    until: Date.parse("2026-12-02T17:00:00Z"),
    ref: "w2|s5",
    lateReason: BATTLE_SKIP.sameDay,
  });
  // New opponent on the same night counts too.
  assert.equal(battleStages({ ...me, opponentId: "s9" }, sent, confirmed)[0]!.kind, "challenger_moved");
  // Logged: no second correction.
  const after = [...sent, { kind: "challenger_moved", seq: 1, status: "sent", ref: "w2|s5" }];
  assert.ok(!battleStages(moved, after, confirmed).some((s) => s.kind !== "challenger_reminder"));
  // Moved back: a second correction.
  assert.deepEqual(battleStages(me, after, confirmed)[0]!.seq, 2);
});

test("a change on the night itself isn't emailed, a move to a later night is", () => {
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) }];
  const tonight: Assignment = { ...me, eventId: "w2", startsAt: "2026-12-03T03:00:00Z", doorsAt: "2026-12-03T03:00:00Z" };
  const evening = Date.parse("2026-12-03T02:40:00Z"); // 7:40 PM Denver, Dec 2
  const d = battleDecisions(battleStages(tonight, sent, confirmed), sent, evening);
  const moved = d.find((x) => x.stage.kind === "challenger_moved")!;
  assert.equal(moved.action, "skip");
  assert.equal(moved.reason, BATTLE_SKIP.sameDay);
  // Moved on the night to Dec 16: still told, once.
  const later: Assignment = { ...tonight, eventId: "w4", startsAt: "2026-12-17T03:00:00Z", doorsAt: "2026-12-17T03:00:00Z" };
  assert.deepEqual(
    battleDecisions(battleStages(later, sent, confirmed), sent, evening).map((x) => [x.stage.kind, x.action]),
    [["challenger_moved", "send"]],
  );
});

test("switched off or too late is logged as skipped, never sent", () => {
  const stages = battleStages(me, [], confirmed);
  const off = battleDecisions(stages, [], confirmed + 1000, (k) => k !== "challenger_battle");
  assert.deepEqual(off.map((d) => [d.action, d.reason?.slice(0, 9)]), [["skip", "Not sent:"]]);
  const late = battleDecisions(stages, [], Date.parse(WED) + 1000);
  assert.ok(late.every((d) => d.action === "skip"));
});

test("a failed battle email is tried once more", () => {
  const failed = [{ kind: "challenger_battle", seq: 0, status: "failed", attempts: 1, ref: assignmentRef(me) }];
  const d = battleDecisions(battleStages(me, failed, confirmed), failed, confirmed + 1000);
  assert.deepEqual(d.map((x) => x.action), ["retry"]);
  const twice = [{ ...failed[0]!, attempts: 2 }];
  assert.deepEqual(battleDecisions(battleStages(me, twice, confirmed), twice, confirmed + 1000), []);
});

test("the three-way: each DJ's ref names both opponents, the same whichever order", () => {
  const a: Assignment = { djId: "s71", eventId: "w1", startsAt: WED, doorsAt: DOORS, opponentId: "s72", secondOpponentId: "s73" };
  const swapped: Assignment = { ...a, opponentId: "s73", secondOpponentId: "s72" };
  assert.equal(assignmentRef(a), "w1|s72+s73");
  assert.equal(assignmentRef(swapped), assignmentRef(a));
  // A battle of two keeps the ref it always had.
  assert.equal(assignmentRef(me), "w1|s5");
  assert.equal(assignmentRef({ ...me, secondOpponentId: null }), "w1|s5");
  // Told once, the same battle is not "moved".
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(a) }];
  assert.deepEqual(
    battleStages(swapped, sent, confirmed).map((s) => s.kind),
    ["challenger_reminder"],
  );
  // A new second opponent is.
  assert.deepEqual(
    battleStages({ ...a, secondOpponentId: "s70" }, sent, confirmed).map((s) => s.kind),
    ["challenger_moved", "challenger_reminder"],
  );
});

test("a legacy bye gets one email and no reminder", () => {
  const bye: Assignment = { djId: "s1", eventId: null, startsAt: null, doorsAt: null, opponentId: null };
  const stages = battleStages(bye, [], confirmed);
  assert.deepEqual(stages.map((s) => [s.kind, s.ref]), [["challenger_battle", "bye"]]);
  assert.equal(stages[0]!.until, Number.POSITIVE_INFINITY);
});

test("Coming up: due now, then the reminder, with switches and pause", () => {
  const stages = battleStages(me, [], confirmed);
  const on = { challenger_battle: true, challenger_moved: true, challenger_reminder: true, challenger_result: true };
  const now = confirmed + 1000;
  assert.deepEqual(
    battlePlanned(stages, [], now, { paused: false, on }).map((p) => [p.stage.kind, p.state]),
    [
      ["challenger_battle", "due"],
      ["challenger_reminder", "scheduled"],
    ],
  );
  assert.deepEqual(
    battlePlanned(stages, [], now, { paused: true, on }).map((p) => p.state),
    ["paused", "paused"],
  );
  const skipped = [{ kind: "challenger_reminder", seq: 20261125, status: "skipped" }];
  assert.deepEqual(
    battlePlanned(stages, skipped, now, { paused: false, on: { ...on, challenger_battle: false } }).map((p) => p.state),
    ["skipped"],
  );
});

/* ------------------------------------------------------- the result email */

const PUBLISHED = "2026-11-26T06:30:00Z"; // 11:30 PM Denver, the night of the battle
const HOUR_MS = 3_600_000;
const won: Assignment = { ...me, result: { publishedAt: PUBLISHED, through: true } };
const lost: Assignment = { djId: "s5", eventId: "w1", startsAt: WED, doorsAt: DOORS, opponentId: "s2", result: { publishedAt: PUBLISHED, through: false } };

test("the result is due exactly an hour after publish, seq 1, good for 7 days", () => {
  const r = resultMoment(PUBLISHED)!;
  assert.equal(r.seq, 1);
  assert.equal(r.at, Date.parse(PUBLISHED) + HOUR_MS);
  assert.equal(r.until, r.at + RESULT_FRESH_MS);
  assert.equal(RESULT_FRESH_MS, 7 * 24 * HOUR_MS);
  assert.equal(resultMoment("not a date"), null);
  const stages = battleStages(won, [], confirmed);
  assert.deepEqual(stages.map((s) => [s.kind, s.seq, s.at]), [["challenger_result", 1, Date.parse(PUBLISHED) + HOUR_MS]]);
  assert.equal(stages[0]!.ref, "w1|s5|through");
  assert.equal(battleStages(lost, [], confirmed)[0]!.ref, "w1|s2|out");
});

test("the result: not due before the hour, sent at the hour, once", () => {
  const stages = battleStages(won, [], confirmed);
  assert.deepEqual(battleDecisions(stages, [], Date.parse(PUBLISHED)), []);
  assert.deepEqual(battleDecisions(stages, [], Date.parse(PUBLISHED) + HOUR_MS - 1), []);
  assert.deepEqual(
    battleDecisions(stages, [], Date.parse(PUBLISHED) + HOUR_MS).map((d) => [d.stage.kind, d.action]),
    [["challenger_result", "send"]],
  );
  const sent = [{ kind: "challenger_result", seq: 1, status: "sent" }];
  assert.deepEqual(battleDecisions(battleStages(won, sent, confirmed), sent, Date.parse(PUBLISHED) + 2 * HOUR_MS), []);
});

test("the result: nothing while the night isn't published, never twice after a republish", () => {
  const unpublished: Assignment = { ...me, result: null };
  const late = Date.parse(PUBLISHED) + 2 * HOUR_MS;
  assert.ok(!battleStages(unpublished, [], confirmed).some((s) => s.kind === "challenger_result"));
  // Unpublished after it went, then published again later: seq 1 is logged, nothing goes.
  const sent = [
    { kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) },
    { kind: "challenger_reminder", seq: 20261125, status: "sent", ref: assignmentRef(me) },
    { kind: "challenger_result", seq: 1, status: "sent" },
  ];
  const again: Assignment = { ...me, result: { publishedAt: "2026-11-27T18:00:00Z", through: true } };
  assert.deepEqual(battleDecisions(battleStages(again, sent, confirmed), sent, Date.parse("2026-11-27T20:00:00Z")), []);
  // Unpublished before it went: no send while unpublished, due an hour after the new publish.
  const told = sent.slice(0, 2);
  assert.ok(!battleDecisions(battleStages(unpublished, told, confirmed), told, late).some((d) => d.stage.kind === "challenger_result"));
  const stages = battleStages(again, told, confirmed);
  assert.deepEqual(battleDecisions(stages, told, Date.parse("2026-11-27T18:30:00Z")), []);
  assert.deepEqual(
    battleDecisions(stages, told, Date.parse("2026-11-27T19:00:00Z")).map((d) => [d.stage.kind, d.action]),
    [["challenger_result", "send"]],
  );
});

test("the result: once published, no battle notice or reminder is owed any more", () => {
  assert.deepEqual(battleStages(won, [], confirmed).map((s) => s.kind), ["challenger_result"]);
  // A legacy bye has no result to tell.
  const bye: Assignment = { djId: "s1", eventId: null, startsAt: null, doorsAt: null, opponentId: null, result: { publishedAt: PUBLISHED, through: true } };
  assert.deepEqual(battleStages(bye, [], confirmed), []);
});

test("the result: switched off or more than 7 days late is skipped; the three-way's losers each get one", () => {
  const due = Date.parse(PUBLISHED) + HOUR_MS;
  const off = battleDecisions(battleStages(lost, [], confirmed), [], due, (k) => k !== "challenger_result");
  assert.deepEqual(off.map((d) => [d.action, d.reason]), [["skip", "Not sent: this email is switched off"]]);
  const stale = battleDecisions(battleStages(lost, [], confirmed), [], due + RESULT_FRESH_MS + 1);
  assert.deepEqual(stale.map((d) => d.action), ["skip"]);
  assert.deepEqual(battleDecisions(battleStages(lost, [], confirmed), [], due + RESULT_FRESH_MS).map((d) => d.action), ["send"]);
  const three = (djId: string, a: string, b: string, through: boolean): Assignment => ({
    djId, eventId: "w1", startsAt: WED, doorsAt: DOORS, opponentId: a, secondOpponentId: b, result: { publishedAt: PUBLISHED, through },
  });
  const all = [three("s71", "s72", "s73", false), three("s72", "s71", "s73", false), three("s73", "s71", "s72", true)];
  assert.deepEqual(
    all.map((a) => battleDecisions(battleStages(a, [], confirmed), [], due).map((d) => [d.stage.kind, d.action, d.stage.ref.split("|").at(-1)])),
    [[["challenger_result", "send", "out"]], [["challenger_result", "send", "out"]], [["challenger_result", "send", "through"]]],
  );
});

test("Coming up: the result shows as scheduled until its hour, with the switch and pause", () => {
  const on = { challenger_battle: true, challenger_moved: true, challenger_reminder: true, challenger_result: true };
  const stages = battleStages(won, [], confirmed);
  const now = Date.parse(PUBLISHED) + 60_000;
  assert.deepEqual(battlePlanned(stages, [], now, { paused: false, on }).map((p) => [p.stage.kind, p.state]), [["challenger_result", "scheduled"]]);
  assert.deepEqual(battlePlanned(stages, [], now, { paused: true, on }).map((p) => p.state), ["paused"]);
  assert.deepEqual(battlePlanned(stages, [], now, { paused: false, on: { ...on, challenger_result: false } }).map((p) => p.state), ["off"]);
});

/* ------------------------------------------------------- the public view */

const row = (o: Partial<PublicBattleRow>): PublicBattleRow => ({
  season: 2,
  locked_at: "2026-11-17T00:00:00Z",
  confirmed: true,
  battle_id: "b",
  position: 1,
  is_bye: false,
  event_id: "w1",
  event_label: "Knockout Night 1",
  event_starts_at: WED,
  event_doors_at: DOORS,
  seed_a: 2,
  a_id: "s2",
  a_slug: "s2",
  a_name: "ALTITUDE",
  a_photo_url: null,
  seed_b: 5,
  b_id: "s5",
  b_slug: "s5",
  b_name: "KALEIDO",
  b_photo_url: null,
  winner_id: null,
  published_at: null,
  ...o,
});

test("public: nights in date order, a legacy bye apart, a profile line per DJ", () => {
  const k = buildPublicChallengers([
    row({ battle_id: "bye", is_bye: true, event_id: null, event_label: null, event_starts_at: null, seed_a: 1, a_id: "s1", a_name: "MASTERMASH", seed_b: null, b_id: null, b_name: null, winner_id: "s1" }),
    row({ battle_id: "y", position: 1, event_id: "w2", event_label: "Knockout Night 2", event_starts_at: "2026-12-03T03:00:00Z", seed_a: 3, a_id: "s3", a_name: "TLDR", seed_b: 4, b_id: "s4", b_name: "JDAWG" }),
    row({ battle_id: "x", winner_id: "s5", published_at: "2026-11-26T07:00:00Z" }),
  ])!;
  assert.equal(k.size, 5);
  assert.deepEqual(k.nights.map((n) => n.id), ["w1", "w2"]);
  assert.equal(k.bye?.a.name, "MASTERMASH");
  const date = () => "Wed, Nov 25";
  assert.deepEqual(challengerLine(k, "s1", date), { seed: 1, line: "Straight through to the Quarter Finals" });
  assert.deepEqual(challengerLine(k, "s5", date), {
    seed: 5,
    line: "Beat ALTITUDE · through to the Quarter Finals",
    result: { header: "Knockout Night 1 · Wed, Nov 25", outcome: "Beat ALTITUDE · through to the Quarter Finals", through: true, scores: [], rows: [] },
  });
  assert.equal(challengerLine(k, "s2", date)!.line, "Out in the Knockouts · lost to KALEIDO");
  assert.deepEqual(challengerLine(k, "s3", date), { seed: 3, line: "Wed, Nov 25 · vs #4 JDAWG" });
  assert.equal(challengerLine(k, "nobody", date), null);
});

test("public: before the schedule is confirmed, pairings only, no nights", () => {
  const k = buildPublicChallengers([row({ confirmed: false, event_id: null, event_label: null, event_starts_at: null })])!;
  assert.equal(k.confirmed, false);
  assert.deepEqual(k.nights, []);
  assert.equal(k.unscheduled.length, 1);
  assert.deepEqual(challengerLine(k, "s2", () => "x"), { seed: 2, line: "vs #5 KALEIDO · night to be confirmed" });
  assert.equal(buildPublicChallengers([]), null);
});

test("public: the three-way shows all three, and a line for each", () => {
  const t = (o: Partial<PublicBattleRow>) =>
    row({
      battle_id: "t",
      position: 2,
      seed_a: 71,
      a_id: "s71",
      a_name: "A71",
      seed_b: 72,
      b_id: "s72",
      b_name: "B72",
      seed_c: 73,
      c_id: "s73",
      c_slug: "s73",
      c_name: "C73",
      c_photo_url: null,
      ...o,
    });
  const date = () => "Wed, Dec 16";
  const open = buildPublicChallengers([row({}), t({})])!;
  assert.equal(open.size, 5);
  const battle = open.nights[0]!.battles.find((b) => b.id === "t")!;
  assert.deepEqual([battle.a.name, battle.b?.name, battle.c?.name, battle.c?.seed], ["A71", "B72", "C73", 73]);
  assert.equal(open.nights[0]!.battles.find((b) => b.id === "b")!.c, null);
  assert.deepEqual(challengerLine(open, "s71", date), { seed: 71, line: "Wed, Dec 16 · three-way vs #72 B72 and #73 C73" });
  assert.deepEqual(challengerLine(open, "s73", date), { seed: 73, line: "Wed, Dec 16 · three-way vs #71 A71 and #72 B72" });
  assert.deepEqual(challengerLine(open, "s2", date), { seed: 2, line: "Wed, Dec 16 · vs #5 KALEIDO" });

  // The winner only once published.
  assert.equal(buildPublicChallengers([t({ winner_id: "s72", published_at: null })])!.nights[0]!.battles[0]!.winnerId, null);
  const done = buildPublicChallengers([t({ winner_id: "s72", published_at: "2026-12-17T07:00:00Z" })])!;
  assert.equal(challengerLine(done, "s72", date)!.line, "Won the three-way battle against A71 and C73");
  assert.equal(challengerLine(done, "s71", date)!.line, "Lost the three-way battle to B72");
  assert.equal(challengerLine(done, "s73", date)!.line, "Lost the three-way battle to B72");
});

/* ------------------------------------------------ results on DJ profiles */

const DEC2 = "2026-12-03T03:00:00Z";
const dec2 = () => "Wed, Dec 2";
const published = (o: Partial<PublicBattleRow>) =>
  row({
    event_starts_at: DEC2,
    a_name: "GRVF",
    b_name: "JDAWG",
    winner_id: "s2",
    published_at: "2026-12-03T07:00:00Z",
    ...o,
  });

test("profile result: two-way win and loss, with door tickets", () => {
  const k = buildPublicChallengers([published({ score_a: 20, score_b: 22, tickets_a: 3, tickets_b: 0 })])!;
  const win = challengerLine(k, "s2", dec2)!;
  assert.equal(win.seed, 2);
  assert.deepEqual(win.result, {
    header: "Knockout Night 1 · Wed, Dec 2",
    outcome: "Beat JDAWG · through to the Quarter Finals",
    through: true,
    scores: ["GRVF: judges 20 + 3 door tickets (+6) = 26 points", "JDAWG: judges 22 points"],
    rows: [
      { name: "GRVF", judges: 20, tickets: 3, door: 6, total: 26, won: true, me: true, saved: false },
      { name: "JDAWG", judges: 22, tickets: 0, door: 0, total: 22, won: false, me: false, saved: false },
    ],
  });
  assert.equal(win.line, "Beat JDAWG · through to the Quarter Finals");
  const loss = challengerLine(k, "s5", dec2)!;
  assert.equal(loss.result?.outcome, "Out in the Knockouts · lost to GRVF");
  assert.equal(loss.result?.through, false);
  // Winner first, whoever is looking.
  assert.deepEqual(loss.result?.scores, win.result?.scores);
  // The public card's points.
  const battle = k.nights[0]!.battles[0]!;
  assert.equal(djPoints(battle.a), 26);
  assert.equal(djPoints(battle.b!), 22);
});

test("profile result: no tickets reads judges only; decimals stay tidy; numeric strings are read", () => {
  const k = buildPublicChallengers([
    published({ winner_id: "s5", score_a: "27.5", score_b: "28.25", tickets_a: 0, tickets_b: 1 }),
  ])!;
  assert.deepEqual(challengerLine(k, "s2", dec2)!.result!.scores, [
    "JDAWG: judges 28.25 + 1 door ticket (+2) = 30.25 points",
    "GRVF: judges 27.5 points",
  ]);
});

test("profile result: no judges' totals entered, just the result", () => {
  const k = buildPublicChallengers([published({ score_a: null, score_b: null, tickets_a: 0, tickets_b: 0 })])!;
  const r = challengerLine(k, "s5", dec2)!.result!;
  assert.equal(r.outcome, "Out in the Knockouts · lost to GRVF");
  assert.deepEqual(r.scores, []);
  assert.equal(djPoints(k.nights[0]!.battles[0]!.a), null);
});

test("profile result: the three-way, winner first then by seed", () => {
  const k = buildPublicChallengers([
    published({
      seed_a: 71,
      a_id: "s71",
      a_name: "A71",
      seed_b: 72,
      b_id: "s72",
      b_name: "B72",
      seed_c: 73,
      c_id: "s73",
      c_name: "C73",
      winner_id: "s73",
      score_a: 18,
      score_b: 21,
      score_c: 20,
      tickets_a: 0,
      tickets_b: 0,
      tickets_c: 2,
    }),
  ])!;
  const won = challengerLine(k, "s73", dec2)!.result!;
  assert.equal(won.outcome, "Won the three-way battle against A71 and B72");
  assert.equal(won.through, true);
  assert.deepEqual(won.scores, [
    "C73: judges 20 + 2 door tickets (+4) = 24 points",
    "A71: judges 18 points",
    "B72: judges 21 points",
  ]);
  assert.equal(challengerLine(k, "s71", dec2)!.result!.outcome, "Lost the three-way battle to C73");
  assert.equal(challengerLine(k, "s72", dec2)!.result!.through, false);
});

test("profile result: before publish, no result and no scores, even if a row carried them", () => {
  const k = buildPublicChallengers([
    published({ winner_id: "s2", published_at: null, score_a: 20, score_b: 22, tickets_a: 3, tickets_b: 0 }),
  ])!;
  const b = k.nights[0]!.battles[0]!;
  assert.equal(b.winnerId, null);
  assert.equal(b.a.judges, null);
  assert.equal(b.a.tickets, null);
  assert.equal(djPoints(b.a), null);
  assert.equal(knockoutResult(b, k.nights[0]!, "s2", dec2), null);
  assert.deepEqual(challengerLine(k, "s2", dec2), { seed: 2, line: "Wed, Dec 2 · vs #5 JDAWG" });
});

/* --------------------------------------------- the staff-only preview */

test("preview: simulated battles are paired, spread like the button, and read as confirmed, nothing decided", () => {
  const night: DrawNight = {
    eventId: "d1",
    label: "Night 1",
    startsAt: "2026-11-05T03:00:00Z",
    djs: [9, 8, 7, 6, 5, 4, 3].map((v, i) => ({ djId: `d${i + 1}`, stageName: `DJ${i + 1}`, status: "active", votes: v, slug: `dj${i + 1}` })),
  };
  const seeds = seedChallengers([night]).seeds;
  const sim = simulateBattles(seeds, ["k1", "k2"]);
  // 7 DJs: 1 v 4, 2 v 3, then the three-way 5 v 6 v 7.
  assert.deepEqual(
    sim.map((b) => [b.a.seed, b.b?.seed, b.c?.seed ?? null]),
    [
      [1, 4, null],
      [2, 3, null],
      [5, 6, 7],
    ],
  );
  assert.deepEqual(
    sim.map((b) => [b.eventId, b.position]),
    [
      ["k1", 1],
      ["k2", 1],
      ["k2", 2],
    ],
  );
  const nights = [
    { id: "k1", label: "Knockout Night 1", startsAt: "2026-12-03T03:00:00Z", doorsAt: null },
    { id: "k2", label: "Knockout Night 2", startsAt: "2026-12-10T03:00:00Z", doorsAt: null },
  ];
  const k = buildPublicChallengers(previewRows(sim, nights, { season: 2, lockedAt: "2026-11-30T00:00:00Z" }))!;
  assert.equal(k.confirmed, true);
  assert.equal(k.size, 7);
  assert.deepEqual(k.nights.map((n) => n.battles.map((b) => b.a.name)), [["DJ1"], ["DJ2", "DJ5"]]);
  assert.ok(k.nights.flatMap((n) => n.battles).every((b) => b.winnerId === null));
  assert.equal(challengerLine(k, "d4", () => "Wed, Dec 2")!.line, "Wed, Dec 2 · vs #1 DJ1");

  // No nights on the Calendar: the pairings only, nights to come.
  const none = buildPublicChallengers(previewRows(simulateBattles(seeds, []), [], { season: 2, lockedAt: "x" }))!;
  assert.equal(none.confirmed, false);
  assert.equal(none.unscheduled.length, 3);
});

test("preview: a real battle shows its winner and scores only once published", () => {
  const side = (id: string, seed: number) => ({ id, seed, name: id.toUpperCase(), slug: id, photoUrl: null });
  const base = { eventId: "k1", position: 1, a: side("x", 1), b: side("y", 2), winnerId: "x", scoreA: 20, scoreB: 18, ticketsA: 1, ticketsB: 0 };
  const nights = [{ id: "k1", label: "Knockout Night 1", startsAt: DEC2, doorsAt: null }];
  const open = buildPublicChallengers(previewRows([{ id: "o", ...base, publishedAt: null }], nights, { season: 2, lockedAt: "x" }))!;
  assert.equal(open.nights[0]!.battles[0]!.winnerId, null);
  assert.equal(djPoints(open.nights[0]!.battles[0]!.a), null);
  const done = buildPublicChallengers(previewRows([{ id: "p", ...base, publishedAt: "2026-12-03T07:00:00Z" }], nights, { season: 2, lockedAt: "x" }))!;
  assert.equal(done.nights[0]!.battles[0]!.winnerId, "x");
  assert.equal(djPoints(done.nights[0]!.battles[0]!.a), 22);
});

test("a judge's score is out of 30", () => {
  assert.equal(MAX_JUDGE_SCORE, 30);
  assert.deepEqual(parseJudgeScore("30"), { ok: true, value: 30 });
  assert.deepEqual(parseJudgeScore("29.5"), { ok: true, value: 29.5 });
  assert.equal(parseJudgeScore("30.5").ok, false);
  assert.equal(parseJudgeScore("88").ok, false);
});

test("judge boxes compare as numbers: 8,5 is 8.5 and 07 is 7", () => {
  assert.equal(sameJudgeValues({ a: ["8,5", "9.0"], b: ["07", ""] }, { a: ["8.5", "9"], b: ["7", ""] }), true);
  assert.equal(sameJudgeValues({ a: ["8.5"], b: ["7"] }, { a: ["8.6"], b: ["7"] }), false);
  assert.equal(sameJudgeValues({ a: ["x"], b: ["7"] }, { a: [""], b: ["7"] }), false);
});

test("a tie nobody picked is caught before publish, a picked one stands", () => {
  // A won 30 to 28 on the scores; one door ticket for B makes it 30 all.
  const base = { a: "A", b: "B", c: null, winner: "A", scoreA: 30, scoreB: 28, ticketsA: 0, ticketsB: 1, ticketsC: 0 };
  assert.match(recheckBattle({ ...base, winnerPicked: false }) ?? "", /Tied at 30/);
  assert.equal(recheckBattle({ ...base, winnerPicked: true }), null);
  // Not a tie: the scores decide, picked or not.
  assert.equal(recheckBattle({ ...base, ticketsB: 0, winnerPicked: false }), null);
  // Three-way: two level at the top, nobody picked.
  assert.match(
    recheckBattle({ ...base, c: "C", scoreC: 30, ticketsB: 0, winnerPicked: false }) ?? "",
    /Tied at 30/,
  );
});

/* ------------------------------------------------- "Publish changes" */

test("publish changes: a saved change emails nobody until it's published, then once, at the due time", () => {
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) }];
  const moved: Assignment = { ...me, eventId: "w2", startsAt: "2026-12-03T03:00:00Z", doorsAt: "2026-12-03T03:00:00Z" };
  // Saved, not published: no email, and no reminder that would give it away.
  const unpublished = { ...moved, published: { ref: assignmentRef(me), at: confirmed } };
  assert.deepEqual(battleStages(unpublished, sent, confirmed), []);
  // Published: one corrected email at the due time, then the reminder.
  const due = Date.parse("2026-11-30T05:00:00Z");
  const published = { ...moved, published: { ref: "w2|s5", at: due } };
  const stages = battleStages(published, sent, confirmed);
  assert.deepEqual(stages.map((s) => [s.kind, s.seq, s.at]), [
    ["challenger_moved", 1, due],
    ["challenger_reminder", 20261202, stages[1]!.at],
  ]);
  assert.deepEqual(battleDecisions(stages, sent, due - 1000), []);
  assert.deepEqual(battleDecisions(stages, sent, due + 1000).map((d) => [d.stage.kind, d.action]), [["challenger_moved", "send"]]);
  // Published on the night itself: still sent, up to the battle's start.
  assert.equal(stages[0]!.until, Date.parse("2026-12-03T03:00:00Z"));
});

test("publish changes: an unchanged DJ just gets their reminder", () => {
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) }];
  const same = { ...me, published: { ref: assignmentRef(me), at: confirmed } };
  assert.deepEqual(battleStages(same, sent, confirmed).map((s) => s.kind), ["challenger_reminder"]);
});

test("publish changes: straight through, out and waiting list each get one email, and no reminder", () => {
  const sent = [{ kind: "challenger_battle", seq: 0, status: "sent", ref: assignmentRef(me) }];
  const due = Date.parse("2026-11-26T06:00:00Z");
  const bye: Assignment = { djId: "s2", eventId: null, startsAt: null, doorsAt: null, opponentId: null };
  for (const [a, ref] of [
    [bye, "bye"],
    [{ ...bye, standing: "out" as const }, "out"],
    [{ ...bye, standing: "waiting" as const }, "waiting"],
  ] as const) {
    assert.equal(assignmentRef(a), ref);
    // Not published yet: nothing.
    assert.deepEqual(battleStages({ ...a, published: { ref: assignmentRef(me), at: confirmed } }, sent, confirmed), []);
    const stages = battleStages({ ...a, published: { ref, at: due } }, sent, confirmed);
    assert.deepEqual(stages.map((s) => [s.kind, s.ref, s.at]), [["challenger_moved", ref, due]]);
    assert.ok(stages[0]!.until > due);
  }
});

test("publish changes: never published and never told means nothing goes", () => {
  assert.deepEqual(battleStages({ ...me, published: null }, [], confirmed), []);
});

/* -------------------------------------------------------- judges' saves */

test("saves: only a loser still in the battle counts, never the winner", () => {
  assert.equal(KNOCKOUT_SAVES_PER_NIGHT, 3);
  const b = { a: "s2", b: "s5", c: null, winner: "s2", saved: ["s5"] };
  assert.deepEqual(savesOf(b), ["s5"]);
  // The winner changed to the saved DJ: nothing to save.
  assert.deepEqual(savesOf({ ...b, winner: "s5" }), []);
  // No winner yet: a save can't count.
  assert.deepEqual(savesOf({ ...b, winner: null }), []);
  // Moved out of the battle since: drops off.
  assert.deepEqual(savesOf({ ...b, saved: ["s9"] }), []);
  // Three-way: both losers can be saved, once each.
  assert.deepEqual(savesOf({ a: "s71", b: "s72", c: "s73", winner: "s73", saved: ["s71", "s72", "s71"] }), ["s71", "s72"]);
  const night = [
    { ...b, eventId: "w1" },
    { a: "s71", b: "s72", c: "s73", winner: "s73", saved: ["s71"], eventId: "w1" },
    { a: "s1", b: "s9", c: null, winner: "s1", saved: ["s9"], eventId: "w2" },
  ];
  assert.equal(savesUsed(night, "w1"), 2);
  assert.equal(savesUsed(night, "w2"), 1);
});

test("saves: a saved DJ is through to the Quarter Finals with the winners", () => {
  const r = battleWinners([
    { a: "s2", b: "s5", winner: "s2", publishedAt: "2026-12-03T07:00:00Z", saved: ["s5"] },
    { a: "s1", b: "s9", winner: "s1", publishedAt: null, saved: ["s9"] },
  ]);
  assert.deepEqual(r.through, ["s2", "s5"]);
  assert.equal(r.waiting, 1);
});

test("saves: the bracket and profile say Saved, the battle's result stands", () => {
  const k = buildPublicChallengers([published({ saved_ids: ["s5"], score_a: 20, score_b: 22, tickets_a: 3, tickets_b: 0 })])!;
  const b = k.nights[0]!.battles[0]!;
  assert.deepEqual(b.savedIds, ["s5"]);
  assert.equal(b.winnerId, "s2");
  const saved = challengerLine(k, "s5", dec2)!.result!;
  assert.equal(saved.outcome, "Lost to GRVF · saved by the judges, through to the Quarter Finals");
  assert.equal(saved.through, false);
  assert.equal(saved.saved, true);
  assert.equal(saved.rows[0]!.won, true);
  assert.equal(saved.rows[1]!.me, true);
  assert.equal(saved.rows[1]!.saved, true);
  assert.equal(challengerLine(k, "s2", dec2)!.result!.saved, undefined);
  // Not published: no saves show, even if a row carried them.
  const before = buildPublicChallengers([published({ saved_ids: ["s5"], published_at: null })])!;
  assert.deepEqual(before.nights[0]!.battles[0]!.savedIds, []);
});

test("saves: the saved letter is its own email (seq 2), so it goes even after the thank-you", () => {
  const savedA: Assignment = { ...lost, result: { publishedAt: PUBLISHED, through: false, saved: true } };
  const stages = battleStages(savedA, [], confirmed);
  assert.deepEqual(stages.map((s) => [s.kind, s.seq, s.ref]), [["challenger_result", 2, "w1|s2|saved"]]);
  const thanks = [{ kind: "challenger_result", seq: 1, status: "sent" }];
  assert.deepEqual(
    battleDecisions(battleStages(savedA, thanks, confirmed), thanks, Date.parse(PUBLISHED) + 3 * HOUR_MS).map((d) => [
      d.stage.seq,
      d.action,
    ]),
    [[2, "send"]],
  );
  const both = [...thanks, { kind: "challenger_result", seq: 2, status: "sent" }];
  assert.deepEqual(battleDecisions(battleStages(savedA, both, confirmed), both, Date.parse(PUBLISHED) + 4 * HOUR_MS), []);
});
