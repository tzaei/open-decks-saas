import assert from "node:assert/strict";
import test from "node:test";

import { nextVotingOpen, votingIsLive } from "./voting-live.ts";

const open = { voting_open: true, current_round: 1 };
const at = (iso: string) => new Date(iso).getTime();

test("a live window means voting is live", () => {
  assert.equal(
    votingIsLive(open, [{ voting_opens_at: "2026-08-05T02:00:00Z", voting_closes_at: "2026-08-09T06:00:00Z" }], at("2026-08-08T20:00:00Z")),
    true,
  );
});

test("every window shut means voting is not live, whatever the switch says", () => {
  // 12:01am Denver on the 9th — one minute after the cohort closed.
  assert.equal(
    votingIsLive(open, [{ voting_opens_at: "2026-08-05T02:00:00Z", voting_closes_at: "2026-08-09T06:00:00Z" }], at("2026-08-09T06:01:00Z")),
    false,
  );
});

test("the switch still wins when it is off", () => {
  assert.equal(
    votingIsLive({ voting_open: false, current_round: 1 }, [{ voting_opens_at: "x", voting_closes_at: "2099-01-01T00:00:00Z" }]),
    false,
  );
});

test("after the lottery rounds there are no windows to be between", () => {
  assert.equal(votingIsLive({ voting_open: true, current_round: 5 }, []), true);
});

test("a competitor with no window at all does not hold voting open", () => {
  assert.equal(votingIsLive(open, [{ voting_opens_at: null, voting_closes_at: null }]), false);
});

test("a window that has not opened yet is not live voting", () => {
  // A competitor drawn on Wednesday night: window written, opens Friday 9am.
  const drawn = [
    {
      voting_opens_at: "2026-08-14T15:00:00Z", // Fri 9:00 AM MDT
      voting_closes_at: "2026-08-17T15:00:00Z", // Mon 9:00 AM MDT
    },
  ];
  // Wednesday, 9pm at the show.
  assert.equal(votingIsLive(open, drawn, at("2026-08-13T03:00:00Z")), false);
  // Thursday, 9pm at the second show.
  assert.equal(votingIsLive(open, drawn, at("2026-08-14T03:00:00Z")), false);
  // Friday, 9:01am — open.
  assert.equal(votingIsLive(open, drawn, at("2026-08-14T15:01:00Z")), true);
  // Monday, 9:01am — closed again.
  assert.equal(votingIsLive(open, drawn, at("2026-08-17T15:01:00Z")), false);
});

test("nextVotingOpen names the Friday while it is still ahead", () => {
  const drawn = [
    { voting_opens_at: "2026-08-14T15:00:00Z", voting_closes_at: "2026-08-17T15:00:00Z" },
  ];
  // Drawn Wednesday night: the board should be able to say "opens Friday".
  assert.equal(nextVotingOpen(drawn, at("2026-08-13T03:00:00Z")), "2026-08-14T15:00:00Z");
  // Once it is open there is nothing to announce.
  assert.equal(nextVotingOpen(drawn, at("2026-08-14T16:00:00Z")), null);
});

test("nextVotingOpen picks the earliest window still ahead", () => {
  const mixed = [
    { voting_opens_at: "2026-08-21T15:00:00Z", voting_closes_at: "2026-08-24T15:00:00Z" },
    { voting_opens_at: "2026-08-14T15:00:00Z", voting_closes_at: "2026-08-17T15:00:00Z" },
  ];
  assert.equal(nextVotingOpen(mixed, at("2026-08-13T03:00:00Z")), "2026-08-14T15:00:00Z");
});
