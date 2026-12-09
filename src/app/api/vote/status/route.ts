import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { readVoterCookie } from "@/lib/crypto";
import { voteDay } from "@/lib/dates";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/data";

/**
 * Who this browser is, and whether they've already voted today.
 *
 * The page had no way to ask. Voting state lived only in React, so it survived
 * until the first refresh and then vanished — the button came back, the card
 * looked un-voted, and clicking it failed. On a competition where the whole
 * point is coming back every day, "reload" is the most common action there is,
 * so the server has to be able to answer this on load.
 *
 * Reads the signed voter cookie only. No email, no address, nothing the caller
 * could use to learn about anyone but themselves.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ votedDjId: null, known: false });
  }

  const cookieStore = await cookies();
  const voterId = readVoterCookie(cookieStore.get("od_voter")?.value);
  if (!voterId) {
    return NextResponse.json({ votedDjId: null, known: false });
  }

  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("votes")
    .select("dj_id")
    .eq("voter_id", voterId)
    .eq("vote_date", voteDay())
    .maybeSingle();

  return NextResponse.json({
    votedDjId: data?.dj_id ?? null,
    // Distinguishes "verified but hasn't voted yet" from "we don't know you" —
    // the first can vote in one tap, the second needs an email again.
    known: true,
  });
}
