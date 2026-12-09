import assert from "node:assert/strict";
import test from "node:test";

import {
  currentNightOf,
  dayLabel,
  defaultNight,
  isJudgedNight,
  isJudgedNightKind,
  judgedResult,
  judgedWords,
  nightCountsShown,
  nightsFromBoard,
  pickNight,
  placeOnNight,
  splitNights,
  type BoardNightRow,
  type NightRow,
} from "./nights.ts";

/*
 * Night 1: drawn Wed Nov 4, votes Fri Nov 6 12 PM → Mon Nov 9 12 PM (MST).
 * Night 2: drawn Wed Nov 11, votes Fri Nov 13 → Mon Nov 16.
 * Night 3: drawn Wed Nov 18, votes Fri Nov 20 → Mon Nov 23.
 */
const N1 = { voting_opens_at: "2026-11-06T19:00:00Z", voting_closes_at: "2026-11-09T19:00:00Z" };
const N2 = { voting_opens_at: "2026-11-13T19:00:00Z", voting_closes_at: "2026-11-16T19:00:00Z" };
const N3 = { voting_opens_at: "2026-11-20T19:00:00Z", voting_closes_at: "2026-11-23T19:00:00Z" };
const DRAWN_1 = "2026-11-05T04:30:00Z"; // Wed Nov 4, 9:30 PM MST
const DRAWN_2 = "2026-11-12T03:10:00Z"; // Wed Nov 11, 8:10 PM MST
const at = (iso: string) => Date.parse(iso);

const row = (id: string, rank: number, w: typeof N1, extra: Partial<NightRow> = {}): NightRow => ({
  id,
  stage_name: id.toUpperCase(),
  vote_rank: rank,
  ...w,
  ...extra,
});

const ids = (rows: NightRow[]) => rows.map((r) => r.id);

test("three nights, oldest first, each ranked only against itself", () => {
  // Season ranks run across everyone; Night 2's leader is 4th season-wide.
  const rows = [
    row("a", 1, N1),
    row("b", 2, N1),
    row("c", 3, N1),
    row("d", 4, N2),
    row("e", 5, N2),
    row("f", 6, N3),
    row("g", 6, N3),
  ];
  const nights = splitNights(rows, at("2026-11-21T00:00:00Z"));
  assert.deepEqual(nights.map((n) => n.label), ["Night 1", "Night 2", "Night 3"]);
  assert.deepEqual(nights.map((n) => n.state), ["closed", "closed", "voting"]);
  assert.deepEqual(ids(nights[0]!.djs), ["a", "b", "c"]);
  assert.equal(nights[1]!.ranks.get("d"), 1);
  assert.equal(nights[1]!.ranks.get("e"), 2);
  // Night 3 is level: no places yet, A to Z.
  assert.equal(nights[2]!.ranked, false);
  assert.deepEqual(ids(nights[2]!.djs), ["f", "g"]);
});

test("ties share a place and the next one skips: 1, 1, 3", () => {
  const rows = [row("z", 9, N1), row("y", 4, N1), row("x", 4, N1), row("w", 2, N2)];
  const [one] = splitNights(rows, at("2026-11-07T00:00:00Z"));
  assert.deepEqual([...one!.ranks.entries()].sort(), [["x", 1], ["y", 1], ["z", 3]]);
  // Ranked order, ties A to Z.
  assert.deepEqual(ids(one!.djs), ["x", "y", "z"]);
  assert.deepEqual(placeOnNight(splitNights(rows, at("2026-11-07T00:00:00Z")), "y"), {
    night: one,
    rank: 1,
    of: 3,
    tied: true,
  });
});

test("zero votes: everyone level, so nobody is #1 of 11", () => {
  const rows = Array.from({ length: 11 }, (_, i) => row(`dj${String(i).padStart(2, "0")}`, 1, N1));
  const nights = splitNights(rows, at("2026-11-06T19:30:00Z"));
  assert.equal(nights.length, 1);
  assert.equal(nights[0]!.state, "voting");
  assert.equal(nights[0]!.ranked, false);
  assert.equal(placeOnNight(nights, "dj03")!.rank, null);
  assert.equal(placeOnNight(nights, "dj03")!.of, 11);
});

test("a one-DJ night has no place to show", () => {
  const rows = [row("a", 1, N1), row("b", 2, N1), row("solo", 3, N2)];
  const nights = splitNights(rows, at("2026-11-14T00:00:00Z"));
  assert.equal(nights[1]!.djs.length, 1);
  assert.equal(nights[1]!.ranked, false);
  assert.equal(placeOnNight(nights, "solo")!.rank, null);
  assert.equal(placeOnNight(nights, "solo")!.night.label, "Night 2");
});

