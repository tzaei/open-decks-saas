"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

/** The same page again within this long is not sent twice. */
const DEDUPE_MS = 10_000;

let last: { path: string; at: number } | null = null;

/**
 * Notes each admin page opened, for the staff activity record. Mounted by
 * the admin layout for signed-in staff only. Fire-and-forget: it renders
 * nothing, never waits, and swallows every failure, so a page never slows
 * down or breaks because of it.
 */
export function ViewLogger() {
  const pathname = usePathname();
  const search = useSearchParams();
  const query = search?.toString() ?? "";

  useEffect(() => {
    if (!pathname || !pathname.startsWith("/admin") || pathname.startsWith("/admin/sign-in")) return;
    const path = `${pathname}${query ? `?${query}` : ""}`.slice(0, 300);
    const now = Date.now();
    if (last && last.path === path && now - last.at < DEDUPE_MS) return;
    last = { path, at: now };
    try {
      fetch("/api/admin/log-view", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path }),
        keepalive: true,
        credentials: "same-origin",
      }).catch(() => {});
    } catch {
      // Nothing to do: a missed line is fine.
    }
  }, [pathname, query]);

  return null;
}
