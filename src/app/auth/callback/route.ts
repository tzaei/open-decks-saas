import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/data";

export const dynamic = "force-dynamic";

/**
 * Where the magic link lands.
 *
 * The email link goes to Supabase, which bounces here with either a PKCE
 * `code` or a `token_hash`, depending on how the link was issued. Both have to
 * be turned into a session *on the server*, because that is the only way the
 * auth cookies get written — a Server Component can read cookies but can't set
 * them, so sending people straight to /admin produced a sign-in loop: no
 * cookie, no user, redirect back to sign-in, forever.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  // Only ever redirect to a path on this site — an open redirect here would
  // let someone send a "sign in" link that lands on a page they control.
  const requested = searchParams.get("next") ?? "/admin";
  const next = requested.startsWith("/") && !requested.startsWith("//")
    ? requested
    : "/admin";

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(`${origin}/admin/sign-in?error=not-configured`);
  }

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
    return NextResponse.redirect(
      `${origin}/admin/sign-in?error=${encodeURIComponent(error.message)}`,
    );
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(`${origin}${next}`);
    return NextResponse.redirect(
      `${origin}/admin/sign-in?error=${encodeURIComponent(error.message)}`,
    );
  }

  return NextResponse.redirect(`${origin}/admin/sign-in?error=missing-code`);
}
