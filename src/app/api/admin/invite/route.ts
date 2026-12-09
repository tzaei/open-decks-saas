import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";

import { getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.email("That doesn't look like an email address."),
});

/**
 * Create another staff account.
 *
 * Deliberately does not rely on email delivery: it mints the account with a
 * one-time password and hands that back to the admin doing the inviting, who
 * passes it on however they like. Supabase's built-in mail is rate-limited to a
 * couple of messages an hour, so an invite flow that depends on it fails
 * exactly when you're standing at the venue trying to add someone.
 *
 * The account is made an admin of this venue only (venue_members). Someone
 * who already has an account (an admin at another venue) is added here and
 * keeps their own password; nothing is created for them.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, message: "The database isn't connected yet." },
      { status: 503 },
    );
  }

  const admin = await getSuperadminUser();
  if (!admin) {
    return NextResponse.json(
      { ok: false, message: "You need to be signed in as staff to invite someone." },
      { status: 401 },
    );
  }

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: parsed.error.issues[0]?.message ?? "Check the email." },
      { status: 400 },
    );
  }

  const email = parsed.data.email.trim().toLowerCase();

  // Readable but not guessable: 18 bytes of base64url, no ambiguous framing.
  const tempPassword = randomBytes(18).toString("base64url");

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users`,
    {
      method: "POST",
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        password: tempPassword,
        email_confirm: true,
        app_metadata: { invited_by: admin.email },
      }),
    },
  );

  const body = (await response.json()) as {
    id?: string;
    msg?: string;
    message?: string;
    error_code?: string;
  };

  const venueDb = createSupabaseAdminClient();
  const addToVenue = async (userId: string) => {
    const { error } = await venueDb
      .from("venue_members")
      .upsert({ user_id: userId, role: "admin" }, { onConflict: "venue_id,user_id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  };

  if (!response.ok) {
    const already =
      body.error_code === "email_exists" ||
      /already/i.test(body.msg ?? body.message ?? "");
    if (!already) {
      return NextResponse.json(
        { ok: false, message: body.msg ?? body.message ?? "Couldn't create that account." },
        { status: 500 },
      );
    }
    // They have an account already (staff somewhere else): add them here.
    const { data: list } = await venueDb.auth.admin.listUsers({ perPage: 1000 });
    const existing = list?.users.find((u) => u.email?.toLowerCase() === email);
    if (!existing) {
      return NextResponse.json({ ok: false, message: "There's already an account with that email." }, { status: 409 });
    }
    await addToVenue(existing.id);
    return NextResponse.json({ ok: true, email, tempPassword: null, existing: true });
  }

  if (body.id) await addToVenue(body.id);
  return NextResponse.json({ ok: true, email, tempPassword });
}
