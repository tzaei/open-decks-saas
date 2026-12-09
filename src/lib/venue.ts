import "server-only";

import { cache } from "react";

import { createSupabaseAdminClient } from "./supabase/server";
import { requestVenue, type Venue } from "./venue-lookup";

export type { Venue } from "./venue-lookup";
export { asVenue, findVenue, requestVenueHost } from "./venue-lookup";

/** This request's venue, or null on the sales site or an unknown address. Once per render. */
export const currentVenue = cache(async (): Promise<Venue | null> => requestVenue());

/** This request's venue, or an error: for pages and actions that only make sense inside a venue. */
export async function requireVenue(): Promise<Venue> {
  const v = await currentVenue();
  if (!v) throw new Error("No venue at this address.");
  return v;
}

/**
 * A database client for one named venue. For platform jobs that work through
 * venues one at a time (the hourly outbox); a request uses
 * createSupabaseAdminClient(), which finds its own venue.
 */
export function createVenueClient(venueId: string) {
  return createSupabaseAdminClient({ venueId });
}