test("before voting opens nobody is ranked, even with door points apart", () => {
  const nights = splitNights([row("a", 1, N1), row("b", 2, N1)], at("2026-11-05T12:00:00Z"));
  assert.equal(nights[0]!.state, "upcoming");
  assert.equal(nights[0]!.ranked, false);
});

test("closed vs live: Night 1 final while Night 2 votes", () => {
  const rows = [row("a", 2, N1), row("b", 3, N1), row("c", 1, N2), row("d", 4, N2)];
  const nights = splitNights(rows, at("2026-11-14T00:00:00Z"));
  assert.equal(nights[0]!.state, "closed");
  assert.equal(nights[1]!.state, "voting");
  // Night 1's leader is 2nd season-wide, 1st on their night.
  assert.equal(placeOnNight(nights, "a")!.rank, 1);
  assert.equal(placeOnNight(nights, "d")!.rank, 2);
  assert.equal(placeOnNight(nights, "d")!.of, 2);
  assert.equal(defaultNight(nights)!.number, 2);
});

test("the night shown first: voting now, else next to open, else latest closed", () => {
  const rows = [row("a", 1, N1), row("b", 2, N2)];
  // Night 1 closed Monday, Night 2 opens Friday: show Night 2.
  assert.equal(defaultNight(splitNights(rows, at("2026-11-11T00:00:00Z")))!.number, 2);
  // Before anything: Night 1.
  assert.equal(defaultNight(splitNights(rows, at("2026-11-05T00:00:00Z")))!.number, 1);
  // All over: the last one.
  assert.equal(defaultNight(splitNights(rows, at("2026-12-01T00:00:00Z")))!.number, 2);
  assert.equal(defaultNight([]), null);
});

test("fallback: dated by the night they were drawn, else the Wednesday before voting", () => {
  const rows = [
    row("a", 1, N1, { entered_at: DRAWN_1 }),
    row("b", 1, N1, { entered_at: DRAWN_1 }),
    // A rehearsal draw that kept the same window doesn't rename the night.
    row("c", 1, N1, { entered_at: "2026-10-15T03:00:00Z" }),
    row("d", 1, N2, { entered_at: DRAWN_2 }),
    row("e", 1, N3),
  ];
  const nights = splitNights(rows, at("2026-11-05T12:00:00Z"));
  assert.deepEqual(
    nights.map((n) => [n.label, n.date, n.dateLabel]),
    [
      ["Night 1", "2026-11-04", "Wed, Nov 4"],
      ["Night 2", "2026-11-11", "Wed, Nov 11"],
      ["Night 3", "2026-11-18", "Wed, Nov 18"],
    ],
  );
  // All three in Night 1, though one was drawn on another night.
  assert.equal(nights[0]!.djs.length, 3);
});

test("a window nudged between draws on the same night is still one night", () => {
  const rows = [
    row("a", 1, N1),
    row("b", 1, { voting_opens_at: "2026-11-06T19:05:00Z", voting_closes_at: "2026-11-09T19:05:00Z" }),
  ];
  const nights = splitNights(rows, at("2026-11-05T12:00:00Z"));
  assert.equal(nights.length, 1);
  assert.equal(nights[0]!.opensAt, "2026-11-06T19:00:00.000Z");
  assert.equal(nights[0]!.closesAt, "2026-11-09T19:05:00.000Z");
});

test("DJs with no window have no night", () => {
  const nights = splitNights([row("a", 1, N1), { id: "b", vote_rank: 2 }], at("2026-11-07T00:00:00Z"));
  assert.equal(nights.length, 1);
  assert.equal(placeOnNight(nights, "b"), null);
});

test("a shared link picks its night", () => {
  const nights = splitNights([row("a", 1, N1), row("b", 2, N2)], at("2026-11-07T00:00:00Z"));
  assert.equal(pickNight(nights, "2")!.number, 2);
  assert.equal(pickNight(nights, "night-1")!.number, 1);
  assert.equal(pickNight(nights, "#night-2")!.number, 2);
  assert.equal(pickNight(nights, ["2", "1"])!.number, 2);
  assert.equal(pickNight(nights, "7"), null);
  assert.equal(pickNight(nights, "two"), null);
  assert.equal(pickNight(nights, undefined), null);
});

test("day labels", () => {
  assert.equal(dayLabel("2026-11-04"), "Wed, Nov 4");
});

// ------------------------------------------------------------ from the calendar

const ev = (id: string, label: string, startsAt: string, w: typeof N1, kind = "lottery") => ({
  event_id: id,
  event_label: label,
  event_kind: kind,
  event_starts_at: startsAt,
  ...w,
});
const boardRow = (
  e: ReturnType<typeof ev>,
  dj: string,
  rank: number | null,
  votes: number | null = null,
): BoardNightRow => ({ ...e, dj_id: dj, stage_name: dj.toUpperCase(), slug: dj, status: "active", rank_in_night: rank, votes_in_night: votes });

