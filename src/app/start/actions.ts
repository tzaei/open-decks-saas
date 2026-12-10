"use server";

import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";

import { clientIp } from "@/lib/blocked";
import { createPlatformClient } from "@/lib/supabase/server";
import { verifyTurnstile } from "@/lib/turnstile";
import { checkSignup, pickSlug, trialEndsText } from "@/lib/venue-signup";

export type StartResult =
  | { ok: true; venueName: string; slug: string; signInUrl: string; trialEnds: string | null; existingAccount: boolean }
  | { ok: false; message: string };

/**
 * A new venue signs up: makes the venue, makes the person its owner
 * (superadmin in venue_members), and starts the week-long free trial
 * (venues.trial_ends_at). A platform job, so the service key: there's no
 * venue yet for the venue connection to act as.
 *
 * Someone who already has an Open Decks account (they run another venue)
 * gives their own password, which is checked, and gets the new venue added.
 */
export async function startVenue(_prev: StartResult | null, form: FormData): Promise<StartResult> {
  const text = (k: string) => String(form.get(k) ?? "");

  // Honeypot: people never see this field.
  if (text("website")) return { ok: false, message: "Something went wrong. Try again." };

  const h = await headers();
  const human = await verifyTurnstile(text("cf-turnstile-response") || undefined, clientIp(h));
  if (!human.ok) return { ok: false, message: "We couldn't check you're a person. Reload the page and try again." };

  const checked = checkSignup({ venueName: text("venue_name"), email: text("email"), password: text("password") });
  if (!checked.ok) return checked;
  const { venueName, email } = checked;
  const password = text("password");

  const db = createPlatformClient();

  // The account: new, or theirs already (password checked).
  let userId: string;
  let existingAccount = false;
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.data.user) {
    userId = created.data.user.id;
  } else {
    const already = created.error?.code === "email_exists" || /already/i.test(created.error?.message ?? "");
    if (!already) return { ok: false, message: "Couldn't make your account. Try again in a minute." };
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await anon.auth.signInWithPassword({ email, password });
    if (!signedIn.data.user) {
      return { ok: false, message: "There's already an Open Decks account with that email. Use its password to add this venue to it." };
    }
    userId = signedIn.data.user.id;
    existingAccount = true;
  }

  // The venue, at a free address.
  const base = pickSlug(venueName, new Set());
  const { data: taken } = await db.from("venues").select("slug").like("slug", `${base}%`);
  const slug = pickSlug(venueName, new Set((taken ?? []).map((r) => r.slug as string)));
  const { data: venueId, error: venueError } = await db.rpc("create_venue", { p_slug: slug, p_name: venueName });
  if (venueError || !venueId) {
    if (!existingAccount) await db.auth.admin.deleteUser(userId).catch(() => undefined);
    return { ok: false, message: "Couldn't set up your venue. Try again in a minute." };
  }

  // Its owner.
  const { error: memberError } = await db.from("venue_members").insert({ venue_id: venueId, user_id: userId, role: "superadmin" });
  if (memberError) {
    await db.from("venues").delete().eq("id", venueId);
    if (!existingAccount) await db.auth.admin.deleteUser(userId).catch(() => undefined);
    return { ok: false, message: "Couldn't set up your venue. Try again in a minute." };
  }

  const { data: venueRow } = await db.from("venues").select("trial_ends_at").eq("id", venueId).maybeSingle();
  const platform = process.env.PLATFORM_DOMAIN?.trim();
  // With the platform domain, the venue's own address; before it, the test
  // switch on this same site.
  const signInUrl = platform
    ? `https://${slug}.${platform}/admin/sign-in`
    : `/switch-venue?to=${encodeURIComponent(slug)}&next=${encodeURIComponent("/admin/sign-in")}`;

  return {
    ok: true,
    venueName,
    slug,
    signInUrl,
    trialEnds: trialEndsText((venueRow?.trial_ends_at as string | null) ?? null),
    existingAccount,
  };
}
