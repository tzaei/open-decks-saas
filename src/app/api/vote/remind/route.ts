import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/data";
import { readVoterCookie } from "@/lib/crypto";

/** Same cookie the vote route signs. */
const VOTER_COOKIE = "od_voter";

/**
 * "Remind me to vote tomorrow", for a voter who is already verified.
 *
 * Returning voters vote in one tap and never see the email form again, so the
 * opt-in is offered after their vote, under the note "Also sends OPEN DECKS &
 * Warehouse news. Unsubscribe anytime." (REMIND_BUTTON_NOTE). It sets the same
 * flag as the consent box, and means the same thing: a reminder each day
 * voting is open, plus OPEN DECKS and Warehouse news (CONSENT_TEXT in
 * lib/voter-consent.ts). Also called right after a code is accepted, for a
 * known voter who ticked the box on the email step.
 *
 * Identified by the same signed cookie the vote itself uses; nothing else can
 * be set from here.
 */
export async function POST() {
  if (!isSupabaseConfigured()) return NextResponse.json({ ok: false }, { status: 503 });
  const cookieStore = await cookies();
  const voterId = readVoterCookie(cookieStore.get(VOTER_COOKIE)?.value);
  if (!voterId) return NextResponse.json({ ok: false, message: "Vote once first." }, { status: 401 });

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("voters")
    .update({ marketing_opt_in: true })
    .eq("id", voterId)
    .not("verified_at", "is", null);
  if (error) return NextResponse.json({ ok: false, message: "Couldn't save that. Try again." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
