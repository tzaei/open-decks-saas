import test from "node:test";
import assert from "node:assert/strict";

import { decideVote, isTokenUsable, looksDisposable } from "./voting.ts";
import {
  denverToday,
  voteDay,
  nextVoteUnlock,
  nightClosesAt,
  nightHasPassed,
  seasonProgress,
} from "./dates.ts";

const OPEN = {
  votingOpen: true,
  today: "2026-08-12",
  ipRegistrationsToday: 0,
  ipRegistrationCap: 25,
};

const STRANGER = { exists: false, verified: false, lastVoteDate: null };

test("a verified voter who hasn't voted today votes in one tap", () => {
  const outcome = decideVote(
    { exists: true, verified: true, lastVoteDate: "2026-08-11" },
    OPEN,
    false,
  );
  assert.equal(outcome.status, "recorded");
});

test("a verified voter who already voted today is turned away", () => {
  const outcome = decideVote(
    { exists: true, verified: true, lastVoteDate: OPEN.today },
    OPEN,
    false,
  );
  assert.equal(outcome.status, "already_voted");
});

test("a stranger with no email is asked for one", () => {
  assert.equal(decideVote(STRANGER, OPEN, false).status, "needs_email");
});

test("a stranger with an email gets a verification code", () => {
  assert.equal(decideVote(STRANGER, OPEN, true).status, "verification_sent");
});

test("closed voting beats every other state", () => {
  const outcome = decideVote(
    { exists: true, verified: true, lastVoteDate: null },
    { ...OPEN, votingOpen: false },
    true,
  );
  assert.equal(outcome.status, "closed");
});

test("the IP cap throttles new signups but never returning voters", () => {
  const saturated = { ...OPEN, ipRegistrationsToday: 25 };

  // A new person on a saturated network is asked to come back.
  assert.equal(decideVote(STRANGER, saturated, true).status, "rate_limited");

  // The whole point: a room full of regulars on venue wifi votes normally.
  const regular = { exists: true, verified: true, lastVoteDate: "2026-08-11" };
  assert.equal(decideVote(regular, saturated, false).status, "recorded");

  // An unverified but known voter is also not treated as a new registration.
  const known = { exists: true, verified: false, lastVoteDate: null };
  assert.equal(decideVote(known, saturated, true).status, "verification_sent");
});

test("a voter with a stale last-vote date votes again", () => {
  const outcome = decideVote(
    { exists: true, verified: true, lastVoteDate: "2026-08-01" },
    OPEN,
    false,
  );
  assert.equal(outcome.status, "recorded");
});

test("disposable domains are flagged, real ones are not", () => {
  assert.equal(looksDisposable("someone@mailinator.com"), true);
  assert.equal(looksDisposable("SOMEONE@YOPMAIL.COM"), true);
  assert.equal(looksDisposable("real.person@gmail.com"), false);
});

test("a code is single use and expires", () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const past = new Date(Date.now() - 60_000).toISOString();

  assert.equal(isTokenUsable({ expires_at: future, consumed_at: null }), true);
  assert.equal(isTokenUsable({ expires_at: past, consumed_at: null }), false);
  assert.equal(
    isTokenUsable({ expires_at: future, consumed_at: new Date().toISOString() }),
    false,
  );
});

test("a show-night vote is charged to the next day", () => {
  // Wednesday Aug 5 2026 is opening night. 03:30 UTC on Aug 6 is 21:30 MDT
  // on the Wednesday — mid-set.
  const duringTheSet = new Date("2026-08-06T03:30:00Z");
  assert.equal(voteDay(duringTheSet), "2026-08-06");

  // Five past midnight. Calendar date has flipped; the vote day has not,
  // which is the whole point — no second vote from the same room.
  const justAfterMidnight = new Date("2026-08-06T06:05:00Z");
  assert.equal(voteDay(justAfterMidnight), "2026-08-06");

  // 01:00 MDT — a DJ drawn late gets the same day as one drawn at 9pm.
  assert.equal(voteDay(new Date("2026-08-06T07:00:00Z")), "2026-08-06");

  // And the calendar day is untouched: admin screens still say Aug 5.
  assert.equal(denverToday(duringTheSet), "2026-08-05");
});

