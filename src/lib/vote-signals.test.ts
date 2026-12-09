import test from "node:test";
import assert from "node:assert/strict";

import { analyzeVotes, type VoteRow, type VoterRow } from "./vote-signals.ts";

const T0 = Date.parse("2026-08-05T22:00:00-06:00");

function vote(over: Partial<VoteRow> & { id: string }): VoteRow {
  return {
    dj_id: "dj-1",
    voter_id: `voter-${over.id}`,
    ip_hash: "ip-a",
    vote_date: "2026-08-05",
    created_at: new Date(T0).toISOString(),
    user_agent: "Mozilla/5.0 (iPhone)",
    ...over,
  };
}

function voter(id: string, createdAt = T0 - 86_400_000): VoterRow {
  return {
    id,
    created_at: new Date(createdAt).toISOString(),
    flagged: false,
    flag_reason: null,
    created_ip_hash: "ip-a",
  };
}

test("a quiet night raises nothing", () => {
  const votes = Array.from({ length: 6 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      ip_hash: `ip-${i}`,
      created_at: new Date(T0 + i * 600_000).toISOString(),
      user_agent: `Mozilla/5.0 (device ${i})`,
    }),
  );
  assert.equal(analyzeVotes(votes, votes.map((v) => voter(v.voter_id))).length, 0);
});

test("five votes from one network inside 20 seconds is suspicious", () => {
  const votes = Array.from({ length: 5 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      created_at: new Date(T0 + i * 3000).toISOString(),
      user_agent: `Mozilla/5.0 (device ${i})`,
    }),
  );
  const found = analyzeVotes(votes, votes.map((v) => voter(v.voter_id)));
  const burst = found.find((s) => s.id.startsWith("burst:"));
  assert.ok(burst, "expected a burst signal");
  assert.equal(burst.severity, "suspicious");
  assert.equal(burst.voteIds.length, 5);
});

test("the same five votes spread over an hour is not a burst", () => {
  const votes = Array.from({ length: 5 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      created_at: new Date(T0 + i * 720_000).toISOString(),
      user_agent: `Mozilla/5.0 (device ${i})`,
    }),
  );
  const found = analyzeVotes(votes, votes.map((v) => voter(v.voter_id)));
  assert.equal(found.filter((s) => s.id.startsWith("burst:")).length, 0);
});

// This test used to assert the opposite, on the theory that a shared device
// across many networks was "the tell". Opening night disproved it: ten real
// people on ten networks, six different DJs, seven hours apart, all carrying
// the same iPhone — reported to staff as a script. The device string is only
// worth raising when the networks are concentrated too.
test("one device across many networks is a crowd, not a script", () => {
  const votes = Array.from({ length: 9 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      ip_hash: `ip-${i}`, // nine people, nine connections
      created_at: new Date(T0 + i * 300_000).toISOString(),
      user_agent: "Mozilla/5.0 (identical)",
    }),
  );
  const found = analyzeVotes(votes, votes.map((v) => voter(v.voter_id)));
  assert.equal(
    found.filter((s) => s.id.startsWith("agent:")).length,
    0,
    "a shared phone model is not evidence on its own",
  );
});

test("many accounts on one device and one network is suspicious", () => {
  const votes = Array.from({ length: 9 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      ip_hash: "one-network",
      created_at: new Date(T0 + i * 300_000).toISOString(),
      user_agent: "Mozilla/5.0 (identical)",
    }),
  );
  const found = analyzeVotes(votes, votes.map((v) => voter(v.voter_id)));
  const agent = found.find((s) => s.id.startsWith("agent:"));
  assert.ok(agent, "expected a device signal");
  assert.equal(agent.severity, "suspicious");
});

test("a scripted client is called out by name", () => {
  const votes = [
    vote({ id: "v1", user_agent: "python-requests/2.31" }),
    vote({ id: "v2", voter_id: "voter-2", user_agent: "python-requests/2.31" }),
  ];
  const found = analyzeVotes(votes, votes.map((v) => voter(v.voter_id)));
  const tool = found.find((s) => s.id.startsWith("tool:"));
  assert.ok(tool, "expected an automated-client signal");
  assert.equal(tool.severity, "suspicious");
});

