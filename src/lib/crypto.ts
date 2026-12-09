import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";

/**
 * Voter identity handling.
 *
 * Emails are stored twice: an HMAC for lookup (deterministic, not reversible)
 * and an AES-GCM ciphertext for the CSV export the venue actually needs. IPs
 * are only ever hashed — a raw address never touches the database.
 */

function requireSecret(name: string): string {
  const value = process.env[name];
  if (!value || value.length < 32) {
    throw new Error(
      `${name} is missing or too short. Generate one with: openssl rand -hex 32`,
    );
  }
  return value;
}

export function hashEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  return createHmac("sha256", requireSecret("VOTER_EMAIL_PEPPER"))
    .update(normalized)
    .digest("hex");
}

/**
 * IPs are salted per-day, so the same address produces a different hash
 * tomorrow. That is enough to spot a burst within one night while making the
 * store useless as a long-term tracking log.
 */
export function hashIp(ip: string, day: string): string {
  return createHmac("sha256", requireSecret("VOTER_IP_SALT"))
    .update(`${day}:${ip}`)
    .digest("hex");
}

export function encryptEmail(email: string): string {
  const key = Buffer.from(requireSecret("VOTER_EMAIL_KEY"), "hex");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([
    cipher.update(email.trim().toLowerCase(), "utf8"),
    cipher.final(),
  ]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(
    ".",
  );
}

export function decryptEmail(payload: string): string {
  const key = Buffer.from(requireSecret("VOTER_EMAIL_KEY"), "hex");
  const [ivB64, tagB64, dataB64] = payload.split(".");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/** Six digits, uniformly drawn, easy to read off a phone at a loud show. */
export function generateVoteCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCode(code: string): string {
  return createHmac("sha256", requireSecret("VOTER_EMAIL_PEPPER"))
    .update(`code:${code}`)
    .digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * The returning-voter cookie: a signed voter id, so tomorrow's vote is one tap
 * with no second email. Signed rather than encrypted — it holds no secret, it
 * just must not be forgeable.
 */
export function signVoterCookie(voterId: string): string {
  const sig = createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET"))
    .update(voterId)
    .digest("base64url");
  return `${voterId}.${sig}`;
}

export function readVoterCookie(value: string | undefined): string | null {
  if (!value) return null;
  const idx = value.lastIndexOf(".");
  if (idx < 0) return null;
  const id = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  const expected = createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET"))
    .update(id)
    .digest("base64url");
  return safeEqual(sig, expected) ? id : null;
}

/**
 * One-click unsubscribe, without a lookup table.
 *
 * The address is carried in the link and signed, so the opt-out page needs no
 * session, no account, and no database round trip to know whose preference it
 * is changing — which matters because the person clicking it is, by
 * definition, someone who does not want to interact with us any further.
 *
 * Signed rather than encrypted: it is the recipient's own address, so it is not
 * a secret from them. What it must not be is *forgeable*, or anyone could
 * unsubscribe anyone else.
 */
export function signUnsubscribe(email: string): string {
  const addr = Buffer.from(email.trim().toLowerCase()).toString("base64url");
  const sig = createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET"))
    .update(`unsub:${addr}`)
    .digest("base64url");
  return `${addr}.${sig}`;
}

/**
 * The headline picture at the top of an email, as a link.
 *
 * A mail client cannot be handed a picture, only a URL to fetch one from, so
 * the words in the banner have to travel in the link. Signing them is what
 * keeps that from being a defacement endpoint: without it, anyone who noticed
 * the URL could render any sentence they liked in the venue's own typeface, on
 * the venue's own domain, and pass it around as ours.
 *
 * Signed rather than encrypted, because the words are about to be shown to the
 * recipient anyway. The only property that matters is that we wrote them.
 */
export function signEmailArt(spec: Record<string, string | null | undefined>): string {
  const payload = Buffer.from(JSON.stringify(spec)).toString("base64url");
  const sig = createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET"))
    .update(`art:${payload}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function readEmailArt(
  token: string | undefined,
): Record<string, string> | null {
  if (!token) return null;
  const idx = token.lastIndexOf(".");
  if (idx < 0) return null;
  const payload = token.slice(0, idx);
  const expected = createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET"))
    .update(`art:${payload}`)
    .digest("base64url");
  if (!safeEqual(token.slice(idx + 1), expected)) return null;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (!parsed || typeof parsed !== "object") return null;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") out[key] = value;
    }
    return out;
  } catch {
    return null;
  }
}

export function readUnsubscribe(token: string | undefined): string | null {
  if (!token) return null;
  const idx = token.lastIndexOf(".");
  if (idx < 0) return null;
  const addr = token.slice(0, idx);
  const expected = createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET"))
    .update(`unsub:${addr}`)
    .digest("base64url");
  if (!safeEqual(token.slice(idx + 1), expected)) return null;
  try {
    return Buffer.from(addr, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

/**
 * The private part of the address Cash App receipts are forwarded to
 * ("cashapp-<this>@…"): derived from a server secret, so it is never stored
 * and can't be guessed. See /api/billing/inbound.
 */
export function inboundToken(): string {
  return createHmac("sha256", requireSecret("VOTER_COOKIE_SECRET")).update("cashapp-inbound").digest("hex").slice(0, 16);
}

/**
 * A secret the site keeps in the database (e.g. a venue's Stripe signing
 * secret), sealed with the site's own key, so reading the row gives nothing.
 * Case is kept, unlike encryptEmail.
 */
export function sealSecret(value: string): string {
  const key = Buffer.from(requireSecret("VOTER_EMAIL_KEY"), "hex");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(value.trim(), "utf8"), cipher.final()]);
  return ["s1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function openSecret(payload: string | null | undefined): string | null {
  try {
    const [v, ivB64, tagB64, dataB64] = (payload ?? "").split(".");
    if (v !== "s1") return null;
    const key = Buffer.from(requireSecret("VOTER_EMAIL_KEY"), "hex");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
