import { test } from "node:test";
import assert from "node:assert/strict";

import { SEASON_ONE_JOB_KINDS, jobKindAllowed, retiredKindMessage } from "./outbox-season.ts";

test("every Season 1 kind is refused in Season 2", () => {
  for (const kind of SEASON_ONE_JOB_KINDS) assert.equal(jobKindAllowed(kind, 2), false, kind);
});

test("Season 1 kinds still ran in Season 1", () => {
  for (const kind of SEASON_ONE_JOB_KINDS) assert.equal(jobKindAllowed(kind, 1), true, kind);
});

test("a scheduled campaign runs in any season", () => {
  assert.equal(jobKindAllowed("campaign", 1), true);
  assert.equal(jobKindAllowed("campaign", 2), true);
});

test("unknown kinds never run", () => {
  assert.equal(jobKindAllowed("something_new", 2), false);
});

test("the refusal names the kind and season", () => {
  assert.match(retiredKindMessage("week_results", 2), /week_results.*Season 2/);
});