const NIGHT_1 = ev("e1", "Night 1", "2026-11-05T04:00:00Z", N1);
const NIGHT_2 = ev("e2", "Night 2", "2026-11-12T04:00:00Z", N2);
const ROUND_1 = ev("e3", "Knockout Round 1", "2026-11-19T04:00:00Z", N3, "challenger");

test("calendar nights: the night's own name, its type, its date, oldest first", () => {
  const nights = nightsFromBoard(
    [boardRow(NIGHT_2, "c", 1), boardRow(NIGHT_1, "a", 1), boardRow(NIGHT_1, "b", 2)],
    at("2026-11-14T00:00:00Z"),
    (kind) => (kind === "lottery" ? "Draw night" : "Round"),
  );
  assert.deepEqual(
    nights.map((n) => [n.number, n.label, n.typeLabel, n.dateLabel, n.state, n.djs.length]),
    [
      [1, "Night 1", "Draw night", "Wed, Nov 4", "closed", 2],
      [2, "Night 2", "Draw night", "Wed, Nov 11", "voting", 1],
    ],
  );
  assert.equal(nights[0]!.eventId, "e1");
});

test("calendar nights: ranks are the night's own, ties shared, from votes in its window", () => {
  const nights = nightsFromBoard(
    [boardRow(NIGHT_1, "a", 3, 40), boardRow(NIGHT_1, "b", 1, 90), boardRow(NIGHT_1, "c", 1, 90), boardRow(NIGHT_1, "d", 4, 12)],
    at("2026-11-10T00:00:00Z"),
  );
  const [one] = nights;
  assert.deepEqual(ids(one!.djs), ["b", "c", "a", "d"]);
  assert.equal(one!.ranks.get("a"), 3);
  // Closed: the final counts come through.
  assert.equal(one!.djs[0]!.final_votes, 90);
  assert.deepEqual(
    (({ rank, of, tied }) => ({ rank, of, tied }))(placeOnNight(nights, "c")!),
    { rank: 1, of: 4, tied: true },
  );
});

test("calendar nights: no counts while voting runs, no places while level or hidden", () => {
  const live = nightsFromBoard([boardRow(NIGHT_1, "a", 1, 9), boardRow(NIGHT_1, "b", 2, 3)], at("2026-11-07T00:00:00Z"));
  assert.equal(live[0]!.djs[0]!.final_votes, null);
  assert.equal(live[0]!.ranked, true);
  const level = nightsFromBoard([boardRow(NIGHT_1, "a", 1), boardRow(NIGHT_1, "b", 1)], at("2026-11-07T00:00:00Z"));
  assert.equal(level[0]!.ranked, false);
  const hidden = nightsFromBoard([boardRow(NIGHT_1, "a", null), boardRow(NIGHT_1, "b", null)], at("2026-11-07T00:00:00Z"));
  assert.equal(hidden[0]!.ranked, false);
  assert.equal(placeOnNight(hidden, "a")!.rank, null);
});

test("a DJ's current night is their most recent one", () => {
  const nights = nightsFromBoard(
    [boardRow(NIGHT_1, "a", 1), boardRow(NIGHT_1, "b", 2), boardRow(ROUND_1, "a", 2), boardRow(ROUND_1, "z", 1)],
    at("2026-11-21T00:00:00Z"),
  );
  assert.equal(currentNightOf(nights, "a")!.label, "Knockout Round 1");
  assert.equal(currentNightOf(nights, "b")!.label, "Night 1");
  // Knockout Round 1 is judged: never a vote place, whatever the board says.
  assert.deepEqual(
    (({ rank, of }) => ({ rank, of, night: placeOnNight(nights, "a")!.night.label }))(placeOnNight(nights, "a")!),
    { rank: null, of: 2, night: "Knockout Round 1" },
  );
  assert.equal(currentNightOf(nights, "nobody"), null);
});

// ------------------------------------------------------------ judged nights

test("only draw nights are voted on: every other type of night is judged", () => {
  assert.equal(isJudgedNightKind("lottery"), false);
  for (const kind of ["challenger", "special", "showcase", "showdown"]) assert.equal(isJudgedNightKind(kind), true);
  // The night's round, when known, beats its type.
  assert.equal(isJudgedNight("e1", "lottery", { judgedIds: new Set(["e1"]) }), true);
  assert.equal(isJudgedNight("e3", "challenger", { drawIds: new Set(["e3"]) }), false);
  assert.equal(isJudgedNight("e3", "challenger", {}), true);
});

