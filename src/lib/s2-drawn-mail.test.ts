import { test } from "node:test";

import { branded } from "./test-brand.ts";
import assert from "node:assert/strict";

import type { DrawnCandidate } from "./s2-drawn-mail.ts";
import * as __s2_drawn_mail from "./s2-drawn-mail.ts";
const { drawnNightOf, drawnSendAt, dueDrawn } = branded(__s2_drawn_mail);

test("drawn email goes at 8 AM Denver the morning after the night", () => {
  // Wed Nov 11 night (doors 8 PM MT = Nov 12 03:00Z) → Thu Nov 12, 8 AM MT = 15:00Z.
  assert.equal(drawnNightOf("2026-11-12T03:00:00Z", null), "2026-11-11");
  assert.equal(new Date(drawnSendAt("2026-11-11")).toISOString(), "2026-11-12T15:00:00.000Z");
  // A draw at 11:30 PM still belongs to that night.
  assert.equal(drawnNightOf(null, "2026-11-12T06:30:00Z"), "2026-11-11");
});

test("only due, unsent, and before their voting closes", () => {
  const at = drawnSendAt("2026-11-11");
  const c = (djId: string, closesAt: string | null): DrawnCandidate => ({
    djId, stageName: djId, email: `${djId}@x.com`, slug: djId, kitToken: null, opensAt: null, closesAt, at,
  });
  const list = [c("a", "2026-11-16T19:00:00Z"), c("b", "2026-11-16T19:00:00Z"), c("old", "2026-11-09T19:00:00Z")];
  assert.deepEqual(dueDrawn(list, new Set(), at - 60_000), []); // drawn night: nothing yet
  assert.deepEqual(dueDrawn(list, new Set(["b"]), at).map((x) => x.djId), ["a"]);
});
