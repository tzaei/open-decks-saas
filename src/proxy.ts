import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { clientIp, isBlockedIp } from "@/lib/blocked";
import { encodeVenueHost, isVenueSlug, SWITCH_COOKIE, VENUE_HEADER, venueFromHost } from "@/lib/venue-host";

/**
 * Session refresh. (Next 16 renamed middleware to Proxy; same mechanism.)
 *
 * Supabase access tokens are short-lived. Without something refreshing them on
 * the way through, a signed-in admin gets bounced to the sign-in page the
 * moment their token ages out — which looks exactly like a broken login.
 * Calling getUser() here rotates the token and writes the refreshed cookies
 * onto the outgoing response.
 *
 * This is not the authorization check. Every admin page and server action
 * re-checks `is_admin` itself; this keeps the session alive, and sends a
 * venue admin locked for an unpaid bill to Membership & billing.
 */
export async function proxy(request: NextRequest) {
  // Known attacker addresses get nothing, on any page or API.
  if (isBlockedIp(clientIp(request.headers))) {
    return new NextResponse("Forbidden", { status: 403, headers: { "cache-control": "no-store" } });
  }
  // Which venue this request is for, from the address (docs/saas-architecture.md).
  // Whatever a browser sent under the same header name is replaced, so code
  // further in can trust it.
  // Testing only, before the platform domain exists: /switch-venue?to=<slug>
  // picks which venue this browser sees on a preview or localhost address.
  // Once PLATFORM_DOMAIN is set, each venue has its own address and this is off.
  if (!process.env.PLATFORM_DOMAIN && request.nextUrl.pathname === "/switch-venue") {
    const to = request.nextUrl.searchParams.get("to") ?? "";
    const nextPath = request.nextUrl.searchParams.get("next") ?? "/";
    const dest = new URL(nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/", request.url);
    const res = NextResponse.redirect(dest);
    if (isVenueSlug(to)) res.cookies.set(SWITCH_COOKIE, to, { path: "/", sameSite: "lax", httpOnly: true, secure: request.nextUrl.protocol === "https:" });
    else res.cookies.delete(SWITCH_COOKIE);
    res.headers.set("cache-control", "no-store");
    return res;
  }

  const venue = encodeVenueHost(
    venueFromHost(request.headers.get("host"), {
      platformDomain: process.env.PLATFORM_DOMAIN,
      devVenue: process.env.DEV_VENUE,
      switchedVenue: process.env.PLATFORM_DOMAIN ? null : request.cookies.get(SWITCH_COOKIE)?.value,
    }),
  );
  const next = () => {
    const headers = new Headers(request.headers);
    headers.set(VENUE_HEADER, venue);
    return NextResponse.next({ request: { headers } });
  };

  // Below here only the admin needs a session refreshed.
  const path = request.nextUrl.pathname;
  if (!path.startsWith("/admin") && !path.startsWith("/auth")) return next();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Before the database exists there is no session to refresh.
  if (!url || !key) return next();

  let response = next();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = next();
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The payment lock. A venue admin whose bill is overdue gets Membership &
  // billing (to see the bill and pay) and sign-in, and nothing else: every
  // other admin page sends them to the Pay page before it loads, so no page data
  // reaches their browser, and anything else they send (a button, a form)
  // is refused. The pages, actions and database check the lock again
  // themselves (getAdminUser, is_admin). Never the Open Decks team.
  const meta = (user?.app_metadata ?? {}) as { role?: string; platform?: string };
  const staffRole = meta.role === "admin" || meta.role === "superadmin";
  const open = path.startsWith("/admin/billing") || path.startsWith("/admin/sign-in") || path.startsWith("/auth");
  if (user && staffRole && meta.platform !== "owner" && path.startsWith("/admin") && !open) {
    const { data: locked, error } = await supabase.rpc("billing_locked");
    if (!error && locked === true) {
      const blocked =
        request.method === "GET" || request.method === "HEAD"
          ? NextResponse.redirect(new URL("/admin/billing/pay", request.url))
          : NextResponse.json({ ok: false, message: "Payment needed: the admin is locked until it's paid." }, { status: 403 });
      // Keep the refreshed session cookies.
      for (const c of response.cookies.getAll()) blocked.cookies.set(c);
      blocked.headers.set("cache-control", "no-store");
      return blocked;
    }
  }

  return response;
}

export const config = {
  // Every page and API, for the address block. Static build files and images
  // are skipped. The Supabase round trip only happens on /admin and /auth.
  matcher: ["/((?!_next/static|_next/image|favicon|icon-|apple-touch-icon).*)"],
};
