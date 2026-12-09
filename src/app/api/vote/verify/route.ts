import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { CURRENT_SEASON } from "@/lib/signup-terms";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/data";
import { timeUntilUnlock, voteDay } from "@/lib/dates";
import { hashCode, hashEmail, hashIp, signVoterCookie } from "@/lib/crypto";
import { CLUSTER_WARNING, detectAndFlagCluster } from "@/lib/vote-clusters";
import { isTokenUsable, verifyRequestSchema } from "@/lib/voting";

export const dynamic = "force-dynamic";

const VOTER_COOKIE = "od_voter";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 120;

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

/**
 * Second half of the voting flow: the code arrives, the voter becomes real,
 * and the vote they already chose is released.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return fail("Voting isn't connected yet.", 503);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("That request didn't come through. Try again.");
  }

  const parsed = verifyRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Check the code and try again.");
  }
  const { email, code } = parsed.data;

  const supabase = createSupabaseAdminClient();

  const { data: voter } = await supabase
    .from("voters")
    .select("id, verified_at, flagged")
    .eq("email_hash", hashEmail(email))
    .maybeSingle();

  if (!voter) {
    return fail("We don't have a code out for that address. Start again.", 404);
  }

  // The second choke point. A code issued before the account was flagged must
  // not still let a vote through after it.
  if (voter.flagged) {
    return fail("This account is on hold while we check it. If that's a mistake, ask staff at the show and they'll clear it.", 403);
  }

  const { data: token } = await supabase
    .from("voter_tokens")
    .select("id, code_hash, expires_at, consumed_at, dj_id")
    .eq("voter_id", voter.id)
    .eq("code_hash", hashCode(code))
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!token) {
    return fail("That code doesn't match. Check the email and try again.");
  }
  if (!isTokenUsable(token)) {
    return fail(
      "That code has expired. Pick your DJ again and we'll send a fresh one.",
      410,
    );
  }

  // Burn the token first: a code is good for exactly one use.
  await supabase
    .from("voter_tokens")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", token.id);

  if (!voter.verified_at) {
    await supabase
      .from("voters")
      .update({ verified_at: new Date().toISOString() })
      .eq("id", voter.id);
  }

  // Same rule as the vote route — see `voteDay`.
  const today = voteDay();
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0]!.trim() : h.get("x-real-ip");

  const { data: settings } = await supabase
    .from("settings")
    .select("current_round")
    .single();

  let voteRecorded = false;
  let underReview = false;
  let djName: string | null = null;

  if (token.dj_id) {
    const { data: dj } = await supabase
      .from("djs")
      .select("stage_name, status, voting_opens_at, voting_closes_at, season")
      .eq("id", token.dj_id)
      .maybeSingle();
    djName = dj?.stage_name ?? null;

    // The same window gate as the cast route: a code is good for 20 minutes,
    // and a window that closed in that gap must still close. Without this, a
    // vote started at 11:55 lands at 12:10 on a "final" count.
    if (!dj || dj.status !== "active" || (dj.season ?? 1) !== CURRENT_SEASON) {
      return fail("That DJ isn't in the running any more, your vote wasn't counted.");
    }
    {
      if (!dj.voting_opens_at) {
        return fail(`Voting for ${dj.stage_name} hasn't opened yet, your vote wasn't counted.`);
      }
      // Same rule as the cast route: a window that is scheduled is not a
      // window that is open. See the note there.
      if (new Date(dj.voting_opens_at).getTime() > Date.now()) {
        const opens = new Date(dj.voting_opens_at).toLocaleString("en-US", {
          timeZone: "America/Denver",
          weekday: "long",
          hour: "numeric",
          minute: "2-digit",
        });
        return fail(
          `Voting for ${dj.stage_name} opens ${opens}, your vote wasn't counted.`,
        );
      }
      if (dj.voting_closes_at && new Date(dj.voting_closes_at).getTime() <= Date.now()) {
        return fail(
          `Voting for ${dj.stage_name} closed while you were verifying, their count is final and this vote wasn't counted.`,
        );
      }
    }

    const { error } = await supabase.from("votes").insert({
      dj_id: token.dj_id,
      voter_id: voter.id,
      // Stamped here rather than left to the column default. The default calls
      // `public.denver_today()`, so app and database have to agree on when a
      // voting day begins — sending it explicitly means the day the code
      // checked against is the same day the unique constraint enforces, even
      // if the two definitions ever drift.
      vote_date: today,
      ip_hash: ip ? hashIp(ip, today) : null,
      round_number: settings?.current_round ?? null,
      user_agent: h.get("user-agent"),
    });

    if (error && error.code === "23514") {
      return fail(`Voting for ${dj.stage_name} closed while you were verifying, this vote wasn't counted.`);
    }
    if (error && error.code !== "23505") {
      return fail("We verified you, but couldn't save the vote. Try voting again.", 500);
    }
    voteRecorded = !error;

    // A brand-new account voting is exactly how the farm looked, so the farm
    // check runs here, on the fresh-account path, after the vote has landed.
    // The vote stands; the cluster freezes; the voter is told.
    if (voteRecorded) {
      underReview = await detectAndFlagCluster(
        supabase,
        ip ? hashIp(ip, today) : null,
        token.dj_id,
        today,
      );
    }
  }

  const response = NextResponse.json({
    ok: true,
    status: voteRecorded ? "recorded" : "already_voted",
    djName,
    underReview,
    message: underReview
      ? CLUSTER_WARNING
      : voteRecorded
        ? null
        : `You're verified, but a vote from you was already counted today. Your next one unlocks in ${timeUntilUnlock()}.`,
  });

  // From here on, voting is one tap a day — no more email.
  response.cookies.set(VOTER_COOKIE, signVoterCookie(voter.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: COOKIE_MAX_AGE,
    path: "/",
  });
  return response;
}
