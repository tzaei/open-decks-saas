import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Staff accounts belong to the whole platform (Supabase auth), but who runs a
 * venue, and as what, is the venue's own list: venue_members (migration
 * 0072). An admin at one venue is nobody at another.
 */
export type VenueRole = "superadmin" | "admin" | "door";

/** This venue's members, by user id. `supabase` must be a venue client. */
export async function venueRoles(supabase: SupabaseClient): Promise<Map<string, VenueRole>> {
  const { data, error } = await supabase.from("venue_members").select("user_id, role");
  if (error) throw new Error(`venue members: ${error.message}`);
  return new Map((data ?? []).map((r) => [r.user_id as string, r.role as VenueRole]));
}

/** One person's role at this venue, or null. */
export async function venueRoleOf(supabase: SupabaseClient, userId: string): Promise<VenueRole | null> {
  const { data } = await supabase.from("venue_members").select("role").eq("user_id", userId).maybeSingle();
  return (data?.role as VenueRole | undefined) ?? null;
}

/**
 * Of a platform-wide list of accounts, only this venue's members, each with
 * its role here in app_metadata.role (where the single-venue code reads it).
 * Everyone else is left out, so one venue never sees another's staff.
 */
export async function withVenueRoles(supabase: SupabaseClient, users: User[]): Promise<User[]> {
  const roles = await venueRoles(supabase);
  return users
    .filter((u) => roles.has(u.id))
    .map((u) => ({ ...u, app_metadata: { ...(u.app_metadata ?? {}), role: roles.get(u.id) } }));
}