test("an ordinary day still rolls at midnight", () => {
  // Thursday Aug 6, 11pm MDT. Not a show night, so no shift.
  assert.equal(voteDay(new Date("2026-08-07T05:00:00Z")), "2026-08-06");

  // Friday Aug 7, 00:01 MDT — a fresh day, and the first vote since the show.
  assert.equal(voteDay(new Date("2026-08-07T06:01:00Z")), "2026-08-07");
});

test("the boundary survives the November DST change", () => {
  // Nov 1 2026 is the fall-back day; Denver is UTC-7 afterwards.
  const before = new Date("2026-11-01T07:30:00Z"); // 01:30 MDT on Nov 1
  assert.equal(denverToday(before), "2026-11-01");

  const after = new Date("2026-11-02T06:30:00Z"); // 23:30 MST on Nov 1
  assert.equal(denverToday(after), "2026-11-01");

  const rolled = new Date("2026-11-02T07:30:00Z"); // 00:30 MST on Nov 2
  assert.equal(denverToday(rolled), "2026-11-02");
});

test("voting at the show locks you out until the day after tomorrow", () => {
  // The scenario that drove this rule: vote for a DJ during Wednesday's set,
  // and the next vote is Friday at midnight — not 12:01 that same night, and
  // not Thursday.
  const duringTheSet = new Date("2026-08-06T03:30:00Z"); // Wed 21:30 MDT
  const unlock = nextVoteUnlock(duringTheSet);

  // Midnight Denver on Friday Aug 7 is 06:00 UTC.
  assert.equal(unlock.toISOString(), "2026-08-07T06:00:00.000Z");
  assert.ok(unlock.getTime() > duringTheSet.getTime());

  // A minute before the unlock the vote day is unchanged; a minute after it
  // has moved on.
  assert.equal(voteDay(new Date(unlock.getTime() - 60_000)), voteDay(duringTheSet));
  assert.notEqual(voteDay(new Date(unlock.getTime() + 60_000)), voteDay(duringTheSet));
});

test("an ordinary day unlocks at the next midnight", () => {
  const sundayAfternoon = new Date("2026-08-09T20:00:00Z"); // 14:00 MDT Sun
  const unlock = nextVoteUnlock(sundayAfternoon);
  assert.equal(unlock.toISOString(), "2026-08-10T06:00:00.000Z");
});

test("a night stays current until 2am the next morning", () => {
  // Wednesday Aug 5 2026, 9pm Denver (MDT, UTC-6) = Aug 6 03:00 UTC.
  const showNight = "2026-08-06T03:00:00Z";

  // 2am Denver on Aug 6 is 08:00 UTC.
  assert.equal(nightClosesAt(showNight).toISOString(), "2026-08-06T08:00:00.000Z");

  // During the set: not past.
  assert.equal(nightHasPassed(showNight, new Date("2026-08-06T04:30:00Z")), false);

  // After midnight but before close — still tonight's show, not history.
  assert.equal(nightHasPassed(showNight, new Date("2026-08-06T07:30:00Z")), false);

  // 2:01am Denver: over.
  assert.equal(nightHasPassed(showNight, new Date("2026-08-06T08:01:00Z")), true);

  // The following afternoon: definitely over.
  assert.equal(nightHasPassed(showNight, new Date("2026-08-06T20:00:00Z")), true);
});

test("the 2am close survives the DST changeover", () => {
  // A night starting Oct 31 2026 9pm MDT; Nov 1 is the fall-back day, so 2am
  // on Nov 1 lands at 08:00 UTC (MDT ends at 2am, offset still -6 at 07:59).
  const halloween = "2026-11-01T03:00:00Z";
  const closes = nightClosesAt(halloween);
  assert.equal(closes.toISOString(), "2026-11-01T08:00:00.000Z");
  assert.equal(nightHasPassed(halloween, new Date("2026-11-01T07:00:00Z")), false);
  assert.equal(nightHasPassed(halloween, new Date("2026-11-01T09:00:00Z")), true);
});

test("season progress runs from opening night to the finale", () => {
  const start = "2026-08-05";
  const end = "2026-10-07";

  assert.equal(seasonProgress(start, end, new Date("2026-07-01T12:00:00Z")), 0);
  assert.equal(seasonProgress(start, end, new Date("2026-12-01T12:00:00Z")), 1);

  const mid = seasonProgress(start, end, new Date("2026-09-06T12:00:00Z"));
  assert.ok(mid > 0.4 && mid < 0.6, `expected mid-season, got ${mid}`);
});
