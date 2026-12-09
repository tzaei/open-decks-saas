"use server";

import { headers } from "next/headers";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { uploadDjPhoto } from "@/lib/storage";
import { TERMS_TEXT, TERMS_VERSION, termsHash } from "@/lib/signup-terms";
import { sendSignupConfirmation } from "@/lib/email";
import { closedWords, signupsStatus } from "@/lib/signups-state";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { canonicalSocial, type SocialPlatform } from "@/lib/socials";

/**
 * Taking an entry.
 *
 * Runs through the service role rather than the anon key. The table's insert
 * policy still exists as a backstop, but doing the write here means the photo
 * upload, the signature capture and the row all succeed or fail together, and
 * the browser never holds a key that can write to this table at all.
 */

export type SignupResult = {
  ok: boolean;
  message: string;
  /** The entry went in but their photo didn't save: why, to tell them on the "You're in" screen. */
  photoProblem?: string;
};

const PLATFORMS = [
  "website",
  "instagram",
  "soundcloud",
  "youtube",
  "twitch",
  "tiktok",
  "spotify",
] as const;

/**
 * A handle (or a pasted URL) turned into a link that resolves.
 *
 * Was: prepend `https://` and accept anything `new URL()` could parse. That
 * accepted `instagram.comevasive303` without complaint, because it is a valid
 * hostname — it simply isn't a real one. The check is now whether the host is
 * one the platform actually serves from.
 */
function normaliseUrl(raw: string, platform: string): string | null {
  const known = ["instagram", "soundcloud", "youtube", "twitch", "tiktok", "spotify"];
  const key = platform.toLowerCase();
  return canonicalSocial(
    (known.includes(key) ? key : "website") as SocialPlatform,
    raw,
  );
}

/** Loose on purpose — the real check is that a code arrives, later. */
function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

/** Compares a typed signature to the legal name, ignoring case and spacing. */
function sameName(a: string, b: string): boolean {
  const tidy = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return tidy(a) === tidy(b);
}

export async function submitSignup(
  prev: SignupResult | null,
  form: FormData,
): Promise<SignupResult> {
  // Every outcome is logged (reason only, no personal details) so a failing
  // sign-up on a phone shows up in the Vercel logs instead of nowhere.
  const result = await submitSignupInner(prev, form);
  console.log(`[signup] ${result.ok ? "ok" : `rejected: ${result.message}`}`);
  return result;
}

