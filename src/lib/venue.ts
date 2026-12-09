import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { cache } from "react";

import { createSupabaseAdminClient } from "./supabase/server";
import { decodeVenueHost, VENUE_HEADER, type VenueHost } from "./venue-host";
import { signVenuePass } from "./venue-pass";

/** A venue, as the site needs it on every request. */
export type Venue = {
  id: string;
  slug: string;
  name: string;
  customDomain: string | null;
  timezone: string;
  template: "neon" | "retro" | "street" | "custom";
  status: "trial" | "active" | "paused" | "cancelled";
  trialEndsAt: string | null;
};

const COLUMNS = "id, slug, name, custom_domain, timezone, template, status, trial_ends_at";

function toVenue(r: Record<string, unknown>): Venue {
  return {
    id: r.id as string,
    slug: r.slug as string,
    name: r.name as string,
    customDomain: (r.custom_domain as string | null) ?? null,
    timezone: r.timezone as string,
    template: r.template as Venue["template"],
    status: r.status as Venue["status"],
    trialEndsAt: (r.trial_ends_at as string | null) ?? null,
  };
}

/** What the proxy decided this request's address means (src/proxy.ts). */
export async function requestVenueHost(): Promise<VenueHost> {
  return decodeVenueHost((await headers()).get(VENUE_HEADER));
}

/**
 * Looking a venue up by its address is a platform job (no venue pass exists
 * yet), so it uses the service role, and reads only the venues table.
 */
export async function findVenue(host: VenueHost): Promise<Venue | null> {
  if (host.kind === "platform") return null;
  const db = createSupabaseAdminClient();
  const q = db.from("venues").select(COLUMNS);
  const { data, error } = await (host.kind === "venue" ? q.eq("slug", host.slug) : q.eq("custom_domain", host.host)).maybeSingle();
  if (error || !data) return null;
  return toVenue(data);
}

/** This request's venue, or null on the sales site or an unknown address. Once per request. */
export const currentVenue = cache(async (): Promise<Venue | null> => findVenue(await requestVenueHost()));

/** This request's venue, or an error: for pages and actions that only make sense inside a venue. */
export async function requireVenue(): Promise<Venue> {
  const v = await currentVenue();
  if (!v) throw new Error("No venue at this address.");
  return v;
}

/**
 * A database client that can only see one venue (role venue_server, migration
 * 0072). Use it in place of createSupabaseAdminClient() for anything a venue's
 * request does: if a query forgets the venue, the database still won't cross it.
 */
export function createVenueClient(venueId: string): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!url || !anon) throw new Error("Supabase isn't configured");
  if (!secret) throw new Error("SUPABASE_JWT_SECRET is not set");
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${signVenuePass(venueId, secret)}` } },
  });
}

/** The venue client for this request's venue. */
export async function venueDb(): Promise<SupabaseClient> {
  return createVenueClient((await requireVenue()).id);
}