test("ten accounts made and used within minutes is suspicious", () => {
  const votes = Array.from({ length: 10 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      created_at: new Date(T0 + i * 60_000).toISOString(),
      user_agent: `Mozilla/5.0 (device ${i})`,
    }),
  );
  // Each account was created one minute before it voted.
  const voters = votes.map((v) =>
    voter(v.voter_id, Date.parse(v.created_at) - 60_000),
  );
  const found = analyzeVotes(votes, voters);
  const fresh = found.find((s) => s.id.startsWith("fresh:"));
  assert.ok(fresh, "expected a fresh-account signal");
  assert.equal(fresh.severity, "suspicious");
});

test("a busy venue is surfaced as expected, not suspicious", () => {
  // 20 people, one wifi, spread across the night, all different phones.
  const votes = Array.from({ length: 20 }, (_, i) =>
    vote({
      id: `v${i}`,
      voter_id: `voter-${i}`,
      created_at: new Date(T0 + i * 300_000).toISOString(),
      user_agent: `Mozilla/5.0 (device ${i})`,
    }),
  );
  const voters = votes.map((v) => voter(v.voter_id));
  const found = analyzeVotes(votes, voters);

  assert.equal(
    found.filter((s) => s.severity === "suspicious").length,
    0,
    "a normal show night must not be called suspicious",
  );
  const network = found.find((s) => s.id.startsWith("network:"));
  assert.ok(network, "expected the shared-network note");
  assert.equal(network.severity, "watch");
});

test("suspicious signals sort above expected ones", () => {
  const burst = Array.from({ length: 5 }, (_, i) =>
    vote({
      id: `b${i}`,
      voter_id: `voter-b${i}`,
      created_at: new Date(T0 + i * 2000).toISOString(),
      user_agent: `Mozilla/5.0 (device ${i})`,
    }),
  );
  const bulk = Array.from({ length: 16 }, (_, i) =>
    vote({
      id: `n${i}`,
      voter_id: `voter-n${i}`,
      created_at: new Date(T0 + 3_600_000 + i * 300_000).toISOString(),
      user_agent: `Mozilla/5.0 (other ${i})`,
    }),
  );
  const all = [...burst, ...bulk];
  const found = analyzeVotes(all, all.map((v) => voter(v.voter_id)));
  assert.equal(found[0].severity, "suspicious");
});

test("a room full of iPhones is not a script", () => {
  // Opening night, exactly: ten accounts sharing the most common phone string
  // in the country, each on their own network, spread over hours.
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15";
  const votes = Array.from({ length: 10 }, (_, i) => ({
    id: `v${i}`,
    voter_id: `voter${i}`,
    dj_id: `dj${i % 6}`,
    ip_hash: `net${i}`,
    user_agent: ua,
    created_at: new Date(Date.UTC(2026, 7, 6, 3 + i, 0, 0)).toISOString(),
    vote_date: "2026-08-06",
  }));

  const signals = analyzeVotes(votes as never, [] as never);
  assert.equal(
    signals.filter((s) => s.id.startsWith("agent:")).length,
    0,
    "ten people on ten networks must not be called a script",
  );
});

test("the same device on one network still gets caught", () => {
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15";
  const votes = Array.from({ length: 10 }, (_, i) => ({
    id: `v${i}`,
    voter_id: `voter${i}`,
    dj_id: "dj1",
    ip_hash: "one-network",
    user_agent: ua,
    created_at: new Date(Date.UTC(2026, 7, 6, 3, i, 0)).toISOString(),
    vote_date: "2026-08-06",
  }));

  const signals = analyzeVotes(votes as never, [] as never);
  assert.ok(
    signals.some((s) => s.id.startsWith("agent:")),
    "ten accounts, one device, one network is the real thing",
  );
});
