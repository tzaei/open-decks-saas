import { isVenueSlug, slugify } from "./venue-host.ts";

/**
 * The rules for a new venue signing up, apart from the database, so they're
 * tested on their own (the action in src/app/start/actions.ts uses them).
 */

export type SignupInput = { venueName: string; email: string; password: string };

export type SignupCheck = { ok: true; venueName: string; email: string } | { ok: false; message: string };

export const MIN_PASSWORD = 10;

export function checkSignup(input: SignupInput): SignupCheck {
  const venueName = input.venueName.trim().replace(/\s+/g, " ");
  const email = input.email.trim().toLowerCase();
  if (venueName.length < 2) return { ok: false, message: "Give your venue's name." };
  if (venueName.length > 80) return { ok: false, message: "That name is too long; 80 characters at most." };
  if (!slugify(venueName)) return { ok: false, message: "Your venue's name needs at least one letter or number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "That doesn't look like an email address." };
  if (input.password.length < MIN_PASSWORD) return { ok: false, message: `Choose a password of at least ${MIN_PASSWORD} characters.` };
  if (input.password.length > 200) return { ok: false, message: "That password is too long." };
  return { ok: true, venueName, email };
}

/**
 * The venue's address on the platform: its name as a slug, with a number
 * added if that's taken ("the-warehouse", "the-warehouse-2", …). Short names
 * are padded so they're a valid slug ("XO" → "xo-bar").
 */
export function pickSlug(venueName: string, taken: Set<string>): string {
  let base = slugify(venueName);
  if (base.length < 3 || !isVenueSlug(base)) base = `${base || "venue"}-bar`.slice(0, 36).replace(/-+$/, "");
  if (!isVenueSlug(base)) base = "venue";
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base.slice(0, 36).replace(/-+$/, "")}-${n}`;
    if (!taken.has(candidate) && isVenueSlug(candidate)) return candidate;
  }
  throw new Error("Couldn't find a free address for this venue.");
}

/** "Free until Thursday, December 17": when a week-long trial ends. */
export function trialEndsText(trialEndsAt: string | null): string | null {
  if (!trialEndsAt) return null;
  const d = new Date(trialEndsAt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "long", month: "long", day: "numeric" });
}
