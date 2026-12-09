"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { isBlockedIp } from "@/lib/blocked";
import { requestNow } from "@/lib/request-now";
import { canonicalSocial, type SocialPlatform } from "@/lib/socials";
import { TERMS_TEXT, TERMS_VERSION, termsHash } from "@/lib/signup-terms";
import { uploadDjPhoto } from "@/lib/storage";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { findProfileInvite } from "@/lib/walk-in-profile";

import type { SignupResult } from "../../signup/actions";

const PLATFORMS = ["website", "instagram", "soundcloud", "youtube", "twitch", "tiktok", "spotify"] as const;

const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/**
 * A walk-in DJ's whole profile, from their own phone.
 *
 * The same fields and the same signed agreement as the sign-up form, saved
 * straight onto the DJ record the manager made for them on the night, plus a
 * sign-up entry (marked drawn) holding the signature, as for every other
 * competitor. Not gated on sign-ups being open: they're already competing.
 * The link is used up once this saves.
 */
export async function submitWalkInProfile(token: string, form: FormData): Promise<SignupResult> {
  const result = await inner(token, form);
  console.log(`[walk-in profile] ${result.ok ? "ok" : `rejected: ${result.message}`}`);
  return result;
}

async function inner(token: string, form: FormData): Promise<SignupResult> {
  const now = await requestNow();
  const invite = await findProfileInvite(token, now);
  if (!invite) {
    return { ok: false, message: "This link has already been used or has run out. Ask the manager for a new one." };
  }

  const text = (k: string) => String(form.get(k) ?? "").trim();
  const stageName = text("stage_name").replace(/\s+/g, " ").slice(0, 80);
  const realName = text("real_name").slice(0, 120);
  const email = text("email").toLowerCase();
  const signature = text("signature_name");

  if (!stageName) return { ok: false, message: "Your DJ name is needed." };
  if (!realName) return { ok: false, message: "Your legal name is needed." };
  if (!looksLikeEmail(email)) return { ok: false, message: "That email doesn't look right." };
  if (form.get("agree") !== "on") return { ok: false, message: "You have to accept the agreement to compete." };
  if (signature.length < 2) return { ok: false, message: "Type your full name to sign." };

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
  const agent = h.get("user-agent")?.slice(0, 500) ?? null;
  if (isBlockedIp(ip)) return { ok: false, message: "Something went wrong. Please try again from your phone's browser." };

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
    const url = canonicalSocial(key as SocialPlatform, text(key));
    if (url) links[key] = url;
  }

  const supabase = createSupabaseAdminClient();

  // Their name can't clash with another DJ this season (the board and the
  // door list go by name).
  if (stageName.toLowerCase() !== invite.stageName.toLowerCase()) {
    const { data: clash } = await supabase
      .from("djs")
      .select("id")
      .eq("season", invite.season)
      .eq("status", "active")
      .ilike("stage_name", stageName.replace(/[%_\\]/g, "\\$&"))
      .neq("id", invite.id)
      .limit(1);
    if (clash?.length) return { ok: false, message: `There's already a DJ called "${stageName}". Use a different DJ name.` };
  }

  // One entry per email per season. Someone who signed up earlier and wasn't
  // drawn has that entry taken over; one already tied to another DJ is refused.
  const { data: existing } = await supabase
    .from("signups")
    .select("id, dj_id")
    .eq("season", invite.season)
    .eq("email", email)
    .maybeSingle();
  if (existing?.dj_id && existing.dj_id !== invite.id) {
    return { ok: false, message: "That email is already on another DJ's entry. Use a different email, or ask the manager." };
  }

  // The photo never costs them the profile; it can be added later.
  let photoUrl: string | null = null;
  let photoProblem: string | null = null;
  const photo = form.get("photo");
  if (photo instanceof File && photo.size > 0) {
    try {
      photoUrl = await uploadDjPhoto(photo, invite.slug);
    } catch (e) {
      photoProblem = e instanceof Error ? e.message : "it couldn't be read";
    }
  }

  const { data: battle } = await supabase
    .from("challenger_battles")
    .select("event_id")
    .eq("season", invite.season)
    .or(`dj_a.eq.${invite.id},dj_b.eq.${invite.id},dj_c.eq.${invite.id}`)
    .maybeSingle();

  const signedAt = new Date(now).toISOString();
  const entry = {
    stage_name: stageName,
    real_name: realName,
    email,
    season: invite.season,
    phone: text("phone").slice(0, 40) || null,
    city: text("city") || "Denver",
    marketing_opt_in: true,
    genres,
    bio_short: text("bio_short").slice(0, 280) || null,
    links,
    ...(photoUrl ? { photo_url: photoUrl } : {}),
    signature_name: signature,
    terms_text: TERMS_TEXT,
    terms_hash: termsHash(),
    terms_version: TERMS_VERSION,
    signed_at: signedAt,
    signed_ip: ip,
    signed_agent: agent,
    status: "drawn",
    dj_id: invite.id,
    drawn_event_id: (battle?.event_id as string | null | undefined) ?? null,
    drawn_at: signedAt,
    notes: "Walk-in on a Knockout night: filled in from their profile link.",
  };
  const { error: entryError } = existing
    ? await supabase.from("signups").update(entry).eq("id", existing.id)
    : await supabase.from("signups").insert(entry);
  if (entryError) {
    console.error("walk-in profile: entry not saved:", entryError.message);
    return { ok: false, message: "Something went wrong saving that. Please try again." };
  }

  // Used up in the same write, so a second tap (or a shared screenshot of the
  // link) can't overwrite it.
  const { data: saved, error: djError } = await supabase
    .from("djs")
    .update({
      stage_name: stageName,
      real_name: realName,
      booking_email: email,
      city: text("city") || "Denver",
      genres,
      bio_short: text("bio_short").slice(0, 280) || null,
      socials: links,
      ...(photoUrl ? { photo_url: photoUrl } : {}),
      signed_agreement: true,
      profile_token: null,
      profile_token_expires_at: null,
    })
    .eq("id", invite.id)
    .eq("profile_token", token)
    .select("id")
    .maybeSingle();
  if (djError || !saved) {
    console.error("walk-in profile: DJ not saved:", djError?.message ?? "link already used");
    return { ok: false, message: "This link has already been used. Ask the manager if something needs changing." };
  }

  await recordAudit("dj.update", { dj_id: invite.id, stage_name: stageName, via: "walk-in profile link" }, {
    email: `${stageName} (walk-in, own phone)`,
  });
  revalidatePath("/admin/djs");
  revalidatePath(`/djs/${invite.slug}`);
  revalidatePath("/djs");
  revalidatePath("/knockouts");

  return {
    ok: true,
    message: "You're all set. Your profile is saved and your agreement is signed.",
    ...(photoProblem ? { photoProblem } : {}),
  };
}
