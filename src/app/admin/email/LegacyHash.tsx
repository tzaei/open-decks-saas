"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Old links into the one long Email page ended in #write, #scheduled, #sent
 * or #automatic. The part after # never reaches the server, so the hub can't
 * redirect them itself; this sends them on to the screen that part became.
 */
const MOVED: Record<string, string> = {
  "#write": "/admin/email/write",
  "#drafts": "/admin/email/write",
  "#templates": "/admin/email/write",
  "#scheduled": "/admin/email/scheduled",
  "#sent": "/admin/email/sent",
  "#automatic": "/admin/email/automatic",
};

export function LegacyHash({ owner }: { owner: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const to = MOVED[window.location.hash];
    if (!to) return;
    // Everyone but the owner only has the automatic emails to go to.
    if (!owner && to !== "/admin/email/automatic") return;
    router.replace(to);
  }, [owner, router]);
  return null;
}
