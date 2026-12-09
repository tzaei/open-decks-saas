import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A venue pass: a short-lived token that lets one request act as one venue
 * in the database (role `venue_server`, see migration 0072). Row-level
 * security then shows that venue's rows and nothing else.
 *
 * Signed HS256 with the project's JWT secret, which is what Supabase checks.
 * Pure apart from the clock, so it's tested without a database.
 */

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export type VenuePassClaims = {
  role: "venue_server";
  venue_id: string;
  iss: "open-decks";
  iat: number;
  exp: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Long enough for any one request or server action, short enough that a leaked pass is soon useless. */
export const VENUE_PASS_SECONDS = 5 * 60;

export function signVenuePass(venueId: string, secret: string, nowMs = Date.now()): string {
  if (!UUID.test(venueId)) throw new Error("venue pass: not a venue id");
  if (!secret || secret.length < 32) throw new Error("venue pass: the JWT secret is missing or too short");
  const iat = Math.floor(nowMs / 1000);
  const claims: VenuePassClaims = { role: "venue_server", venue_id: venueId, iss: "open-decks", iat, exp: iat + VENUE_PASS_SECONDS };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(claims));
  const sig = b64url(createHmac("sha256", secret).update(`${head}.${body}`).digest());
  return `${head}.${body}.${sig}`;
}

/** The claims, if the pass is ours, intact and unexpired. For tests and diagnostics. */
export function readVenuePass(token: string, secret: string, nowMs = Date.now()): VenuePassClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  const want = createHmac("sha256", secret).update(`${head}.${body}`).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const h = JSON.parse(Buffer.from(head, "base64url").toString());
    if (h.alg !== "HS256") return null;
    const c = JSON.parse(Buffer.from(body, "base64url").toString()) as VenuePassClaims;
    if (c.role !== "venue_server" || c.iss !== "open-decks" || !UUID.test(c.venue_id)) return null;
    if (c.exp * 1000 <= nowMs) return null;
    return c;
  } catch {
    return null;
  }
}
