import assert from "node:assert/strict";
import test from "node:test";

import {
  assignChallengerGroups,
  boundaryTies,
  groupCounts,
  type Competitor,
} from "./challenger-groups.ts";

const dj = (
  stageName: string,
  votes: number,
  weekOf: string,
  weekLabel = "Week X",
): Competitor => ({
  id: `${weekOf}-${stageName}`,
  stageName,
  email: `${stageName}@x.com`,
  slug: stageName.toLowerCase(),
  photoUrl: null,
  votes,
  weekLabel,
  weekOf,
});

/**
 * The four real weeks, as they finished. If this file ever disagrees with the
 * board, the board is right and this is the thing to fix — but a change to the
 * grouping rule that silently moves a real competitor between nights should
 * fail here first.
 */
const WEEK1 = [
  ["DJ JT", 454], ["Evasive", 449], ["Brosé", 188], ["Sevz", 120], ["DJ Maabi", 83],
  ["Bender", 45], ["Noyes", 38], ["Daddy Collar Me", 33], ["Degrees", 26], ["Leafar Hatem", 26],
  ["Lily Nova", 12], ["Adblibd", 10], ["Blackhawk", 6], ["Ellaris", 2], ["DJ Hayze", 2],
] as const;

const REAL: Competitor[] = [
  ...WEEK1.map(([n, v]) => dj(n, v, "2026-08-05", "Week 1")),
  ...([["Nocturnxl",338],["Mastermash",237],["Dj Willie Will",175],["ViaLOBO",132],["SurpriseGuest",124],
       ["Jdawg",113],["ELYSIA",95],["Enve won",88],["DJ Jarec",84],["DialloDj",74],
       ["KAIZEN",70],["Fader Breaker",57],["interstellar",57],["Bbyrose",21],["Disciple13",15],
       ["Nephesh",15],["Goza",15],["Danny Fantom",11],["deelo",9],["WhiteSnak3",8],["666",6]] as const)
    .map(([n, v]) => dj(n, v, "2026-08-12", "Week 2")),
  ...([["ALTITUDE",199],["tldr",197],["REFOCUZ",172],["Yart Lord",137],["Null.exe",92],
       ["Dead Connection",88],["¡YA*MERO! DJ",67],["WLLTECH",45],["PATCHD",37],["ow3ns",35],
       ["HandZumT",24],["N9LVVS",16],["M14H",13],["KayBee",11],["Tedd Adam",10],["NME",6],["VVILL",2]] as const)
    .map(([n, v]) => dj(n, v, "2026-08-19", "Week 3")),
  ...([["DA RA",120],["TY",81],["AGXXISTENCE",75],["Lovemuffin",62],["Alex Paramo",41],
       ["DJ EROCK",34],["Leek.",27],["DJ AfterBurner",20],["AstraNamo",19],["Jory Jacobs",17],
       ["The Kid Frankie",11],["SKITZ",1],["Ry",0]] as const)
    .map(([n, v]) => dj(n, v, "2026-08-26", "Week 4")),
];

test("the real season splits 20 / 20 / 26", () => {
  assert.deepEqual(groupCounts(assignChallengerGroups(REAL)), {
    night1: 20,
    night2: 20,
    bracket: 26,
  });
});

test("the top five of every week are on night one", () => {
  const assigned = assignChallengerGroups(REAL);
  const night1 = assigned.filter((a) => a.group === "night1").map((a) => a.stageName);
  assert.deepEqual(night1.slice(0, 5), ["DJ JT", "Evasive", "Brosé", "Sevz", "DJ Maabi"]);
  // One from the smallest week and one from the largest, to prove the ranking
  // is inside the week and not across the season.
  assert.ok(night1.includes("Alex Paramo"), "Week 4 fifth on 41 votes is in");
  assert.ok(!night1.includes("Jdawg"), "Week 2 sixth on 113 votes is not");
});

test("ranking is per week, never across the season", () => {
  const assigned = assignChallengerGroups(REAL);
  const paramo = assigned.find((a) => a.stageName === "Alex Paramo")!;
  const jdawg = assigned.find((a) => a.stageName === "Jdawg")!;
  assert.equal(paramo.group, "night1");
  assert.equal(jdawg.group, "night2");
  // The Week 4 competitor advances on a third of the votes. That is the rule
  // as announced, and this test exists so nobody "fixes" it by accident.
  assert.ok(paramo.votes < jdawg.votes);
});

test("everyone below tenth goes straight to the bracket", () => {
  const assigned = assignChallengerGroups(REAL);
  const bracket = assigned.filter((a) => a.group === "bracket");
  assert.equal(bracket.length, 26);
  assert.ok(bracket.every((b) => b.place > 10));
  // The highest vote total in the bracket group, which is the number that has
  // to be seeded against a judged score.
  assert.equal(Math.max(...bracket.map((b) => b.votes)), 70);
});

test("place and field are stated the way the letter says them", () => {
  const assigned = assignChallengerGroups(REAL);
  const lovemuffin = assigned.find((a) => a.stageName === "Lovemuffin")!;
  assert.equal(lovemuffin.place, 4);
  assert.equal(lovemuffin.field, 13);
  assert.equal(lovemuffin.group, "night1");
});

test("the real season has no tie on a boundary", () => {
  assert.deepEqual(boundaryTies(assignChallengerGroups(REAL)), []);
});

test("a tie at fifth puts six people on night one, and says so", () => {
  const week = [
    dj("A", 100, "w", "Week 9"), dj("B", 90, "w", "Week 9"), dj("C", 80, "w", "Week 9"),
    dj("D", 70, "w", "Week 9"), dj("E", 60, "w", "Week 9"), dj("F", 60, "w", "Week 9"),
    dj("G", 10, "w", "Week 9"),
  ];
  const assigned = assignChallengerGroups(week);
  assert.equal(groupCounts(assigned).night1, 6, "both fifth-placed DJs are in");
  assert.equal(assigned.find((a) => a.stageName === "G")!.place, 7, "sixth is skipped");

  const ties = boundaryTies(assigned);
  assert.equal(ties.length, 1);
  assert.equal(ties[0]!.at, 5);
  assert.deepEqual(ties[0]!.names, ["E", "F"]);
});

test("a tie clear of a boundary is not flagged", () => {
  const week = [
    dj("A", 100, "w"), dj("B", 90, "w"), dj("C", 80, "w"), dj("D", 80, "w"),
    dj("E", 60, "w"), dj("F", 50, "w"), dj("G", 40, "w"),
  ];
  // C and D tie at third — inside night one either way, so nothing to decide.
  assert.deepEqual(boundaryTies(assignChallengerGroups(week)), []);
});

test("a week smaller than five puts everybody on night one", () => {
  const week = [dj("A", 9, "w"), dj("B", 4, "w"), dj("C", 1, "w")];
  assert.deepEqual(groupCounts(assignChallengerGroups(week)), {
    night1: 3,
    night2: 0,
    bracket: 0,
  });
});

test("every competitor lands in exactly one group", () => {
  const assigned = assignChallengerGroups(REAL);
  assert.equal(assigned.length, REAL.length);
  assert.equal(new Set(assigned.map((a) => a.id)).size, REAL.length);
});
