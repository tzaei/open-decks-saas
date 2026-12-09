import assert from "node:assert/strict";
import test from "node:test";

import { returnedProfileFor, type ProfileCandidate } from "./redraw.ts";

const dj = (o: Partial<ProfileCandidate>): ProfileCandidate => ({
  id: "x", slug: "x", stage_name: "Kaleido", booking_email: "kai@example.com", status: "withdrawn", season: 2, updated_at: "2026-11-05T04:00:00Z", ...o,
});

test("a DJ put back in the hat gets their old profile back", () => {
  const old = dj({ id: "old", slug: "kaleido" });
  assert.equal(returnedProfileFor({ email: "Kai@Example.com ", season: 2 }, [old])?.id, "old");
});

test("only withdrawn profiles of the same season, same email", () => {
  const list = [
    dj({ id: "active", status: "active" }),
    dj({ id: "out", status: "eliminated" }),
    dj({ id: "s1", season: 1 }),
    dj({ id: "other", booking_email: "someone@example.com" }),
  ];
  assert.equal(returnedProfileFor({ email: "kai@example.com", season: 2 }, list), null);
});

test("no email, no match", () => {
  assert.equal(returnedProfileFor({ email: "", season: 2 }, [dj({ booking_email: "" })]), null);
});

test("the newest withdrawn profile wins", () => {
  const list = [dj({ id: "a", updated_at: "2026-10-01T00:00:00Z" }), dj({ id: "b", updated_at: "2026-11-01T00:00:00Z" })];
  assert.equal(returnedProfileFor({ email: "kai@example.com", season: 2 }, list)?.id, "b");
});
