import "server-only";
import { cache } from "react";

import { createSupabaseAdminClient, createSupabaseServerClient } from "./supabase/server";
import { venueRoleOf } from "./venue-staff";

/**
 * Whether the venue's admin is locked for an unpaid bill, asked of the
 * database (public.billing_locked(), migration 0059) so the app and the
 * database use one rule. Once per request. A lock that can't be read counts
 * as open: a venue is never locked out by accident.
 */
export const billingLockedNow = cache(async (): Promise<boolean> => {
  try {
    const { data, error } = await createSupabaseAdminClient().rpc("billing_locked");
    return !error && data === true;
  } catch {
    return false;
  }
});

/** The Open Decks team's own accounts: never locked, see everything. */
const isOwnerAccount = (user: { app_metadata?: unknown }) =>
  (user.app_metadata as { platform?: string } | null)?.platform === "owner";

type AdminOptions = {
  /**
   * Still return a locked venue admin. Only for what a locked admin may use:
   * the lock screen itself, Membership & billing (to see the bill and pay),
   * and the sign-in and page-visit logs. Everything else leaves it unset, so
   * a locked account gets nothing: no page data and no actions.
   */
  evenIfLocked?: boolean;
};

/**
 * Admin gate.
 *
 * Being signed in is not enough: the account must be an admin of the venue at
 * this address (venue_members), and have passed the two-step code.
 */
export async function getAdminUser(options: AdminOptions = {}) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;
  // An admin of this venue, by this venue's own member list: an admin at one
  // venue is nobody at another. The Open Decks team is a superadmin
  // everywhere. Superadmin is admin plus the activity log.
  let role: string | null;
  try {
    role = isOwnerAccount(user) ? "superadmin" : await venueRoleOf(createSupabaseAdminClient(), user.id);
  } catch {
    // No venue at this address, or the list can't be read: not an admin here.
    return null;
  }
  if (role !== "admin" && role !== "superadmin") return null;
  // The rest of the admin reads the role from app_metadata, as it did when
  // there was one venue; put this venue's role there for this request.
  user.app_metadata = { ...(user.app_metadata ?? {}), role };

  // Two-step sign-in: a password alone is not enough. The session must have
  // passed the authenticator-app code (aal2), the same rule the database's
  // is_admin() applies. getClaims verifies the token's signature.
  const { data: claims } = await supabase.auth.getClaims();
  if (!passedSecondStep(claims?.claims)) return null;

  // An unpaid bill locks the venue's admins out of everything but billing.
  if (!options.evenIfLocked && !isOwnerAccount(user) && (await billingLockedNow())) return null;
  return user;
}

/** True when a session's token shows the authenticator-app code was entered. */
export function passedSecondStep(claims: { aal?: unknown } | null | undefined): boolean {
  return claims?.aal === "aal2";
}

/** The tier that can see who did what. */
export async function getSuperadminUser(options: AdminOptions = {}) {
  const user = await getAdminUser(options);
  if (!user) return null;
  const role = (user.app_metadata as { role?: string } | null)?.role;
  return role === "superadmin" ? user : null;
}

export function roleOf(user: { app_metadata?: unknown } | null): string {
  return (user?.app_metadata as { role?: string } | undefined)?.role ?? "none";
}

/** Resolves a pasted URL into the media kind and provider id the schema wants. */
export function resolveMediaUrl(raw: string): {
  kind:
    | "youtube"
    | "twitch_vod"
    | "soundcloud"
    | "spotify"
    | "mix"
    | "external_link";
  providerId: string | null;
} {
  const url = raw.trim();

  const youtube =
    url.match(/[?&]v=([\w-]{11})/)?.[1] ??
    url.match(/youtu\.be\/([\w-]{11})/)?.[1] ??
    url.match(/youtube\.com\/embed\/([\w-]{11})/)?.[1];
  if (youtube) return { kind: "youtube", providerId: youtube };

  const twitch = url.match(/twitch\.tv\/videos\/(\d+)/)?.[1];
  if (twitch) return { kind: "twitch_vod", providerId: twitch };

  if (/soundcloud\.com/.test(url)) return { kind: "soundcloud", providerId: null };

  const spotify = url.match(/spotify\.com\/((?:track|album|playlist|episode)\/[\w]+)/)?.[1];
  if (spotify) return { kind: "spotify", providerId: spotify };

  if (/mixcloud\.com/.test(url)) return { kind: "mix", providerId: null };

  return { kind: "external_link", providerId: null };
}
