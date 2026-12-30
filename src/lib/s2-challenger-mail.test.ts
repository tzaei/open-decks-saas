import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import type { BattleEmailInput, ResultSide } from "./s2-challenger-mail.ts";
import * as __s2_challenger_mail from "./s2-challenger-mail.ts";
const { battleEmailFor, battleResultFor } = branded(__s2_challenger_mail);
import * as __s2_draw_day_mail from "./s2-draw-day-mail.ts";
const { drawDayEmailFor, drawMornings, isNewSignup, morningNow, nextMorning, onePerAddress } = branded(__s2_draw_day_mail);
import * as __email_s2 from "./email-s2.ts";
const { denverLongDay } = branded(__email_s2);

// Wed Nov 25 2026: doors 8 PM, battles from 9 PM, Denver.
const input: BattleEmailInput = {
  stageName: "ALTITUDE",
  seed: 2,
  opponent: { name: "KALEIDO", seed: 39 },
  startsAt: "2026-11-26T04:00:00Z",
  doorsAt: "2026-11-26T03:00:00Z",
  knockoutStartsAt: "2026-12-10T04:00:00Z",
};

test("the date is written out in Denver", () => {
  assert.equal(denverLongDay("2026-11-26T04:00:00Z"), "Wednesday, Nov 25");
  assert.equal(denverLongDay("2026-11-12T03:00:00Z"), "Wednesday, Nov 11");
});

