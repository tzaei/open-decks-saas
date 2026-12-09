import "server-only";

import { headers } from "next/headers";

/**
 * This request's own site address, e.g. "https://bar-one.opendecks.app".
 * Every venue has its own, so nothing may fall back to a fixed address (the
 * Tavern original fell back to its own site, which a copy must never call).
 */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) throw new Error("No host on this request");
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
