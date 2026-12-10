import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";

import { decodeVenueHost, VENUE_HEADER, type VenueHost } from "./venue-host";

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
  addressLine: string;
  city: string;
};

const COLUMNS = "id, slug, name, custom_domain, timezone, template, status, trial_ends_at, address_line, city";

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
    addressLine: (r.address_line as string | null) ?? "",
    city: (r.city as string | null) ?? "",
  };
}

/**
 * Venues by address, remembered for a minute: every database call looks up
 * its venue, and a venue's slug, domain and time zone rarely change. A
 * missing venue is remembered too, so a bad address can't hammer the database.
 */
const TTL_MS = 60_000;
const remembered = new Map<string, { venue: Venue | null; at: number }>();

/** Reads only the venues table, with the service key: no venue pass exists yet. */
export async function findVenue(host: VenueHost): Promise<Venue | null> {
  if (host.kind === "platform") return null;
  const key = host.kind === "venue" ? `s:${host.slug}` : `d:${host.host}`;
  const hit = remembered.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.venue;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) throw new Error("Supabase isn't configured");
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const q = db.from("venues").select(COLUMNS);
  const { data, error } = await (host.kind === "venue" ? q.eq("slug", host.slug) : q.eq("custom_domain", host.host)).maybeSingle();
  if (error) throw new Error(`venue lookup failed: ${error.message}`);
  const venue = data ? toVenue(data) : null;
  remembered.set(key, { venue, at: Date.now() });
  return venue;
}

/** A venue by its id, for platform jobs working as one venue (asVenue). */
export async function findVenueById(id: string): Promise<Venue | null> {
  const key = `i:${id}`;
  const hit = remembered.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.venue;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) throw new Error("Supabase isn't configured");
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.from("venues").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`venue lookup failed: ${error.message}`);
  const venue = data ? toVenue(data) : null;
  remembered.set(key, { venue, at: Date.now() });
  return venue;
}

/** What the proxy decided this request's address means (src/proxy.ts). */
export async function requestVenueHost(): Promise<VenueHost> {
  return decodeVenueHost((await headers()).get(VENUE_HEADER));
}

/** This request's venue, or null on the sales site or an unknown address. */
export async function requestVenue(): Promise<Venue | null> {
  return findVenue(await requestVenueHost());
}

/**
 * Work done for one venue outside that venue's own web address: a platform
 * job going through venues one at a time (the hourly outbox). Every
 * createSupabaseAdminClient() inside `fn` acts as this venue.
 */
const venueScope = new AsyncLocalStorage<string>();

export function asVenue<T>(venueId: string, fn: () => Promise<T>): Promise<T> {
  return venueScope.run(venueId, fn);
}

/** The venue a platform job has set with asVenue(), if any. */
export function scopedVenueId(): string | undefined {
  return venueScope.getStore();
}
