import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin";
import { PAGE_VIEW, recordAudit } from "@/lib/audit";
import { isSupabaseConfigured } from "@/lib/data";
import { isPlatformOwner } from "@/lib/membership";
import { cleanViewPath } from "@/lib/staff-activity";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The same page opened again within this long is one visit. */
const DEDUPE_MS = 10_000;

/**
 * Last logged view per person and path, on this server instance. A cheap
 * first check; the database check below covers other instances.
 */
const recent = new Map<string, number>();

function seenRecently(key: string, now: number): boolean {
  const at = recent.get(key);
  if (at !== undefined && now - at < DEDUPE_MS) return true;
  recent.set(key, now);
  // Keep the map small: drop anything older than the window.
  if (recent.size > 500) {
    for (const [k, t] of recent) if (now - t >= DEDUPE_MS) recent.delete(k);
  }
  return false;
}

/**
 * Records an admin page a staff member opened.
 *
 * Like log-signin, the caller is identified from the session cookie
 * (getAdminUser: staff role and the two-step code passed), never from the
 * request body. The body carries only the path. The platform owner's own
 * views are not recorded. Always answers quickly and quietly: the page that
 * sent it never waits on it or shows an error.
 */
export async function POST(request: Request) {
  const done = new NextResponse(null, { status: 204 });
  if (!isSupabaseConfigured()) return done;

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return done;
  }
  const path = cleanViewPath((body as { path?: unknown } | null)?.path);
  if (!path) return done;

  const user = await getAdminUser({ evenIfLocked: true });
  if (!user) return new NextResponse(null, { status: 401 });
  if (isPlatformOwner(user)) return done;

  const now = Date.now();
  if (seenRecently(`${user.id}:${path}`, now)) return done;

  try {
    // At most 30 lines a minute per person: real clicking never gets near
    // that, and it stops anyone filling the log with made-up visits.
    const { count: lastMinute } = await createSupabaseAdminClient()
      .from("admin_audit")
      .select("id", { count: "exact", head: true })
      .eq("actor_id", user.id)
      .eq("action", PAGE_VIEW)
      .gte("created_at", new Date(now - 60_000).toISOString());
    if ((lastMinute ?? 0) >= 30) return done;
    const { count } = await createSupabaseAdminClient()
      .from("admin_audit")
      .select("id", { count: "exact", head: true })
      .eq("actor_id", user.id)
      .eq("action", PAGE_VIEW)
      .eq("detail->>path", path)
      .gte("created_at", new Date(now - DEDUPE_MS).toISOString());
    if ((count ?? 0) > 0) return done;
  } catch {
    // Can't check: log it anyway; a duplicate line beats a missing one.
  }

  await recordAudit(PAGE_VIEW, { path }, user);
  return done;
}
