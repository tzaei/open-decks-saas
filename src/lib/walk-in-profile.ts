import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * A walk-in DJ's one-time profile link (`/profile/<token>`).
 *
 * Made when the manager puts a walk-in into a no-show's spot (or again from
 * DJs). The DJ opens it on their own phone and fills in what everyone else
 * gave at sign-up. It works once and runs out after 14 days.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ProfileInvite = {
  id: string;
  slug: string;
  stageName: string;
  season: number;
};

export function profileUrl(host: string, token: string): string {
  return `https://${host}/profile/${token}`;
}

/** The DJ a live link belongs to, or null (bad, used or run out). */
export async function findProfileInvite(token: string, nowMs: number): Promise<ProfileInvite | null> {
  if (!UUID.test(token)) return null;
  const { data } = await createSupabaseAdminClient()
    .from("djs")
    .select("id, slug, stage_name, season, profile_token_expires_at")
    .eq("profile_token", token)
    .maybeSingle();
  if (!data) return null;
  const expires = data.profile_token_expires_at as string | null;
  if (!expires || Date.parse(expires) <= nowMs) return null;
  return {
    id: data.id as string,
    slug: data.slug as string,
    stageName: data.stage_name as string,
    season: data.season as number,
  };
}
