import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Records a staff sign-in.
 *
 * The sign-in itself happens browser-to-Supabase, so the server never sees it.
 * The client calls this immediately afterwards; the session cookie is already
 * written by then, which is what lets us verify the caller here rather than
 * trusting whatever email the request claims.
 */
export async function POST() {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user) {
    await recordAudit("sign_in_denied", {});
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  await recordAudit("sign_in", { role: (user.app_metadata as { role?: string })?.role }, user);
  return NextResponse.json({ ok: true });
}
