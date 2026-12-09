import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { readVenuePass, signVenuePass, VENUE_PASS_SECONDS } from "./venue-pass.ts";

const secret = "a-test-secret-that-is-at-least-32-characters";
const venue = "11111111-1111-1111-1111-111111111111";
const now = Date.UTC(2026, 11, 9, 20, 0, 0);

test("a pass names one venue and the venue_server role", () => {
  const c = readVenuePass(signVenuePass(venue, secret, now), secret, now);
  assert.ok(c);
  assert.equal(c.venue_id, venue);
  assert.equal(c.role, "venue_server");
  assert.equal(c.exp - c.iat, VENUE_PASS_SECONDS);
});

test("it's a standard HS256 token, the shape Supabase checks", () => {
  const [head, body, sig] = signVenuePass(venue, secret, now).split(".");
  assert.deepEqual(JSON.parse(Buffer.from(head, "base64url").toString()), { alg: "HS256", typ: "JWT" });
  assert.equal(sig, createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url"));
});

test("a pass expires", () => {
  const t = signVenuePass(venue, secret, now);
  assert.ok(readVenuePass(t, secret, now + (VENUE_PASS_SECONDS - 1) * 1000));
  assert.equal(readVenuePass(t, secret, now + VENUE_PASS_SECONDS * 1000), null);
});

test("a tampered or foreign pass is refused", () => {
  const t = signVenuePass(venue, secret, now);
  const [head, , sig] = t.split(".");
  const other = Buffer.from(JSON.stringify({ role: "venue_server", venue_id: "22222222-2222-2222-2222-222222222222", iss: "open-decks", iat: now / 1000, exp: now / 1000 + 300 })).toString("base64url");
  assert.equal(readVenuePass(`${head}.${other}.${sig}`, secret, now), null);
  assert.equal(readVenuePass(t, "a-different-secret-also-32-characters-long", now), null);
  assert.equal(readVenuePass("not.a.token", secret, now), null);
});

test("no pass without a real venue id and a real secret", () => {
  assert.throws(() => signVenuePass("bar-one", secret, now));
  assert.throws(() => signVenuePass(venue, "short", now));
  assert.throws(() => signVenuePass(venue, "", now));
});
