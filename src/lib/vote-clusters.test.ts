import assert from "node:assert/strict";
import test from "node:test";

import { freshAccountCluster, CLUSTER_THRESHOLD } from "./vote-clusters.ts";

const TODAY = "2026-08-06";
const dayOf = (iso: string) => iso.slice(0, 10);

const votes = (...ids: string[]) => ids.map((voter_id) => ({ voter_id }));
const voter = (id: string, day = TODAY) => ({ id, created_at: `${day}T20:00:00Z` });

test("a crowd past the line is caught, whole cluster returned", () => {
  // Eleven fresh accounts, one network, one DJ: frozen together.
  const ids = Array.from({ length: CLUSTER_THRESHOLD + 1 }, (_, i) => `v${i}`);
  const found = freshAccountCluster(votes(...ids), ids.map((i) => voter(i)), TODAY, dayOf);
  assert.equal(found.length, CLUSTER_THRESHOLD + 1, "every account in the cluster is frozen, not just the newest");
});

test("a household on one wifi is never frozen", () => {
  // The family of five (seven with friends) who all voted for one DJ.
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  const found = freshAccountCluster(votes(...ids), ids.map((i) => voter(i)), TODAY, dayOf);
  assert.equal(found.length, 0);
});

test("up to the line slips through, one more trips it", () => {
  const at = Array.from({ length: CLUSTER_THRESHOLD }, (_, i) => `v${i}`);
  assert.equal(freshAccountCluster(votes(...at), at.map((i) => voter(i)), TODAY, dayOf).length, 0);
  const over = [...at, "extra"];
  assert.equal(freshAccountCluster(votes(...over), over.map((i) => voter(i)), TODAY, dayOf).length, over.length);
});

test("regulars on the venue wifi never trip it", () => {
  // Same network, same DJ, plenty of votes — but the accounts are weeks old.
  // Freshness is what separates a farm from a bar full of repeat voters.
  const ids = ["a", "b", "c", "d", "e", "f"];
  const found = freshAccountCluster(
    votes(...ids),
    ids.map((i) => voter(i, "2026-07-20")),
    TODAY,
    dayOf,
  );
  assert.equal(found.length, 0);
});

test("a mixed room only freezes the fresh accounts, and only past the line", () => {
  const fresh = Array.from({ length: CLUSTER_THRESHOLD }, (_, i) => `n${i}`);
  const mixedIds = ["old1", "old2", ...fresh];
  const mixedVoters = [voter("old1", "2026-07-01"), voter("old2", "2026-07-01"), ...fresh.map((i) => voter(i))];
  assert.equal(freshAccountCluster(votes(...mixedIds), mixedVoters, TODAY, dayOf).length, 0);

  // One more fresh account arrives: the fresh ones freeze, the regulars don't.
  const over = freshAccountCluster(
    votes(...mixedIds, "nX"),
    [...mixedVoters, voter("nX")],
    TODAY,
    dayOf,
  );
  assert.deepEqual(over.sort(), [...fresh, "nX"].sort());
});