test("a judged night: line-up A to Z, no window, no ranks, no counts, no countdown", () => {
  // The board gives a judged night the DJs' own (draw-night) windows and vote ranks.
  const nights = nightsFromBoard(
    [boardRow(ROUND_1, "z", 1, 50), boardRow(ROUND_1, "a", 2, 10), boardRow(NIGHT_1, "a", 1)],
    at("2026-11-21T00:00:00Z"),
  );
  const round = nights.find((n) => n.label === "Knockout Round 1")!;
  assert.equal(round.judged, true);
  assert.equal(round.opensAt, null);
  assert.equal(round.closesAt, null);
  assert.equal(round.ranked, false);
  assert.equal(round.ranks.size, 0);
  assert.equal(round.state, "upcoming");
  assert.equal(round.resultsPublished, false);
  assert.equal(round.results.size, 0);
  assert.deepEqual(ids(round.djs), ["a", "z"]);
  assert.ok(round.djs.every((d) => d.voting_opens_at === null && d.voting_closes_at === null && d.final_votes === null));
  // The draw night beside it is untouched.
  const draw = nights.find((n) => n.label === "Night 1")!;
  assert.equal(draw.judged, false);
  assert.equal(Date.parse(draw.closesAt!), Date.parse(N1.voting_closes_at));
  // Still to come, so it's what the page opens on once no draw night is voting.
  assert.equal(defaultNight(nights)!.label, "Knockout Round 1");
});

test("a judged night shows Through / Out only once its results are published", () => {
  const rows = [boardRow(ROUND_1, "a", 1), boardRow(ROUND_1, "b", 2), boardRow(ROUND_1, "c", 3)];
  const before = nightsFromBoard(rows, at("2026-11-21T00:00:00Z"), undefined, { judgedIds: new Set(["e3"]), results: new Map() });
  assert.equal(before[0]!.resultsPublished, false);
  assert.equal(before[0]!.state, "upcoming");
  const results = new Map([["e3", new Map([["a", "through" as const], ["b", "out" as const], ["gone", "out" as const]])]]);
  const after = nightsFromBoard(rows, at("2026-11-21T00:00:00Z"), undefined, { results });
  const night = after[0]!;
  assert.equal(night.resultsPublished, true);
  assert.equal(night.state, "closed");
  assert.equal(night.results.get("a"), "through");
  assert.equal(night.results.get("b"), "out");
  // Nobody who isn't on the night, and nothing for a DJ the cut didn't reach.
  assert.equal(night.results.has("gone"), false);
  assert.equal(night.results.get("c"), undefined);
  assert.deepEqual([judgedWords("through"), judgedWords("out"), judgedWords(null)], ["Through", "Out", "Judged night"]);
});

test("a judged result: saved counts as through; below the line (or a no-show) is out", () => {
  assert.equal(judgedResult(true, false), "through");
  assert.equal(judgedResult(false, true), "through");
  assert.equal(judgedResult(false, false), "out");
  assert.equal(judgedResult(null, false), null);
});

test("calendar default: voting now, else the next with DJs whose voting hasn't started, else the latest", () => {
  const rows = [boardRow(NIGHT_1, "a", 1), boardRow(NIGHT_2, "b", 1)];
  assert.equal(defaultNight(nightsFromBoard(rows, at("2026-11-07T00:00:00Z")))!.label, "Night 1");
  assert.equal(defaultNight(nightsFromBoard(rows, at("2026-11-11T00:00:00Z")))!.label, "Night 2");
  assert.equal(defaultNight(nightsFromBoard(rows, at("2026-12-01T00:00:00Z")))!.label, "Night 2");
});

test("one night with no calendar: the fallback makes a single Night 1", () => {
  const rows = Array.from({ length: 20 }, (_, i) => row(`dj${i}`, 1, N1, { entered_at: DRAWN_1 }));
  const nights = splitNights(rows, at("2026-11-05T18:00:00Z"));
  assert.equal(nights.length, 1);
  assert.equal(nights[0]!.label, "Night 1");
  assert.equal(nights[0]!.dateLabel, "Wed, Nov 4");
  assert.equal(nights[0]!.djs.length, 20);
});

test("what the public sees of a night's count", () => {
  const close = "2026-11-09T19:00:00Z";
  const during = at("2026-11-07T00:00:00Z");
  const after = at("2026-11-10T00:00:00Z");
  assert.deepEqual(nightCountsShown("public", close, during), { votes: true, ranks: true });
  assert.deepEqual(nightCountsShown("rank_only", close, during), { votes: false, ranks: true });
  assert.deepEqual(nightCountsShown("rank_only", close, after), { votes: true, ranks: true });
  assert.deepEqual(nightCountsShown("final", close, after), { votes: true, ranks: true });
  assert.deepEqual(nightCountsShown("hidden", close, after), { votes: false, ranks: false });
  assert.deepEqual(nightCountsShown("rank_only", null, after), { votes: false, ranks: true });
});