async function submitSignupInner(
  _prev: SignupResult | null,
  form: FormData,
): Promise<SignupResult> {
  // Set when the photo didn't save, so the success screen can say so.
  let photoProblem: string | null = null;
  const text = (k: string) => String(form.get(k) ?? "").trim();

  const stageName = text("stage_name");
  const realName = text("real_name");
  const email = text("email").toLowerCase();
  const signature = text("signature_name");

  /*
   * The real gate.
   *
   * Hiding the form is a courtesy; this is the check that matters. A page held
   * open in a tab since Wednesday still has a live form in it, and the whole
   * point of closing entries is that no agreement gets signed for a draw that
   * has already happened.
   */
  const entries = await signupsStatus();
  if (!entries.open) {
    return {
      ok: false,
      message: entries.seasonOver
        ? closedWords(entries).body
        : "Entries are closed right now. Keep an eye on the site for when they open again.",
    };
  }

  if (!stageName) return { ok: false, message: "Your DJ name is needed." };
  if (!realName) return { ok: false, message: "Your legal name is needed." };
  if (!looksLikeEmail(email)) return { ok: false, message: "That email doesn't look right." };
  if (form.get("agree") !== "on") {
    return { ok: false, message: "You have to accept the agreement to enter." };
  }
  // Signing is typing your name; it is recorded exactly as typed next to the
  // legal name. It used to have to match the legal name character for
  // character, which turned "J. Smith" into a rejected entry on a phone.
  if (signature.length < 2) return { ok: false, message: "Type your full name to sign." };

  // Three keywords, no more. Deduplicated so "house, House, house" isn't three.
  const genres = [
    ...new Set(
      text("genres")
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean)
        .map((g) => g.slice(0, 32)),
    ),
  ].slice(0, 3);

  const links: Record<string, string> = {};
  for (const key of PLATFORMS) {
    const url = normaliseUrl(text(key), key);
    if (url) links[key] = url;
  }

  const h = await headers();
  // The first hop is the client; the rest are proxies we control.
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
  const agent = h.get("user-agent")?.slice(0, 500) ?? null;

  // Scripts and floods are turned away before anything is uploaded or saved.
  {
    const { signupBlocked } = await import("@/lib/signup-guard");
    const db = createSupabaseAdminClient();
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const lastHour = await db.from("signups").select("id", { count: "exact", head: true }).gte("created_at", hourAgo);
    const { isBlockedIp } = await import("@/lib/blocked");
    if (isBlockedIp(ip)) return { ok: false, message: "Something went wrong sending your entry. Please try again from your phone's browser." };
    const blocked = signupBlocked({ email, agent, names: [stageName, realName, signature] }, { lastHour: lastHour.count ?? 0 });
    if (blocked) return { ok: false, message: blocked };
  }

  try {
    // The photo never costs anyone their entry. An iPhone HEIC the browser
    // couldn't convert, a file that's too big, a storage hiccup: the entry is
    // saved without it, and staff can add a photo later.
    const photo = form.get("photo");
    let photoUrl: string | null = null;
    if (photo instanceof File && photo.size > 0) {
      try {
        photoUrl = await uploadDjPhoto(photo, `signup-${crypto.randomUUID()}`);
      } catch (e) {
        // The entry still goes in, but they're told, so they can send another.
        photoProblem = e instanceof Error ? e.message : "it couldn't be read";
        console.error(
          `signup photo not saved for ${email} (${photo.type || "unknown type"}, ${photo.size} bytes): ${
            e instanceof Error ? e.message : String(e)
          }`,
        );
      }
    }

    const supabase = createSupabaseAdminClient();

    // Marketing consent is optional metadata; the entry is not. If the column
    // hasn't been added yet the row still has to go in, because losing a
    // competitor's application over a field nobody needs is indefensible.
    const submit = (row: Record<string, unknown>) =>
      supabase.from("signups").upsert(row, { onConflict: "venue_id,season,email" });

    const row: Record<string, unknown> = {
        stage_name: stageName,
        real_name: realName,
        email,
        // One entry per person per season: a Season 1 DJ entering Season 2
        // gets a new entry, never an overwrite of the old one.
        season: CURRENT_SEASON,
        phone: text("phone") || null,
        city: text("city") || "Denver",
        // True because they were told, plainly, at the point of entry — which
        // is what an opt-out regime asks for. The column stays so an
        // unsubscribe has something to flip back to false.
        marketing_opt_in: true,
        genres,
        bio_short: text("bio_short").slice(0, 280) || null,
        links,
        ...(photoUrl ? { photo_url: photoUrl } : {}),
        signature_name: signature,
        // The words themselves, not a pointer to them. See `signup-terms`.
        terms_text: TERMS_TEXT,
        terms_hash: termsHash(),
        terms_version: TERMS_VERSION,
        signed_at: new Date().toISOString(),
        signed_ip: ip,
        signed_agent: agent,
      };

    let { error } = await submit(row);
    if (error && /marketing_opt_in/.test(error.message)) {
      console.warn("signups.marketing_opt_in missing, entry saved without it");
      delete row.marketing_opt_in;
      ({ error } = await submit(row));
    }

    if (error) {
      // A missing table is the one failure with an obvious fix, so it says so
      // rather than showing an entrant a Postgres error.
      if (/relation .*signups.* does not exist/i.test(error.message)) {
        return {
          ok: false,
          message: "Sign-ups aren't switched on yet, migration 0006 hasn't run.",
        };
      }
      return { ok: false, message: error.message };
    }

    // The receipt, after the row is safely in. Awaited so a Resend outage is
    // visible in the logs, but never allowed to fail the entry — the signed
    // agreement is the thing that matters and it is already stored. Somebody
    // who gets no email is in the hat regardless.
    const receipt = await sendSignupConfirmation(email, stageName, TERMS_VERSION);
    if (!receipt.sent) {
      console.error(
        `signup confirmation not sent to ${email}: ${receipt.error ?? "unknown"}`,
      );
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Something went wrong." };
  }

  return {
    ok: true,
    message:
      "You're in the draw. Check your email, we've sent a confirmation, and we'll be in touch if you're drawn.",
    ...(photoProblem ? { photoProblem } : {}),
  };
}
