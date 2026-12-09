import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { CURRENT_SEASON } from "@/lib/signup-terms";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/data";
import { timeUntilUnlock, voteDay } from "@/lib/dates";
import { findIdentityClash } from "@/lib/identity";
import { CLUSTER_WARNING, detectAndFlagCluster } from "@/lib/vote-clusters";
import {
  decryptEmail,
  encryptEmail,
  generateVoteCode,
  hashCode,
  hashEmail,
  hashIp,
  readVoterCookie,
  signVoterCookie,
} from "@/lib/crypto";
import { sendVerificationCode } from "@/lib/email";
import { verifyTurnstile } from "@/lib/turnstile";
import {
  codeExpiry,
  decideVote,
  looksDisposable,
  voteRequestSchema,
} from "@/lib/voting";

export const dynamic = "force-dynamic";

const VOTER_COOKIE = "od_voter";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 120; // Through the end of the season.

/** Client IP, best effort. Used only as a soft signal, never as a hard block. */
async function clientIp(): Promise<string | null> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return h.get("x-real-ip");
}

function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return fail(
      "Voting isn't connected yet, the database hasn't been set up. Nothing you did caused this.",
      503,
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("That request didn't come through. Try again.");
  }

  const parsed = voteRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Check your details and try again.");
  }
  const { djId, email, turnstileToken, marketingOptIn } = parsed.data;

  const supabase = createSupabaseAdminClient();
  // The day this vote is charged to. Votes cast at the show spend tomorrow's
  // vote, so this is not always the calendar date.
  const today = voteDay();
  const ip = await clientIp();
  const ipDigest = ip ? hashIp(ip, today) : null;

  const { data: settings } = await supabase
    .from("settings")
    .select("voting_open, ip_registration_cap, current_round")
    .single();

  const { data: dj } = await supabase
    .from("djs")
    .select("id, stage_name, status, voting_opens_at, voting_closes_at, season")
    .eq("id", djId)
    .maybeSingle();

  // Only this season's DJs can be voted for, whatever else is set. Season 1's
  // competitors are still status 'active' in the archive.
  if (!dj || dj.status !== "active" || (dj.season ?? 1) !== CURRENT_SEASON) {
    return fail("That DJ isn't in the running right now. Pick another.");
  }

  // During the OPEN DECKS rounds every competitor has their own 72 hours, and
  // the agreement promises the same window to everyone. The board already
  // *displays* closed windows as final — this is what makes them final. From
  // round 5 the format switches to continuous voting and the gate lifts.
  // Every DJ votes inside their own window. (Season 1 lifted this from round
  // 5; Season 2 never does.)
  {
    if (!dj.voting_opens_at) {
      return fail(
        `Voting for ${dj.stage_name} hasn't opened yet.`,
      );
    }
    // Scheduled is not open. A week's window is written at the draw and starts
    // on the Friday, so between playing and the window opening this timestamp
    // is in the future — and without this check a competitor drawn on the
    // Wednesday would collect votes for a day and a half before the Thursday
    // field had played a note. That is the exact advantage the shared window
    // exists to remove.
    if (new Date(dj.voting_opens_at).getTime() > Date.now()) {
      const opens = new Date(dj.voting_opens_at).toLocaleString("en-US", {
        timeZone: "America/Denver",
        weekday: "long",
        hour: "numeric",
        minute: "2-digit",
      });
      return fail(
        `Voting for ${dj.stage_name} opens ${opens} (Denver time). Come back then.`,
      );
    }
    if (dj.voting_closes_at && new Date(dj.voting_closes_at).getTime() <= Date.now()) {
      return fail(
        `Voting for ${dj.stage_name} has closed and their count is final.`,
      );
    }
  }

  // Returning voter: the signed cookie means they have already verified.
  const cookieStore = await cookies();
  const cookieVoterId = readVoterCookie(cookieStore.get(VOTER_COOKIE)?.value);

  let voterRow: { id: string; verified_at: string | null; flagged: boolean } | null = null;
  // Only this device's signed cookie proves who someone is. An email typed in
  // finds the account but proves nothing (anyone could type anyone's address),
  // so a voter found that way is sent a code like a first-time voter.
  let provenByCookie = false;
  if (cookieVoterId) {
    const { data } = await supabase
      .from("voters")
      .select("id, verified_at, flagged")
      .eq("id", cookieVoterId)
      .maybeSingle();
    voterRow = data;
    provenByCookie = Boolean(data);
  }
  if (!voterRow && email) {
    const { data } = await supabase
      .from("voters")
      .select("id, verified_at, flagged")
      .eq("email_hash", hashEmail(email))
      .maybeSingle();
    voterRow = data;
  }

  // Someone we already know ticked the consent box (CONSENT_TEXT in
  // lib/voter-consent.ts: daily reminders plus OPEN DECKS & Warehouse news):
  // record it. marketing_opt_in means exactly that consent. Only ever turned
  // on from here; turning it off is the unsubscribe link's job.
  // Only for someone proven by this device's cookie: an address typed in could
  // be anyone's, so it can't sign that person up for reminders.
  if (voterRow && provenByCookie && marketingOptIn === true) {
    await supabase.from("voters").update({ marketing_opt_in: true }).eq("id", voterRow.id);
  }

  // A flag has to actually stop something.
  //
  // Until now `flagged` was written at registration and then never read: a
  // disposable address was marked and waved through, and the Flag button in the
  // admin panel changed a column nobody consulted. Staff believed they had
  // removed a vote-farming account and they had not. Unflagging in the admin
  // panel lifts this immediately.
  if (voterRow?.flagged) {
    return NextResponse.json(
      { ok: false, status: "flagged", message: "This account is on hold while we check it. If that's a mistake, ask staff at the show and they'll clear it." },
      { status: 403 },
    );
  }

  let lastVoteDate: string | null = null;
  if (voterRow) {
    const { data } = await supabase
      .from("votes")
      .select("vote_date")
      .eq("voter_id", voterRow.id)
      .order("vote_date", { ascending: false })
      .limit(1)
      .maybeSingle();
    lastVoteDate = data?.vote_date ?? null;
  }

  let ipRegistrationsToday = 0;
  if (ipDigest) {
    const { data } = await supabase
      .from("ip_registrations")
      .select("count")
      .eq("ip_hash", ipDigest)
      .eq("reg_date", today)
      .maybeSingle();
    ipRegistrationsToday = data?.count ?? 0;
  }

  const decision = decideVote(
    {
      exists: Boolean(voterRow),
      verified: provenByCookie && Boolean(voterRow?.verified_at),
      lastVoteDate,
    },
    {
      // Paused while the venue's Open Decks payment is overdue (billing-lock).
      votingOpen: (settings?.voting_open ?? false) && !(await (await import("@/lib/billing-lock")).readBillingLock()).locked,
      today,
      ipRegistrationsToday,
      ipRegistrationCap: settings?.ip_registration_cap ?? 25,
    },
    Boolean(email),
  );

  switch (decision.status) {
    case "closed":
      return NextResponse.json({ ok: false, status: "closed", message: decision.reason }, { status: 409 });

    case "already_voted":
      return NextResponse.json(
        {
          ok: false,
          status: "already_voted",
          message: `You've already voted today. Your next vote unlocks in ${timeUntilUnlock()}. Votes cast at the show count toward the next day.`,
        },
        { status: 409 },
      );

    case "needs_email":
      return NextResponse.json({ ok: false, status: "needs_email" }, { status: 200 });

    case "rate_limited":
      return NextResponse.json(
        {
          ok: false,
          status: "rate_limited",
          message:
            "A lot of new accounts have signed up from this network today. Try again tomorrow, or ask staff at the show.",
        },
        { status: 429 },
      );

    case "recorded": {
      // Known, verified voter — the vote lands immediately.
      const { error } = await supabase.from("votes").insert({
        dj_id: djId,
        voter_id: voterRow!.id,
        // Explicit for the same reason as the verify route: the day this code
        // checked has to be the day the unique constraint stores.
        vote_date: today,
        ip_hash: ipDigest,
        round_number: settings?.current_round ?? null,
        user_agent: (await headers()).get("user-agent"),
      });

      if (error) {
        // The unique index is the real enforcement: two taps in the same second
        // still produce exactly one vote.
        if (error.code === "23505") {
          return NextResponse.json(
            {
              ok: false,
              status: "already_voted",
              message: `You've already voted today. Your next vote unlocks in ${timeUntilUnlock()}.`,
            },
            { status: 409 },
          );
        }
        // The database's own window check (enforce_voting_window) caught a vote
        // landing in the last second of a window.
        if (error.code === "23514") {
          return fail(`Voting for ${dj.stage_name} has closed and their count is final.`);
        }
        return fail("Something went wrong saving your vote. Try once more.", 500);
      }

      const underReview = await detectAndFlagCluster(supabase, ipDigest, djId, today);

      const response = NextResponse.json({
        ok: true,
        status: "recorded",
        djName: dj.stage_name,
        underReview,
        message: underReview ? CLUSTER_WARNING : undefined,
      });
      response.cookies.set(VOTER_COOKIE, signVoterCookie(voterRow!.id), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: COOKIE_MAX_AGE,
        path: "/",
      });
      return response;
    }

    case "verification_sent": {
      const turnstile = await verifyTurnstile(turnstileToken, ip);
      if (!turnstile.ok) {
        // The reason travels with the refusal. Without it a voter reports "it
        // says I'm not a person" and there is no way to tell an expired
        // challenge from a blocked script from a hostname the widget was never
        // configured for — all of which look identical from the outside.
        console.warn("turnstile refused", {
          reason: turnstile.reason,
          hadToken: Boolean(turnstileToken),
        });
        return NextResponse.json(
          {
            ok: false,
            message:
              "We couldn't confirm you're a person. Reload the page and try again.",
            reason: turnstile.reason ?? "unknown",
          },
          { status: 403 },
        );
      }

      const emailAddress = email!;
      let voterId = voterRow?.id;

      if (!voterId) {
        // Somebody we already know, under a new address.
        //
        // Compared against decrypted addresses rather than a hash, because the
        // whole point is to catch names that are *close* rather than equal, and
        // no hash can answer that. It costs one decrypt per existing voter on
        // registration only — never on a vote — and registration happens once
        // per person for the whole season.
        // Every voter, a page at a time: a single select stops at 1,000 rows,
        // which left most of the 3,000+ existing voters out of the comparison.
        const existingVoters: { email_encrypted: string }[] = [];
        for (let from = 0; ; from += 1000) {
          const { data: page } = await supabase
            .from("voters")
            .select("email_encrypted")
            .order("created_at", { ascending: true })
            .range(from, from + 999);
          existingVoters.push(...((page ?? []) as { email_encrypted: string }[]));
          if (!page || page.length < 1000) break;
        }

        const known: string[] = [];
        for (const row of existingVoters) {
          try {
            known.push(decryptEmail(row.email_encrypted));
          } catch {
            // Encrypted under a rotated key. Skipping it loses one comparison;
            // failing here would lock every new voter out of the competition.
          }
        }

        const clash = findIdentityClash(emailAddress, known);
        const disposable = looksDisposable(emailAddress);

        /*
         * A near-match only counts when the other address is a real voter.
         *
         * Blocking every collision punished the commonest honest mistake on
         * the site: typing your own email wrong, getting no code because the
         * address does not exist, and typing it again correctly.
         * `finchxavier21@gmail.con` cannot receive mail, so the corrected
         * `.com` was refused for colliding with a mailbox that was never real.
         * Thirty-four accounts were flagged this way.
         *
         * The bar is now what the collision would have to mean to be real: the
         * other address confirmed itself and cast a vote. That still catches
         * the case this rule exists for — `jamie.grittner@me.com` and
         * `@icloud.com`, one person with two doors into one inbox — because
         * that first account verifies and votes. It stops catching a typo,
         * which by definition never can.
         */
        let clashVotedToday = false;
        let clashIsReal = false;
        if (clash) {
          const { data: other } = await supabase
            .from("voters")
            .select("id, verified_at")
            .eq("email_hash", hashEmail(clash.existing))
            .maybeSingle();

          if (other?.verified_at) {
            const { count: everVoted } = await supabase
              .from("votes")
              .select("*", { count: "exact", head: true })
              .eq("voter_id", other.id);
            clashIsReal = (everVoted ?? 0) > 0;

            if (clashIsReal) {
              const { count } = await supabase
                .from("votes")
                .select("*", { count: "exact", head: true })
                .eq("voter_id", other.id)
                .eq("vote_date", today);
              clashVotedToday = (count ?? 0) > 0;
            }
          }
        }

        // Only a collision with a confirmed, voting account stops anybody.
        const blocking = clashIsReal;

        const { data: created, error } = await supabase
          .from("voters")
          .insert({
            email_hash: hashEmail(emailAddress),
            email_encrypted: encryptEmail(emailAddress),
            // True only if they ticked the consent box (CONSENT_TEXT).
            marketing_opt_in: marketingOptIn === true,
            created_ip_hash: ipDigest,
            flagged: disposable || blocking,
            // A note without a flag: visible to staff, but it stops nobody.
            // An unconfirmed look-alike is recorded and let through, because
            // the overwhelmingly likely explanation is a corrected typo.
            flag_reason: clashIsReal
              ? `duplicate-identity: ${clash!.reason}${
                  clashVotedToday ? ", who already voted today" : ""
                }`
              : clash
                ? `looks like ${clash.reason}, but that address never confirmed or voted, so it reads as a corrected typo and was allowed`
                : disposable
                  ? "disposable-domain"
                  : null,
          })
          .select("id")
          .single();

        if (error || !created) {
          return fail("We couldn't start your verification. Try again.", 500);
        }
        voterId = created.id;

        if (blocking) {
          return NextResponse.json(
            {
              ok: false,
              status: "flagged",
              message:
                "That address matches one already registered to vote. One person, one vote, the same name at a different provider counts as the same person. If this really is a second person, ask staff at the show and they'll clear it.",
            },
            { status: 409 },
          );
        }

        // Count the registration against this IP for today.
        if (ipDigest) {
          await supabase.rpc("increment_ip_registration", {
            p_ip_hash: ipDigest,
            p_date: today,
          });
        }
      }

      const code = generateVoteCode();
      await supabase.from("voter_tokens").insert({
        voter_id: voterId,
        code_hash: hashCode(code),
        purpose: "verify",
        dj_id: djId, // The vote is held here until the code is confirmed.
        expires_at: codeExpiry().toISOString(),
      });

      const mail = await sendVerificationCode(emailAddress, code, dj.stage_name);
      if (!mail.sent) {
        // Two different problems, and sending someone to check their own
        // spelling when the site simply can't send mail wastes their night.
        return mail.error === "email_not_configured"
          ? fail(
              "Voting email isn't switched on yet, please tell a member of staff.",
              503,
            )
          : fail(
              "We couldn't send the email just now. Check the address and try again.",
              502,
            );
      }

      return NextResponse.json({
        ok: true,
        status: "verification_sent",
        djName: dj.stage_name,
      });
    }
  }
}
