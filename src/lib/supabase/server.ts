import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

import { requestVenue, scopedVenueId } from "../venue-lookup";
import { signVenuePass } from "../venue-pass";

/**
 * Anon-key client for server rendering. Every read through this client is
 * subject to RLS, which is the point: if a policy is wrong, the page breaks
 * rather than leaking.
 */
export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Called from a Server Component render; middleware refreshes the
            // session instead. Safe to ignore.
          }
        },
      },
    },
  );
}

/**
 * The site's database client for one venue: role venue_server (migration
 * 0072), so the database itself shows only that venue's rows, whatever a
 * query forgets. Every request that belongs to a venue uses this.
 *
 * It finds the venue itself, from the request's address, the moment it
 * talks to the database: it reads the request headers inside its own fetch,
 * so the ~280 places that call it didn't have to change. Pass `venueId` for
 * work outside a request (a platform job going through venues one by one).
 *
 * Two kinds of call need the service key and get it, never row data:
 *   - /auth/v1 (staff accounts, two-step codes), and
 *   - /storage/v1 (photos).
 * Both are platform-wide; see docs/saas-architecture.md for what's still to
 * be scoped per venue there.
 */
export function createSupabaseAdminClient(opts: { venueId?: string } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!url || !anon || !service) throw new Error("Supabase isn't configured");
  if (!secret) throw new Error("SUPABASE_JWT_SECRET is not set");

  const venueFetch: typeof fetch = async (input, init) => {
    const target = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const h = new Headers(init?.headers);
    if (target.pathname.startsWith("/auth/v1/") || target.pathname.startsWith("/storage/v1/")) {
      h.set("apikey", service);
      h.set("Authorization", `Bearer ${service}`);
    } else {
      const venueId = opts.venueId ?? scopedVenueId() ?? (await requestVenue())?.id;
      if (!venueId) throw new Error("No venue for this request");
      h.set("apikey", anon);
      h.set("Authorization", `Bearer ${signVenuePass(venueId, secret)}`);
    }
    return fetch(input, { ...init, headers: h });
  };

  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: venueFetch },
  });
}

/**
 * The service-role client: skips row-level security and sees every venue.
 * Only for platform work that spans venues (finding a venue, routing a Stripe
 * event, signing up a new venue), and each use names the venue it acts on.
 * Never for a venue's own pages or actions.
 */
export function createPlatformClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