test("Your Knockout battle: the day, when to arrive, where, who, both seeds, how it's decided, the link", () => {
  const m = battleEmailFor({ kind: "challenger_battle" }, input);
  assert.equal(m.subject, "Your Knockout battle: Wednesday, Nov 25");
  assert.match(m.text, /YOUR KNOCKOUT BATTLE/);
  assert.match(m.text, /ALTITUDE vs KALEIDO/);
  assert.match(m.text, /When: Wednesday, Nov 25\. Be there by 8 PM, when doors open, and check in at the door\. The battles start at 9 PM\./);
  assert.match(m.text, /Where: The Warehouse at the Tavern, 2301 Blake St, Denver\./);
  assert.match(m.text, /you're seed #2, up against #39 KALEIDO/);
  assert.match(m.text, /the judges pick the winner/);
  assert.match(m.text, /through to the Quarter Finals/);
  assert.match(m.text, /https:\/\/opendecks\.taverndenver\.com\/knockouts/);
  assert.doesNotMatch(m.text, /replaces/);
  assert.match(m.html, /ALTITUDE vs KALEIDO/);
});

test("Your battle moved: the new day, and it says it replaces the earlier email", () => {
  const m = battleEmailFor({ kind: "challenger_moved" }, { ...input, startsAt: "2026-12-03T04:00:00Z", doorsAt: "2026-12-03T03:00:00Z" });
  assert.equal(m.subject, "Change: your Knockout battle is now Wednesday, Dec 2");
  assert.match(m.text, /YOUR BATTLE MOVED/);
  assert.match(m.text, /This replaces our earlier email\./);
  assert.match(m.text, /When: Wednesday, Dec 2/);
});

test("Knockout night reminder: tonight, be there by doors, the opponent", () => {
  const m = battleEmailFor({ kind: "challenger_reminder" }, input);
  assert.equal(m.subject, "Tonight: your Knockout battle vs KALEIDO");
  assert.match(m.text, /Tonight: Wednesday, Nov 25, The Warehouse at the Tavern/);
  assert.match(m.text, /Be there by: 8 PM/);
  assert.match(m.text, /#2 ALTITUDE vs #39 KALEIDO/);
});

test("the three-way: both opponents and seeds, one of the three goes through", () => {
  const three = { ...input, seed: 71, opponent: { name: "KALEIDO", seed: 72 }, secondOpponent: { name: "JDAWG", seed: 73 } };
  const m = battleEmailFor({ kind: "challenger_battle" }, three);
  assert.equal(m.subject, "Your Knockout battle: Wednesday, Nov 25");
  assert.match(m.text, /ALTITUDE vs KALEIDO vs JDAWG/);
  assert.match(m.text, /in a three-way battle against #72 KALEIDO and #73 JDAWG/);
  assert.match(m.text, /only that DJ goes through/);
  assert.match(battleEmailFor({ kind: "challenger_moved" }, three).text, /This replaces our earlier email/);
  const r = battleEmailFor({ kind: "challenger_reminder" }, three);
  assert.equal(r.subject, "Tonight: your Knockout battle vs KALEIDO and JDAWG");
  assert.match(r.text, /#71 ALTITUDE vs #72 KALEIDO vs #73 JDAWG/);
  for (const kind of ["challenger_battle", "challenger_moved", "challenger_reminder"] as const) {
    const lines = battleEmailFor({ kind }, three).text.split("\n").filter((l) => l.trim().length > 20);
    assert.equal(new Set(lines).size, lines.length, kind);
  }
});

test("a legacy bye: straight through to the Quarter Finals, with their date when known", () => {
  const bye = { ...input, seed: 1, opponent: null, startsAt: null, doorsAt: null };
  const m = battleEmailFor({ kind: "challenger_battle" }, bye);
  assert.equal(m.subject, "You're straight through to the Quarter Finals");
  assert.match(m.text, /You're seed #1/);
  assert.match(m.text, /Next: the Quarter Finals, Wednesday, Dec 9/);
  const unknown = battleEmailFor({ kind: "challenger_battle" }, { ...bye, knockoutStartsAt: null });
  assert.match(unknown.text, /We'll email you the date as soon as it's set/);
  assert.match(battleEmailFor({ kind: "challenger_moved" }, bye).text, /This replaces our earlier email/);
});

test("no line says the same thing twice", () => {
  for (const kind of ["challenger_battle", "challenger_moved", "challenger_reminder"] as const) {
    const lines = battleEmailFor({ kind }, input).text.split("\n").filter((l) => l.trim().length > 20);
    assert.equal(new Set(lines).size, lines.length, kind);
  }
});

/* ------------------------------------------------- the result email */

const sides: ResultSide[] = [
  { id: "alt", name: "ALTITUDE", seed: 2, judges: 24, tickets: 3 },
  { id: "kal", name: "KALEIDO", seed: 39, judges: 22, tickets: 0 },
];
const qf = { startsAt: "2026-12-10T04:00:00Z", doorsAt: "2026-12-10T03:00:00Z" }; // Wed Dec 9, doors 8 PM

test("Knockout result, winner: through to the Quarter Finals, its date, mandatory, keep an eye out", () => {
  const m = battleEmailFor({ kind: "challenger_result" }, { ...input, result: battleResultFor(sides, "alt", "alt"), quarterFinal: qf });
  assert.equal(m.subject, "You're through to the Quarter Finals, ALTITUDE");
  assert.match(m.text, /Congratulations\. You beat KALEIDO in your Knockout battle on Wednesday, Nov 25\. You're through to the Quarter Finals\./);
  assert.match(m.text, /Attending is mandatory\.\nYou must be at the Quarter Finals on Wednesday, Dec 9 at The Warehouse at the Tavern, 2301 Blake St, Denver, by 8 PM\. If you're not there, you're out of the competition\./);
  assert.match(m.html, /<table[^>]*>[\s\S]*Judges[\s\S]*Door[\s\S]*Points/);
  assert.doesNotMatch(m.text, /Can't make it/);
  assert.match(m.text, /Keep an eye on your email and the website\. The details are coming: how many go through, who's judging and the timings\./);
  assert.match(m.text, /THE SCORES/);
  assert.match(m.text, /WINNER ALTITUDE: judges 24 \+ 3 door tickets \(\+6\) = 30 points/);
  assert.match(m.text, /KALEIDO: judges 22 points/);
  assert.doesNotMatch(m.text, /next season/i);
  // No Quarter Finals night on the calendar yet: it says the date is coming.
  const noDate = battleEmailFor({ kind: "challenger_result" }, { ...input, result: battleResultFor(sides, "alt", "alt"), quarterFinal: null });
  assert.match(noDate.text, /You must be at the Quarter Finals\. The date is on its way\./);
  assert.match(noDate.text, /mandatory/);
});

test("Knockout result, loser: a thank-you, the run ends, next season, come and support", () => {
  const m = battleEmailFor(
    { kind: "challenger_result" },
    { ...input, stageName: "KALEIDO", seed: 39, opponent: { name: "ALTITUDE", seed: 2 }, result: battleResultFor(sides, "alt", "kal"), quarterFinal: qf },
  );
  assert.equal(m.subject, "Thank you for playing, KALEIDO");
  assert.match(m.text, /ALTITUDE won your Knockout battle on Wednesday, Nov 25, so your Season 2 run ends here\./);
  assert.match(m.text, /Thank you for stepping up to play, and for being part of OPEN DECKS Season 2\./);
  assert.match(m.text, /We'd love to see you back next season\./);
  assert.match(m.text, /Come and support the rest of Season 2\./);
  assert.match(m.text, /ALTITUDE: judges 24 \+ 3 door tickets/);
  // Nothing about the Quarter Finals date or attending.
  assert.doesNotMatch(m.text, /Dec 9|mandatory/);
});

test("Knockout result: the scores line only when the judges' totals were entered", () => {
  const noTotals = sides.map((x) => ({ ...x, judges: null }));
  const r = battleResultFor(noTotals, "alt", "kal")!;
  assert.deepEqual(r, { through: false, winnerName: "ALTITUDE", scores: [], rows: [] });
  const m = battleEmailFor({ kind: "challenger_result" }, { ...input, stageName: "KALEIDO", opponent: { name: "ALTITUDE", seed: 2 }, result: r });
  assert.doesNotMatch(m.text, /scores|judges \d/i);
  const partial = [sides[0]!, { ...sides[1]!, judges: null }];
  assert.deepEqual(battleResultFor(partial, "alt", "alt")!.scores, []);
});

test("Knockout result, the three-way: both losers get a thank-you naming the winner, the winner names both", () => {
  const three: ResultSide[] = [
    { id: "s71", name: "ALTITUDE", seed: 71, judges: 18, tickets: 0 },
    { id: "s72", name: "KALEIDO", seed: 72, judges: 21, tickets: 0 },
    { id: "s73", name: "JDAWG", seed: 73, judges: 20, tickets: 2 },
  ];
  const letter = (me: ResultSide) => {
    const others = three.filter((x) => x.id !== me.id);
    return battleEmailFor(
      { kind: "challenger_result" },
      {
        ...input,
        stageName: me.name,
        seed: me.seed,
        opponent: { name: others[0]!.name, seed: others[0]!.seed },
        secondOpponent: { name: others[1]!.name, seed: others[1]!.seed },
        result: battleResultFor(three, "s73", me.id),
        quarterFinal: qf,
      },
    );
  };
  for (const loser of three.slice(0, 2)) {
    const m = letter(loser);
    assert.equal(m.subject, `Thank you for playing, ${loser.name}`);
    assert.match(m.text, /JDAWG won your three-way battle on Wednesday, Nov 25, so your Season 2 run ends here\./);
    assert.match(m.text, /next season/);
    assert.match(m.text, /JDAWG: judges 20 \+ 2 door tickets \(\+4\) = 24 points/);
  }
  const w = letter(three[2]!);
  assert.equal(w.subject, "You're through to the Quarter Finals, JDAWG");
  assert.match(w.text, /You won your three-way battle against ALTITUDE and KALEIDO on Wednesday, Nov 25\./);
  assert.match(w.text, /mandatory/);
});

test("Knockout result: never written without a published result", () => {
  assert.equal(battleResultFor(sides, null, "alt"), null);
  assert.equal(battleResultFor(sides, "alt", "nobody"), null);
  assert.throws(() => battleEmailFor({ kind: "challenger_result" }, input), /No published result/);
});

test("Knockout result: no line says the same thing twice", () => {
  for (const me of ["alt", "kal"]) {
    const m = battleEmailFor({ kind: "challenger_result" }, { ...input, result: battleResultFor(sides, "alt", me), quarterFinal: qf });
    const lines = m.text.split("\n").filter((l) => l.trim().length > 20);
    assert.equal(new Set(lines).size, lines.length, me);
  }
});

/* ------------------------------------------------- Open Decks mornings */

const nights = [
  { id: "n1", startsAt: "2026-11-05T03:00:00Z", doorsAt: "2026-11-05T03:00:00Z" },
  { id: "n2", startsAt: "2026-11-12T03:00:00Z", doorsAt: "2026-11-12T03:00:00Z" },
  { id: "nx", startsAt: "2026-11-19T03:00:00Z", doorsAt: null, status: "cancelled" },
  { id: "n3", startsAt: "2026-11-19T03:00:00Z", doorsAt: "2026-11-19T03:00:00Z" },
];

test("Open Decks mornings: every night but the first, the last one marked", () => {
  const m = drawMornings(nights);
  assert.deepEqual(m.map((x) => [x.night.id, x.seq, x.last]), [
    ["n2", 20261111, false],
    ["n3", 20261118, true],
  ]);
  assert.equal(new Date(m[0]!.at).toISOString(), "2026-11-11T17:00:00.000Z"); // 10 AM Denver
  assert.deepEqual(drawMornings(nights.slice(0, 1)), []);
});

test("only between 10 AM and doors on the day", () => {
  const m = drawMornings(nights);
  assert.equal(morningNow(m, Date.parse("2026-11-11T16:59:00Z")), null);
  assert.equal(morningNow(m, Date.parse("2026-11-11T20:00:00Z"))?.night.id, "n2");
  assert.equal(morningNow(m, Date.parse("2026-11-12T03:30:00Z")), null);
  assert.equal(nextMorning(m, Date.parse("2026-11-12T03:30:00Z"))?.night.id, "n3");
});

test("one email per address", () => {
  assert.deepEqual(
    onePerAddress([
      { email: "A@x.com", id: 1 },
      { email: "a@x.com ", id: 2 },
      { email: "", id: 3 },
      { email: "b@x.com", id: 4 },
    ]).map((r) => r.id),
    [1, 4],
  );
});

test("Still in the hat: tonight's date, doors, check in, in the room to be picked; the last one says so", () => {
  const n = { stageName: "Low Orbit", startsAt: "2026-11-12T03:00:00Z", doorsAt: "2026-11-12T03:00:00Z", last: false };
  const m = drawDayEmailFor("hat_tonight", n);
  assert.equal(m.subject, "Tonight: your name's still in the hat");
  assert.match(m.text, /Your name is still in the hat/);
  assert.match(m.text, /Tonight: Wednesday, Nov 11 at The Warehouse at the Tavern, 2301 Blake St, Denver\. Doors 8 PM\./);
  assert.match(m.text, /another chance to be drawn/);
  assert.match(m.text, /You have to be in the room to be picked/);
  assert.doesNotMatch(m.text, /Last chance/);
  const last = drawDayEmailFor("hat_tonight", { ...n, last: true });
  assert.equal(last.subject, "Last draw night tonight: your name's still in the hat");
  assert.match(last.text, /Last chance: this is the last draw night of Season 2/);
});

test("You don't need to come tonight: through to the Knockouts, next date coming", () => {
  const m = drawDayEmailFor("no_need_tonight", { stageName: "ALTITUDE", startsAt: "2026-11-12T03:00:00Z", doorsAt: null, last: false });
  assert.equal(m.subject, "No need to come tonight, ALTITUDE");
  assert.match(m.text, /You don't need to be at tonight's Open Decks night \(Wednesday, Nov 11\)/);
  assert.match(m.text, /through to the Knockouts/);
  assert.match(m.text, /every drawn DJ plays one battle on a Knockout night/);
  assert.match(m.text, /emailed to you and shown on the website soon/);
});

test("You're in the hat: a sign-up since the last Open Decks night gets the welcome, not \"still\"", () => {
  const n = { stageName: "New Kid", startsAt: "2026-11-12T03:00:00Z", doorsAt: "2026-11-12T03:00:00Z", last: false, fresh: true };
  const m = drawDayEmailFor("hat_tonight", n);
  assert.equal(m.subject, "Tonight: you're in the hat");
  assert.doesNotMatch(m.text, /still in the hat/i);
  assert.match(m.text, /Thanks for signing up/);
  assert.match(m.text, /Doors 8 PM/);
  assert.match(m.text, /XDJ-AZ/);
  assert.equal(drawDayEmailFor("hat_tonight", { ...n, last: true }).subject, "Last draw night tonight: you're in the hat");
});

test("New since the last night: signed up after the night before ended", () => {
  const ms = drawMornings([
    { id: "a", startsAt: "2026-11-05T03:00:00Z", doorsAt: null },
    { id: "b", startsAt: "2026-11-12T03:00:00Z", doorsAt: null },
  ]);
  const m = ms[0]!;
  assert.equal(isNewSignup("2026-10-20T18:00:00Z", m), false); // before Night 1
  assert.equal(isNewSignup("2026-11-05T04:30:00Z", m), false); // at the door on Night 1
  assert.equal(isNewSignup("2026-11-08T18:00:00Z", m), true); // since
  assert.equal(isNewSignup(null, m), false);
});
