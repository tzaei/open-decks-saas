import "server-only";

import type { createSupabaseAdminClient } from "./supabase/server";
import { challengerPlan } from "./challenger-data";
import { djPhoto } from "./dj-photo";
import { deliverCampaign, recipientsForAudience } from "./campaign-send";
import { jobKindAllowed, retiredKindMessage } from "./outbox-season";
import { CAMPAIGN_JOB_KIND, parseCampaignPayload } from "./scheduled-campaign";
import { CURRENT_SEASON } from "./signup-terms";
import { sendCampaignEmail } from "./email";
import {
  finalHoursLetters,
  hoursLeft,
  type FinalHoursLetter,
  type StandingRow,
} from "./final-hours-email";
import { getCopy } from "./copy";
import {
  hatLetter,
  nightLong,
  nightShort,
  type HatLetter,
  type LastNight,
} from "./last-night-email";
import { mailablePhoto, openLetter, type OpenLetter } from "./voting-open-email";
import {
  challengerResultsPlan,
  resultsLedgerKind,
} from "./challenger-results-data";
import {
  knockoutLedgerKind,
  knockoutResultsPlan,
  type KnockoutNightNumber,
} from "./knockout-results-data";
import {
  reminderLetters,
  type ReminderLetter,
} from "./challenger-reminder-email";
import {
  knockoutReminderLetters,
  type KnockoutReminderRow,
} from "./knockout-reminder-email";
import { roundThree } from "./round-three-data";
import { finalRemix, quarterFinal } from "./later-rounds-data";
import { finalRemixReminderLetters, finalRemixThankYouLetters, quarterFinalResultLetters } from "./quarter-final-results-email";
import { roundThreeFixtureLetters } from "./round-three-fixture-email";
import { CALL_TIME } from "./knockout-bracket";
import {
  fileName,
  photoLetter,
  type PhotoLetter,
} from "./photo-delivery-email";
import { readPressOriginal } from "./storage";
import { knockoutBracket } from "./knockout-data";
import { lettersForMatch, type KnockoutLetter } from "./knockout-email";
import { signUnsubscribe } from "./crypto";
import {
  DEFAULT_STANDARD,
  DEFAULT_WINNER,
  fillLetter,
  ordinal,
  rankResults,
  type LetterTemplate,
  type RankedResult,
  type ResultRow,
  type ResultsEmail,
} from "./results-email";

/**
 * The outbox: jobs that run while nobody is awake.
 *
 * A cron tick calls `runDueJobs`, which claims anything past its run time and
 * executes it by kind. Claiming happens in one UPDATE — status flips from
 * scheduled to running with the rows returned — so two ticks landing at once
 * cannot both send the same fifteen emails.
 *
 * Every job writes a result back, success or not. A send that happens at
 * 12:05am is read about at 9am, and "what exactly did it do" must not depend
 * on anyone having watched it happen.
 */

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

/**
 * Every kind of job the outbox can run.
 *
 * A union rather than a loose string, because the admin log renders a label
 * per kind and three separate kinds have now shipped without one — the row
 * printed `last_night`, then `challenger_letters`, and the "read it" link
 * pointed at a page that 404'd. Naming the kinds here makes that a type error
 * instead of something somebody notices in production.
 */
export type JobKind =
  | "week_results"
  | "week_voting_open"
  | "week_final_hours"
  | "last_night"
  | "challenger_letters"
  | "challenger_results"
  | "challenger_reminder"
  | "knockout_fixture"
  | "knockout_results"
  | "knockout_reminder"
  | "round_three_fixture"
  | "round_three_reminder"
  | "quarter_final_results"
  | "final_remix_reminder"
  | "final_remix_thanks"
  | "photo_delivery"
  /** A composer email scheduled with "send later". Season-neutral. */
  | "campaign";

export type JobOutcome = {
  id: string;
  kind: string;
  ok: boolean;
  detail: Record<string, unknown>;
};

export async function runDueJobs(supabase: Supabase): Promise<JobOutcome[]> {
  const { data: claimed } = await supabase
    .from("scheduled_jobs")
    .update({ status: "running", updated_at: new Date().toISOString() })
    .eq("status", "scheduled")
    .lte("run_at", new Date().toISOString())
    .select("id, kind, payload");

  const outcomes: JobOutcome[] = [];

  for (const job of claimed ?? []) {
    let ok = false;
    let detail: Record<string, unknown> = {};
    try {
      if (!jobKindAllowed(job.kind, CURRENT_SEASON)) {
        // Every pre-existing kind is Season 1: its letters and its recipient
        // query were written for that season. See outbox-season.ts.
        detail = { error: retiredKindMessage(job.kind, CURRENT_SEASON) };
      } else if (job.kind === CAMPAIGN_JOB_KIND) {
        const r = await sendScheduledCampaign(job.id as string, job.payload);
        detail = r.detail;
        ok = r.ok;
      } else if (job.kind === "week_results") {
        detail = await sendWeekResults(supabase, job.payload as WeekResultsPayload);
        ok = true;
      } else if (job.kind === "last_night") {
        detail = await sendLastNight(supabase, job.payload as LastNightPayload);
        ok = true;
      } else if (job.kind === "challenger_letters") {
        detail = await sendChallengerLetters(
          supabase,
          job.payload as ChallengerLettersPayload,
        );
        ok = true;
      } else if (job.kind === "challenger_results") {
        detail = await sendChallengerResults(
          supabase,
          job.payload as ChallengerResultsPayload,
        );
        ok = true;
      } else if (job.kind === "challenger_reminder") {
        detail = await sendChallengerReminder(
          supabase,
          job.payload as ChallengerReminderPayload,
        );
        ok = true;
      } else if (job.kind === "knockout_fixture") {
        detail = await sendKnockoutFixtures(
          supabase,
          job.payload as KnockoutFixturesPayload,
        );
        ok = true;
      } else if (job.kind === "knockout_results") {
        detail = await sendKnockoutResults(
          supabase,
          job.payload as KnockoutResultsPayload,
        );
        ok = true;
      } else if (job.kind === "knockout_reminder") {
        detail = await sendKnockoutReminder(
          supabase,
          job.payload as KnockoutReminderPayload,
        );
        ok = true;
      } else if (job.kind === "round_three_fixture") {
        detail = await sendRoundThreeFixtures(supabase);
        ok = true;
      } else if (job.kind === "round_three_reminder") {
        detail = await sendRoundThreeFixtures(supabase, { reminder: true });
        ok = true;
      } else if (job.kind === "quarter_final_results") {
        detail = await sendQuarterFinalResults(supabase);
        ok = true;
      } else if (job.kind === "final_remix_reminder") {
        detail = await sendQuarterFinalResults(supabase, { reminder: true });
        ok = true;
      } else if (job.kind === "final_remix_thanks") {
        detail = await sendFinalRemixThanks(supabase);
        ok = true;
      } else if (job.kind === "photo_delivery") {
        detail = await sendPhotoDelivery(supabase, job.payload as PhotoDeliveryPayload);
        ok = true;
      } else if (job.kind === "week_final_hours") {
        detail = await sendWeekFinalHours(
          supabase,
          job.payload as WeekFinalHoursPayload,
        );
        ok = true;
      } else if (job.kind === "week_voting_open") {
        detail = await sendWeekVotingOpen(
          supabase,
          job.payload as WeekVotingOpenPayload,
        );
        ok = true;
      } else {
        detail = { error: `unknown kind: ${job.kind}` };
      }
    } catch (error) {
      detail = { error: error instanceof Error ? error.message : "unknown" };
    }

    await supabase
      .from("scheduled_jobs")
      .update({
        status: ok ? "done" : "failed",
        result: detail,
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id);

    outcomes.push({ id: job.id, kind: job.kind, ok, detail });
  }

  return outcomes;
}

/**
 * Season 1 sends are exported and called directly by admin pages (the
 * challenger and knockout "send results now" buttons), bypassing the outbox's
 * own check. Throwing here means those buttons record a failed job and mail
 * nobody, rather than mailing Season 1 competitors in Season 2.
 */
function refuseOutOfSeason(kind: JobKind): void {
  if (!jobKindAllowed(kind, CURRENT_SEASON)) throw new Error(retiredKindMessage(kind, CURRENT_SEASON));
}

/**
 * A "send later" email firing.
 *
 * The audience is resolved now, not when it was scheduled, and the send goes
 * through `deliverCampaign` — the same function the composer's Send button
 * calls — so the double-blast guard, pacing, unsubscribe rule, Sent log and
 * recipient ledger are identical either way.
 */
async function sendScheduledCampaign(
  jobId: string,
  raw: unknown,
): Promise<{ ok: boolean; detail: Record<string, unknown> }> {
  const payload = parseCampaignPayload(raw);
  if (!payload) return { ok: false, detail: { error: "The stored email is missing its audience, subject or body." } };

  const { audience, recipients, invalid } = await recipientsForAudience(
    payload.audience,
    (payload.recipients ?? []).join(","),
  );
  if (!audience) {
    return { ok: false, detail: { error: `Unknown audience "${payload.audience}", nothing sent.` } };
  }
  if (invalid.length) {
    return { ok: false, detail: { error: `Invalid addresses: ${invalid.join(", ")}` } };
  }

  const result = await deliverCampaign({
    audience,
    recipients,
    fields: {
      audience: payload.audience,
      subject: payload.subject,
      preheader: payload.preheader,
      body: payload.body,
      cta_label: payload.cta_label,
      cta_url: payload.cta_url,
    },
    draftId: null,
    actor: { email: payload.scheduled_by },
    replyTo: payload.reply_to ?? null,
    auditExtra: { scheduled_job: jobId, via: "outbox" },
  });

  const base = {
    audience: payload.audience,
    audience_label: audience.label,
    count_at_schedule: payload.count_at_schedule,
    resolved: recipients.length,
  };
  if (!result.ok) {
    return { ok: false, detail: { ...base, sent: result.sent, failed: result.failed, error: result.message } };
  }
  return { ok: true, detail: { ...base, sent: result.sent, failed: result.failed } };
}

export type WeekResultsPayload = {
  /** The shared deadline that defines the cohort, ISO. */
  cohort_close: string;
  /** "Week One" — how the letters name it. */
  week_label: string;
  /**
   * The wording, when somebody has edited it.
   *
   * Absent means "whatever the code ships", so a job armed before anyone
   * touched the copy still sends the current default rather than a snapshot
   * of the sentences that were in the file the night it was scheduled.
   */
  templates?: { winner?: LetterTemplate; standard?: LetterTemplate };
};

/**
 * Results letters for one finished week.
 *
 * Standings are read *now*, at fire time — votes land until midnight, and an
 * email rendered any earlier could congratulate the wrong person. The winner
 * letter goes only to a unique first place: a tie sends everyone the standard
 * letter and reports `tie_for_first`, because $250 with two names on it is a
 * decision for a human, not a cron job.
 */
export type WeekResultsPlan = {
  /** Every competitor in the cohort, in finishing order. */
  ranked: (RankedResult & { id: string })[];
  /** The exact letter each of them gets, rendered from the live standings. */
  letters: (ResultsEmail & {
    to: string | null;
    stageName: string;
    winner: boolean;
    /** The headline artwork for their letter: their name, and their placing. */
    banner: { kicker: string; title: string; note: string };
    /** Their portrait, when there is one an inbox can render. */
    photo: { url: string; alt: string } | null;
  })[];
  /** Null when first place is shared — nobody gets congratulated. */
  winner: string | null;
  /** The wording in force, edited or shipped, for the editor to load. */
  templates: { winner: LetterTemplate; standard: LetterTemplate };
  /** True where the wording has been edited away from the default. */
  edited: { winner: boolean; standard: boolean };
  /** True once the windows have shut and the job is allowed to send. */
  closed: boolean;
};

/**
 * What this job would send, if it ran right now.
 *
 * The send path and the preview path are the same function, deliberately.
 * A preview that renders the letters a second way is a preview of a different
 * email, and the whole reason to look before a 12:05am send is to see the
 * thing itself.
 */
export async function weekResultsPlan(
  supabase: Supabase,
  payload: WeekResultsPayload,
): Promise<WeekResultsPlan> {
  const { data: djs } = await supabase
    .from("djs")
    .select(
      "id, stage_name, slug, booking_email, photo_url, press_photo_url, voting_closes_at",
    )
    .eq("status", "active")
    .eq("voting_closes_at", payload.cohort_close);

  if (!djs?.length) {
    return {
      ranked: [],
      letters: [],
      winner: null,
      closed: false,
      templates: {
        winner: payload.templates?.winner ?? DEFAULT_WINNER,
        standard: payload.templates?.standard ?? DEFAULT_STANDARD,
      },
      edited: {
        winner: Boolean(payload.templates?.winner),
        standard: Boolean(payload.templates?.standard),
      },
    };
  }

  const { data: tallies } = await supabase
    .from("vote_tallies")
    .select("dj_id, total_votes");
  const tally = new Map((tallies ?? []).map((t) => [t.dj_id, t.total_votes]));

  const { data: doorRows } = await supabase
    .from("admin_audit")
    .select("detail")
    .eq("action", "door.add");
  const doorVotes = new Map<string, number>();
  const doorGuests = new Map<string, number>();
  for (const r of doorRows ?? []) {
    const d = (r.detail ?? {}) as Record<string, unknown>;
    const id = d.dj_id as string | undefined;
    if (!id) continue;
    doorVotes.set(id, (doorVotes.get(id) ?? 0) + (Number(d.votes_added ?? 0) || 0));
    doorGuests.set(id, (doorGuests.get(id) ?? 0) + (Number(d.guests ?? 0) || 0));
  }

  const rows: (ResultRow & { id: string })[] = djs.map((dj) => ({
    id: dj.id,
    stageName: dj.stage_name,
    email: dj.booking_email,
    votes: Number(tally.get(dj.id) ?? 0),
    doorVotes: doorVotes.get(dj.id) ?? 0,
    doorGuests: doorGuests.get(dj.id) ?? 0,
  }));

  // Their own face on their own result, resolved the same way the site does
  // and filtered down to what a mail client can draw.
  const portraits = new Map(
    djs.map((dj) => [
      dj.id as string,
      mailablePhoto(
        djPhoto({
          id: dj.id as string,
          stage_name: dj.stage_name as string,
          slug: (dj.slug as string) ?? undefined,
          photo_url: dj.photo_url as string | null,
          press_photo_url: dj.press_photo_url as string | null,
        }),
      ),
    ]),
  );

  const ranked = rankResults(rows) as (RankedResult & { id: string })[];
  const field = ranked.length;
  const uniqueWinner = Boolean(ranked[0] && ranked[0].rank === 1 && !ranked[0].tied);

  /*
   * The week's own facts, for the letters to state rather than assume.
   *
   * When it closed, and whether it carried a bonus at all. Read from the week
   * row so a letter can never announce a payment the venue did not set, or a
   * closing time from a format two weeks out of date.
   */
  const { data: weekRow } = await supabase
    .from("competition_weeks")
    .select("voting_closes_at, bonus_enabled, bonus_amount_cents")
    .eq("voting_closes_at", payload.cohort_close)
    .maybeSingle();

  /*
   * What the season looks like from the far side of this week.
   *
   * Read from the calendar at send time. The shipped letter assumed there was
   * always another OPEN DECKS night to come and another draw to watch, which
   * stops being true on the last week and turns two of its paragraphs into
   * directions to a night that does not exist.
   */
  const { data: laterNights } = await supabase
    .from("events")
    .select("starts_at, label, kind")
    .gt("starts_at", payload.cohort_close)
    .order("starts_at");

  const rounds = laterNights ?? [];
  const nextRoundRow = rounds.find((e) => e.kind !== "lottery");

  const weekFacts = {
    closesAt: (weekRow?.voting_closes_at as string) ?? payload.cohort_close,
    bonus:
      weekRow?.bonus_enabled && Number(weekRow.bonus_amount_cents) > 0
        ? Math.round(Number(weekRow.bonus_amount_cents) / 100)
        : null,
    moreLottery: rounds.some((e) => e.kind === "lottery"),
    nextRound: nextRoundRow
      ? {
          label: (nextRoundRow.label as string) ?? "The next round",
          on: new Date(nextRoundRow.starts_at as string).toLocaleDateString("en-US", {
            timeZone: "America/Denver",
            weekday: "long",
            month: "long",
            day: "numeric",
          }),
        }
      : null,
  };

  const winnerTemplate = payload.templates?.winner ?? DEFAULT_WINNER;
  const standardTemplate = payload.templates?.standard ?? DEFAULT_STANDARD;

  const letters = ranked.map((row) => {
    const winner = uniqueWinner && row.rank === 1;
    return {
      ...fillLetter(
        winner ? winnerTemplate : standardTemplate,
        row,
        field,
        payload.week_label,
        weekFacts,
      ),
      to: row.email,
      stageName: row.stageName,
      winner,
      /*
       * The artwork at the top of their letter.
       *
       * Their own name in the display face, and the one number the whole email
       * exists to deliver, drawn rather than typed — a placing set in Helvetica
       * halfway down paragraph two is a result nobody remembers being told.
       */
      banner: {
        kicker: `${payload.week_label} results`,
        title: row.stageName,
        // `votes` is already the final total, door votes included — the letter
        // itself says so in the next breath.
        note: `${row.tied ? "Tied " : ""}${ordinal(row.rank)} of ${field} · ${row.votes.toLocaleString()} votes`,
      },
      photo: portraits.get(row.id)
        ? { url: portraits.get(row.id)!, alt: `${row.stageName} at OPEN DECKS` }
        : null,
    };
  });

  return {
    ranked,
    letters,
    winner: uniqueWinner ? ranked[0]!.stageName : null,
    closed: new Date(payload.cohort_close).getTime() <= Date.now(),
    templates: { winner: winnerTemplate, standard: standardTemplate },
    edited: {
      winner: Boolean(payload.templates?.winner),
      standard: Boolean(payload.templates?.standard),
    },
  };
}

/**
 * Results letters for one finished week — the send itself.
 */
async function sendWeekResults(
  supabase: Supabase,
  payload: WeekResultsPayload,
): Promise<Record<string, unknown>> {
  const plan = await weekResultsPlan(supabase, payload);
  if (!plan.ranked.length) return { sent: 0, note: "no cohort at that close time" };

  // The windows must actually be shut. A job armed at the wrong date must
  // never email "final" numbers while voting is still open.
  if (!plan.closed) {
    throw new Error("cohort has not closed yet, refusing to send finals early");
  }

  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) {
      skipped.push(letter.stageName);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind: "results",
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    // The same pacing every other send uses, for the same rate limit.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return {
    sent,
    failed,
    skipped,
    field: plan.ranked.length,
    tie_for_first: plan.winner === null,
    winner: plan.winner,
  };
}

// ------------------------------------------- the week's voting-open letters

export type WeekVotingOpenPayload = {
  /** The Wednesday the week is keyed on, YYYY-MM-DD venue time. */
  week_of: string;
};

export type WeekVotingOpenPlan = {
  /** The window this letter announces, read from the week's own row. */
  week: { label: string; opensAt: string; closesAt: string } | null;
  letters: OpenLetter[];
  /** True once the window has actually started. */
  open: boolean;
  /** Competitors in the week with no address on file. */
  missing: string[];
};

/**
 * Who gets the voting-is-open letter, and what each of them gets.
 *
 * The cohort is defined by the window, not by a list of names captured when
 * the job was armed: every active competitor whose `voting_opens_at` matches
 * this week's. A DJ drawn on the Thursday after the job was created is
 * therefore included, and one who is pulled from the week is not — which is
 * the behavior the two-night format needs, because the field is not final
 * until the second night has finished.
 */
export async function weekVotingOpenPlan(
  supabase: Supabase,
  payload: WeekVotingOpenPayload,
): Promise<WeekVotingOpenPlan> {
  const { data: weekRow } = await supabase
    .from("competition_weeks")
    .select("label, round_number, voting_opens_at, voting_closes_at")
    .eq("week_of", payload.week_of)
    .maybeSingle();

  if (!weekRow?.voting_opens_at || !weekRow.voting_closes_at) {
    return { week: null, letters: [], open: false, missing: [] };
  }

  const week = {
    label:
      (weekRow.label as string | null) ??
      `Week ${weekRow.round_number ?? ""}`.trim(),
    opensAt: weekRow.voting_opens_at as string,
    closesAt: weekRow.voting_closes_at as string,
  };

  const { data: djs } = await supabase
    .from("djs")
    .select("stage_name, slug, booking_email, photo_url, press_photo_url, id")
    .eq("status", "active")
    .eq("voting_opens_at", week.opensAt)
    .order("stage_name");

  const letters = (djs ?? []).map((dj) =>
    openLetter(
      {
        stageName: dj.stage_name as string,
        slug: dj.slug as string,
        email: (dj.booking_email as string | null) ?? null,
        // The same precedence the site uses — the venue's watermarked shot
        // first, their own upload second — filtered down to what an inbox can
        // actually draw.
        photoUrl: mailablePhoto(
          djPhoto({
            id: dj.id as string,
            stage_name: dj.stage_name as string,
            slug: dj.slug as string,
            photo_url: dj.photo_url as string | null,
            press_photo_url: dj.press_photo_url as string | null,
          }),
        ),
      },
      week,
    ),
  );

  return {
    week,
    letters,
    open: new Date(week.opensAt).getTime() <= Date.now(),
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
  };
}

async function sendWeekVotingOpen(
  supabase: Supabase,
  payload: WeekVotingOpenPayload,
): Promise<Record<string, unknown>> {
  const plan = await weekVotingOpenPlan(supabase, payload);
  if (!plan.week) throw new Error(`no week row for ${payload.week_of}`);
  if (!plan.letters.length) return { sent: 0, note: "nobody active in that week" };

  /*
   * Never early.
   *
   * The whole message is "voting is open"; sent a minute before the window
   * starts it sends sixteen people to a page that refuses their friends'
   * votes, and the first thing anybody does with this email is test it.
   */
  if (!plan.open) {
    throw new Error("the window has not opened yet, refusing to announce it early");
  }

  let sent = 0;
  const failed: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) continue;

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind: "voting_open",
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    // The same pacing every other send uses, for the same rate limit.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, failed, skipped: plan.missing, field: plan.letters.length };
}

// ------------------------------------------- the week's last-call letters

export type WeekFinalHoursPayload = {
  /** The Wednesday the week is keyed on, YYYY-MM-DD venue time. */
  week_of: string;
};

export type WeekFinalHoursPlan = {
  week: { label: string; opensAt: string; closesAt: string } | null;
  letters: FinalHoursLetter[];
  /** Hours remaining as of right now, which is what the letters would say. */
  hours: number;
  /** True once the window has shut — after which this letter is nonsense. */
  over: boolean;
  missing: string[];
};

/**
 * What the last-call letters would say if they went out this second.
 *
 * Standings are read live, exactly as the results job reads them, so the
 * position a competitor is told at nine on Sunday evening is the position the
 * board would have given them at nine on Sunday evening. A preview pinned to
 * when the job was armed would be a preview of a different email.
 */
export async function weekFinalHoursPlan(
  supabase: Supabase,
  payload: WeekFinalHoursPayload,
  now: number = Date.now(),
): Promise<WeekFinalHoursPlan> {
  const { data: weekRow } = await supabase
    .from("competition_weeks")
    .select("label, round_number, voting_opens_at, voting_closes_at")
    .eq("week_of", payload.week_of)
    .maybeSingle();

  if (!weekRow?.voting_opens_at || !weekRow.voting_closes_at) {
    return { week: null, letters: [], hours: 0, over: true, missing: [] };
  }

  const week = {
    label:
      (weekRow.label as string | null) ??
      `Week ${weekRow.round_number ?? ""}`.trim(),
    opensAt: weekRow.voting_opens_at as string,
    closesAt: weekRow.voting_closes_at as string,
  };

  const { data: djs } = await supabase
    .from("djs")
    .select("id, stage_name, slug, booking_email, photo_url, press_photo_url")
    .eq("status", "active")
    .eq("voting_opens_at", week.opensAt);

  if (!djs?.length) {
    // The clock is real even when the field is empty. A week armed before its
    // draw night has nobody in it yet, and a preview that reported "0 hours
    // left" for that reads as a broken job rather than an unfilled one.
    return {
      week,
      letters: [],
      hours: hoursLeft(week.closesAt, now),
      over: new Date(week.closesAt).getTime() <= now,
      missing: [],
    };
  }

  const { data: tallies } = await supabase
    .from("vote_tallies")
    .select("dj_id, total_votes");
  const tally = new Map((tallies ?? []).map((t) => [t.dj_id, t.total_votes]));

  // Door votes are part of the score, so they are part of the placing. A
  // position that ignored them would be a different order from the one the
  // results letter announces on Monday.
  const { data: doorRows } = await supabase
    .from("admin_audit")
    .select("detail")
    .eq("action", "door.add");
  const doorVotes = new Map<string, number>();
  for (const r of doorRows ?? []) {
    const d = (r.detail ?? {}) as Record<string, unknown>;
    const id = d.dj_id as string | undefined;
    if (!id) continue;
    doorVotes.set(id, (doorVotes.get(id) ?? 0) + (Number(d.votes_added ?? 0) || 0));
  }

  const rows: StandingRow[] = djs.map((dj) => ({
    stageName: dj.stage_name as string,
    slug: dj.slug as string,
    email: (dj.booking_email as string | null) ?? null,
    votes: Number(tally.get(dj.id) ?? 0),
    doorVotes: doorVotes.get(dj.id as string) ?? 0,
    doorGuests: 0,
    photoUrl: mailablePhoto(
      djPhoto({
        id: dj.id as string,
        stage_name: dj.stage_name as string,
        slug: dj.slug as string,
        photo_url: dj.photo_url as string | null,
        press_photo_url: dj.press_photo_url as string | null,
      }),
    ),
  }));

  const letters = finalHoursLetters(rows, week, now);

  return {
    week,
    letters,
    hours: hoursLeft(week.closesAt, now),
    over: new Date(week.closesAt).getTime() <= now,
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
  };
}

async function sendWeekFinalHours(
  supabase: Supabase,
  payload: WeekFinalHoursPayload,
): Promise<Record<string, unknown>> {
  const plan = await weekFinalHoursPlan(supabase, payload);
  if (!plan.week) throw new Error(`no week row for ${payload.week_of}`);
  if (!plan.letters.length) return { sent: 0, note: "nobody active in that week" };

  /*
   * Never after the fact.
   *
   * "Twelve hours left" sent once the window has shut is worse than not
   * sending: it tells sixteen people to go and get votes that cannot be cast,
   * minutes before the results letter tells them it is over.
   */
  if (plan.over) {
    throw new Error("voting has already closed, refusing to send a last call");
  }

  let sent = 0;
  const failed: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) continue;

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind: "final_hours",
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return {
    sent,
    failed,
    skipped: plan.missing,
    field: plan.letters.length,
    hours_left: plan.hours,
  };
}

// ------------------------------------- the last call to everyone in the hat

export type LastNightPayload = {
  /** The final lottery night's event id, so the letter reads its real times. */
  event_id: string;
};

export type LastNightPlan = {
  night: LastNight | null;
  letters: HatLetter[];
  /** Entered, never drawn, and we hold no address for them. */
  missing: string[];
  /** True once that night has started — after which the letter is pointless. */
  past: boolean;
};

/**
 * Everyone still in the hat, and the letter each of them would get.
 *
 * The set is "entered, never drawn, not withdrawn or declined", resolved live.
 * Deliberately not the composer's `waiting` group, which also holds anyone
 * whose DJ row exists but is not active — a competitor who played and was
 * eliminated is not in the hat, and telling them Wednesday is their last
 * chance to make the board would be a lie about their own season.
 */
export async function lastNightPlan(
  supabase: Supabase,
  payload: LastNightPayload,
  now: number = Date.now(),
): Promise<LastNightPlan> {
  const { data: event } = await supabase
    .from("events")
    .select("id, label, starts_at, doors_at")
    .eq("id", payload.event_id)
    .maybeSingle();

  if (!event?.starts_at) {
    return { night: null, letters: [], missing: [], past: true };
  }

  // The final, named rather than assumed, so the letter can point at it.
  const { data: finalRow } = await supabase
    .from("events")
    .select("starts_at")
    .eq("kind", "showdown")
    .order("starts_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const t = await getCopy();
  const night: LastNight = {
    startsAt: event.starts_at as string,
    doorsAt: (event.doors_at as string) ?? (event.starts_at as string),
    weekLabel: (event.label as string) ?? "Open Decks",
    finalOn: finalRow?.starts_at ? nightLong(finalRow.starts_at as string) : null,
    // Read from the copy store rather than typed here, so the figures in this
    // letter are the same ones the front page is showing.
    grandPrize: t("hero.prize", {}),
  };

  const { data: signups } = await supabase
    .from("signups")
    .select("stage_name, email, status, dj_id, photo_url");
  const { data: djRows } = await supabase.from("djs").select("id, status");
  const djStatus = new Map((djRows ?? []).map((d) => [d.id as string, d.status as string]));

  const letters: HatLetter[] = [];
  const missing: string[] = [];

  for (const s of signups ?? []) {
    if (s.status === "withdrawn" || s.status === "declined") continue;
    // Anyone who has been put on the board, published or not, has had their
    // draw. Their season is decided somewhere other than Wednesday's hat.
    if (s.dj_id && djStatus.has(s.dj_id as string)) continue;
    if (s.status === "drawn") continue;

    if (!s.email) {
      missing.push((s.stage_name as string) ?? "unnamed");
      continue;
    }

    letters.push(
      hatLetter(
        {
          stageName: (s.stage_name as string) ?? "",
          email: s.email as string,
          photoUrl: mailablePhoto(s.photo_url as string | null),
        },
        night,
      ),
    );
  }

  letters.sort((a, b) => a.stageName.localeCompare(b.stageName));

  return {
    night,
    letters,
    missing,
    past: new Date(night.startsAt).getTime() <= now,
  };
}

async function sendLastNight(
  supabase: Supabase,
  payload: LastNightPayload,
): Promise<Record<string, unknown>> {
  const plan = await lastNightPlan(supabase, payload);
  if (!plan.night) throw new Error(`no event ${payload.event_id}`);
  if (!plan.letters.length) return { sent: 0, note: "nobody left in the hat" };

  /*
   * Never after the night it is about.
   *
   * "Wednesday is your last chance" arriving on Thursday is the worst thing
   * this job could do: it tells sixty-six people they missed something, at the
   * one moment nothing can be done about it.
   */
  if (plan.past) {
    throw new Error("that night has already started, refusing to send a late last call");
  }

  let sent = 0;
  const failed: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) continue;

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
      // Promotional rather than transactional: these people are not on the
      // board, so this is us asking them to come to a show. It carries the
      // one-click unsubscribe every marketing send has to.
      unsubscribeUrl: `https://opendecks.taverndenver.com/unsubscribe?t=${signUnsubscribe(letter.to)}`,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind: "last_night",
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, failed, skipped: plan.missing, field: plan.letters.length };
}

// ---------------------------------------------- the challenger-round letters

export type ChallengerLettersPayload = {
  /**
   * The advancement rule, once the venue has given one.
   *
   * Absent means the letters describe the night and stop, rather than
   * inventing a rule nobody agreed. Stored on the job so a rule decided after
   * the job is armed still reaches the send.
   */
  advancement?: string | null;
};

async function sendChallengerLetters(
  supabase: Supabase,
  payload: ChallengerLettersPayload,
): Promise<Record<string, unknown>> {
  const plan = await challengerPlan(payload.advancement ?? null);

  if (!plan.ready) {
    throw new Error("the calendar is missing rounds, refusing to name dates");
  }

  /*
   * Never twice.
   *
   * This is the one send where a repeat is worse than a miss: a competitor
   * told twice which Wednesday they are on starts wondering which message was
   * the correction. The ledger is the record, so it is the check.
   */
  const { data: already } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", "challenger");
  const sentBefore = new Set(
    (already ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );

  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind: "challenger",
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    // The same pacing every other send uses, for the same rate limit.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return {
    sent,
    failed,
    skipped,
    field: plan.letters.length,
    groups: {
      night1: plan.letters.filter((l) => l.group === "night1").length,
      night2: plan.letters.filter((l) => l.group === "night2").length,
      bracket: plan.letters.filter((l) => l.group === "bracket").length,
    },
  };
}

// ------------------------------------------------ the challenger-night scores

export type ChallengerResultsPayload = {
  /** Which of the two challenger nights, 1 or 2. */
  night: 1 | 2;
};

/**
 * Telling one challenger night's twenty competitors what they scored.
 *
 * A job like every other send, even though a person presses the button rather
 * than a cron: being a job is what puts it in the Sent list beside everything
 * else that has gone out. A send that leaves no row there is a send nobody can
 * confirm happened, which for twenty people's scores is the wrong kind of
 * quiet.
 */
export async function sendChallengerResults(
  supabase: Supabase,
  payload: ChallengerResultsPayload,
): Promise<Record<string, unknown>> {
  refuseOutOfSeason("challenger_results");
  const night = payload.night === 2 ? 2 : 1;
  const plan = await challengerResultsPlan(night);

  if (plan.unscored) throw new Error(`${plan.label} has no scores yet`);

  /*
   * Never ahead of the board.
   *
   * The letter's close is "the full board is on the front page". Sending it
   * while the night is unpublished points twenty people at a page of dashes
   * and hands them numbers nobody else can check.
   */
  if (!plan.published) {
    throw new Error(`${plan.label} is not published, so the board would show dashes`);
  }

  const kind = resultsLedgerKind(night);
  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    // Never twice. A competitor told two different things about one night has
    // no way to know which was the correction.
    if (plan.alreadySent.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    // The same pacing every other send uses, for the same rate limit.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return {
    sent,
    failed,
    skipped,
    field: plan.letters.length,
    night: plan.label,
    winner: plan.letters[0]?.stageName ?? null,
  };
}

// --------------------------------------- the come-and-bring-people reminder

export type ChallengerReminderPayload = {
  /** Which challenger night to remind, 1 or 2. */
  night: 1 | 2;
};

/**
 * A few days out, to the twenty who are playing.
 *
 * Sent rather than published because turnout is the half of the score a
 * competitor can still change, and the board does not chase anybody. Read at
 * fire time from the calendar and the standings, so a moved night or a
 * withdrawn competitor is handled without anybody remembering this job exists.
 */
export type ChallengerReminderPlan = {
  label: string;
  /** The letters as they stand right now, one per competitor. */
  letters: ReminderLetter[];
  /** The night has already started, so this must not send. */
  past: boolean;
  /** Competitors with no address, who therefore get nothing. */
  missing: string[];
};

/**
 * What this job would send, if it ran right now.
 *
 * The same function the send calls, so the preview page and the 12:00 send
 * cannot disagree. Read live: a competitor withdrawn on Monday should vanish
 * from this page on Monday.
 */
export async function challengerReminderPlan(
  supabase: Supabase,
  payload: ChallengerReminderPayload,
): Promise<ChallengerReminderPlan> {
  const night = payload.night === 2 ? 2 : 1;
  const label = night === 2 ? "Challenger Week 2" : "Challenger Week 1";

  const { data: event } = await supabase
    .from("events")
    .select("starts_at, doors_at")
    .eq("label", label)
    .maybeSingle();

  if (!event?.starts_at) throw new Error(`no ${label} on the calendar`);

  const plan = await challengerPlan();
  const field = plan.assigned.filter(
    (a) => a.group === (night === 2 ? "night2" : "night1"),
  );
  if (field.length === 0) throw new Error(`no field for ${label}`);

  const doorsAt = (event.doors_at as string) ?? (event.starts_at as string);
  const letters = reminderLetters(
    field
      .map((f) => ({
        stageName: f.stageName,
        slug: f.slug,
        email: f.email,
        photoUrl: f.photoUrl,
      }))
      .sort((a, b) => a.stageName.localeCompare(b.stageName)),
    {
      label,
      on: nightLong(event.starts_at as string),
      note: shortNote(event.starts_at as string, doorsAt),
      doors: clockTime(doorsAt),
      field: field.length,
    },
  );

  return {
    label,
    letters,
    past: new Date(event.starts_at as string).getTime() <= Date.now(),
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
  };
}

async function sendChallengerReminder(
  supabase: Supabase,
  payload: ChallengerReminderPayload,
): Promise<Record<string, unknown>> {
  const night = payload.night === 2 ? 2 : 1;
  const { label, letters, past } = await challengerReminderPlan(supabase, payload);

  /*
   * Never after the night it is about.
   *
   * "Bring your people on Wednesday" arriving on Thursday is the worst thing
   * this job could do: it asks twenty people for something at the one moment
   * nothing can be done about it.
   */
  if (past) {
    throw new Error(`${label} has already started, refusing to send a late reminder`);
  }

  const kind = `reminder_c${night}`;
  const { data: already } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", kind);
  const sentBefore = new Set(
    (already ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );

  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, failed, skipped, field: letters.length, night: label };
}

/** "SEP 9 · DOORS 8 PM", for the artwork's small line. */
function shortNote(startsAt: string, doorsAt: string): string {
  const day = new Date(startsAt)
    .toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "America/Denver",
    })
    .replace(/,/g, "");
  return `${day} · Doors ${clockTime(doorsAt).replace(":00", "")}`;
}

/** "8:00 PM", venue time. */
function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ------------------------------------------------- the knockout fixture notes

export type KnockoutFixturesPayload = {
  /** Which night to write to, or both when absent. */
  night?: 1 | 2;
};

export type KnockoutFixturesPlan = {
  letters: KnockoutLetter[];
  /** Competitors with no address, who therefore get nothing. */
  missing: string[];
  /** The night a winner plays next, for the letter to name. */
  nextRoundOn: string | null;
  /** Both nights are on the calendar and the bracket built cleanly. */
  ready: boolean;
  problem: string | null;
};

/**
 * One letter per competitor, telling them their own fixture.
 *
 * Built from the same bracket the front page draws, so a letter and the board
 * cannot disagree about who somebody is drawn against. Read at send time: a
 * score corrected on the morning of the send reseeds the bracket, and these
 * letters follow it.
 */
export async function knockoutFixturesPlan(
  supabase: Supabase,
  payload: KnockoutFixturesPayload = {},
): Promise<KnockoutFixturesPlan> {
  const bracket = await knockoutBracket();
  if (!bracket.ready) {
    return {
      letters: [],
      missing: [],
      nextRoundOn: null,
      ready: false,
      problem: bracket.problem ?? "The bracket is not ready.",
    };
  }

  const { data: next } = await supabase
    .from("events")
    .select("starts_at")
    .eq("label", "Knockout Round Three")
    .maybeSingle();
  const nextRoundOn = next?.starts_at ? nightLong(next.starts_at as string) : null;

  /*
   * Addresses, looked up once.
   *
   * The bracket carries no email: it is what the public page renders, and a
   * booking address has no business in a component. Joined back on here by
   * slug, which is the id the bracket does carry.
   */
  const { data: djs } = await supabase
    .from("djs")
    .select("slug, booking_email")
    .eq("status", "active");
  const emailOf = new Map(
    (djs ?? []).map((d) => [d.slug as string, (d.booking_email as string | null) ?? null]),
  );

  const field = bracket.seeds.length;
  const letters: KnockoutLetter[] = [];

  for (const night of bracket.nights) {
    if (payload.night && night.night !== payload.night) continue;
    for (const match of night.matches) {
      const side = (s: typeof match.top) => ({
        stageName: s.stageName,
        slug: s.slug,
        email: emailOf.get(s.slug) ?? null,
        photoUrl: mailablePhoto(s.photoUrl),
        seed: s.seed,
      });
      letters.push(
        ...lettersForMatch(side(match.top), side(match.bottom), {
          on: night.label,
          note: night.when.toUpperCase(),
          doors: doorsOf(night.when),
          callTime: `${CALL_TIME} PM`,
          nextRoundOn,
          field,
        }),
      );
    }
  }

  return {
    letters,
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
    nextRoundOn,
    ready: true,
    problem: null,
  };
}

/** "Sep 16 · Doors 8 PM" carries the time; the card wants it on its own. */
function doorsOf(when: string): string {
  const m = /Doors\s+(.+)$/i.exec(when);
  return m ? m[1]!.trim() : "8 PM";
}

async function sendKnockoutFixtures(
  supabase: Supabase,
  payload: KnockoutFixturesPayload,
): Promise<Record<string, unknown>> {
  const plan = await knockoutFixturesPlan(supabase, payload);
  if (!plan.ready) throw new Error(plan.problem ?? "the bracket is not ready");

  const kind = "knockout_fixture";
  const { data: already } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", kind);
  const sentBefore = new Set(
    (already ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );

  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    /*
     * Never twice.
     *
     * A competitor told two different opponents, or the same one twice, has no
     * way to know which message is the live one. The ledger is the record, so
     * it is the check.
     */
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, failed, skipped, field: plan.letters.length };
}

// ------------------------------------------------- their own photographs back

export type PhotoDeliveryPayload = {
  /** Limit to one challenger night, or both when absent. */
  night?: 1 | 2;
};

export type PhotoDeliveryPlan = {
  letters: (PhotoLetter & {
    /** The clean files, ready to attach. */
    files: { filename: string; content: Buffer }[];
    bytes: number;
  })[];
  /** Competitors with no address, who therefore get nothing. */
  missing: string[];
  /** Photograph rows whose file could not be read out of storage. */
  unreadable: string[];
  totalBytes: number;
};

/**
 * Every challenger competitor's own photographs, read clean out of storage.
 *
 * The venue's shots only, because a competitor's own upload is already theirs.
 * Read at plan time rather than send time so the whole job can be looked at,
 * weighed and counted before a single letter goes.
 */
export async function photoDeliveryPlan(
  supabase: Supabase,
  payload: PhotoDeliveryPayload = {},
): Promise<PhotoDeliveryPlan> {
  const plan = await challengerPlan();
  const groups = payload.night
    ? [payload.night === 2 ? "night2" : "night1"]
    : ["night1", "night2"];

  /*
   * Only the competitors who actually played.
   *
   * A withdrawal or a no-show has no photograph from the night, and sending
   * them a warm note about the shots we took of them would be a letter about
   * an evening they were not at. Their earlier pictures stay on their profile;
   * this send is not the place to reopen it.
   */
  const { data: outRows } = await supabase
    .from("round_scores")
    .select("dj_id")
    .eq("no_show", true);
  const noShows = new Set((outRows ?? []).map((r) => r.dj_id as string));

  const field = plan.assigned
    .filter((a) => groups.includes(a.group))
    .filter((a) => !a.withdrawn && !noShows.has(a.id))
    .sort((a, b) => a.stageName.localeCompare(b.stageName));

  const { data: photos } = await supabase
    .from("dj_photos")
    .select("dj_id, ref, created_at")
    .eq("source", "venue")
    .in("dj_id", field.map((f) => f.id));

  const byDj = new Map<string, { ref: string; created_at: string }[]>();
  for (const p of photos ?? []) {
    const list = byDj.get(p.dj_id as string) ?? [];
    list.push({ ref: p.ref as string, created_at: p.created_at as string });
    byDj.set(p.dj_id as string, list);
  }

  const letters: PhotoDeliveryPlan["letters"] = [];
  const unreadable: string[] = [];
  let totalBytes = 0;

  for (const dj of field) {
    /*
     * The newest one only, which is the shot from their challenger night.
     *
     * Not the whole gallery. The earlier press photograph was taken on their
     * OPEN DECKS night and most of them already have it; what is new, and what
     * this send exists for, is the picture from the night they just played.
     * Sending both would bury it under a photograph they have seen for weeks.
     */
    const rows = (byDj.get(dj.id) ?? [])
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .slice(0, 1);

    const originals: { bytes: Buffer; contentType: string }[] = [];
    for (const row of rows) {
      const file = await readPressOriginal(row.ref);
      if (!file) {
        /* A row pointing at a file that is not there. Named rather than
           silently skipped: it is a broken photograph on their profile too. */
        unreadable.push(`${dj.stageName}: ${row.ref}`);
        continue;
      }
      originals.push(file);
    }

    if (originals.length === 0) continue;

    const files = originals.map((o, i) => ({
      filename: fileName(dj.slug, i, originals.length, o.contentType),
      content: o.bytes,
    }));
    const bytes = files.reduce((n, f) => n + f.content.length, 0);
    totalBytes += bytes;

    letters.push({
      ...photoLetter({
        stageName: dj.stageName,
        slug: dj.slug,
        email: dj.email,
        count: files.length,
        photoUrl: mailablePhoto(dj.photoUrl),
      }),
      files,
      bytes,
    });
  }

  return {
    letters,
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
    unreadable,
    totalBytes,
  };
}

async function sendPhotoDelivery(
  supabase: Supabase,
  payload: PhotoDeliveryPayload,
): Promise<Record<string, unknown>> {
  const plan = await photoDeliveryPlan(supabase, payload);
  if (plan.letters.length === 0) throw new Error("nothing to send");

  const kind = "photo_delivery";
  const { data: already } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", kind);
  const sentBefore = new Set(
    (already ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );

  let sent = 0;
  let filesSent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had theirs`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
      attachments: letter.files,
    });

    if (result.sent) {
      sent += 1;
      filesSent += letter.files.length;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    /* Slower than the other sends. These carry half a megabyte each and the
       provider is doing real work with them, so the pacing is doubled. */
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }

  return { sent, files: filesSent, failed, skipped, unreadable: plan.unreadable };
}

export type KnockoutResultsPayload = {
  /** Which knockout night, 1 or 2. */
  night?: number;
};

/**
 * The night's results, one letter each, four different letters.
 *
 * Four pieces of news come out of one night and the plan decides which each
 * competitor gets. This only walks the list and sends, so the review page and
 * the send can never disagree about who is being told what.
 *
 * Refuses on an unpublished night for the same reason the challenger results
 * do: every one of these letters ends by pointing at the bracket, and sending
 * them early points thirty people at a page that does not yet show what the
 * email just told them.
 */
export async function sendKnockoutResults(
  supabase: Supabase,
  payload: KnockoutResultsPayload,
): Promise<Record<string, unknown>> {
  refuseOutOfSeason("knockout_results");
  const night: KnockoutNightNumber = payload.night === 2 ? 2 : 1;
  const plan = await knockoutResultsPlan(night);

  if (plan.uncalled) throw new Error(`${plan.label} has no called matches yet`);
  if (!plan.published) {
    throw new Error(`${plan.label} is not published, so the bracket would not match`);
  }

  const kind = knockoutLedgerKind(night);
  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of plan.letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    /*
     * Never twice, and the ledger is keyed on the address.
     *
     * Two of these letters contradict each other. Somebody who got "your run
     * ends here" and then a second letter congratulating them has no way to
     * know which one the competition means.
     */
    if (plan.alreadySent.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    // The same pacing every other send uses, for the same rate limit.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return {
    sent,
    failed,
    skipped,
    field: plan.letters.length,
    night: plan.label,
    through: plan.counts.through,
    saved: plan.counts.saved,
    out: plan.counts.out,
    no_show: plan.counts.no_show,
  };
}

export type KnockoutReminderPayload = {
  /** Which knockout night, 1 or 2. */
  night?: number;
};

/**
 * The morning-of reminder for a knockout night.
 *
 * Personal to each competitor: their own opponent, their own match number, and
 * the time they have to be in the building. The fixture letter went out a week
 * earlier and this is the one that arrives while they can still act on it.
 *
 * Refuses to send after the night has started, for the same reason the
 * challenger reminder does. "Be there by 7:30" landing at midnight asks
 * thirty-two people for something at the one moment nothing can be done.
 */
export async function sendKnockoutReminder(
  supabase: Supabase,
  payload: KnockoutReminderPayload,
): Promise<Record<string, unknown>> {
  refuseOutOfSeason("knockout_reminder");
  const night = payload.night === 2 ? 2 : 1;
  const label = night === 2 ? "Knockout Round Two" : "Knockout Round One";

  const [bracket, { data: events }] = await Promise.all([
    knockoutBracket(),
    supabase
      .from("events")
      .select("label, starts_at, doors_at")
      .in("label", [label, "Knockout Round Three"]),
  ]);

  const event = (events ?? []).find((e) => e.label === label);
  const nextRound = (events ?? []).find((e) => e.label === "Knockout Round Three");
  if (!event?.starts_at) throw new Error(`${label} is not on the calendar`);

  if (new Date(event.starts_at as string).getTime() <= Date.now()) {
    throw new Error(`${label} has already started, refusing to send a late reminder`);
  }

  const matches = bracket.nights.find((n) => n.night === night)?.matches ?? [];
  if (matches.length === 0) throw new Error(`no matches on the bracket for ${label}`);

  const ids = matches.flatMap((m) => [m.top.id, m.bottom.id]);
  const { data: djs, error: djError } = await supabase
    .from("djs")
    .select("id, booking_email")
    .in("id", ids);
  if (djError) throw new Error(`could not read the roster: ${djError.message}`);
  const emailOf = new Map(
    (djs ?? []).map((d) => [d.id as string, (d.booking_email as string | null) ?? null]),
  );

  const rows: KnockoutReminderRow[] = matches.flatMap((match) =>
    [
      { dj: match.top, against: match.bottom },
      { dj: match.bottom, against: match.top },
    ].map(({ dj, against }) => {
      const email = emailOf.get(dj.id) ?? null;
      return {
        stageName: dj.stageName,
        slug: dj.slug,
        email: email && email.trim() !== "" ? email : null,
        photoUrl: mailablePhoto(dj.photoUrl),
        opponent: against.stageName,
        matchNumber: match.number,
      };
    }),
  );

  const on = nightLong(event.starts_at as string);
  const doors = event.doors_at
    ? new Date(event.doors_at as string).toLocaleTimeString("en-US", {
        timeZone: "America/Denver",
        hour: "numeric",
        minute: "2-digit",
      })
    : "8:00 PM";

  const letters = knockoutReminderLetters(rows, {
    label,
    on,
    note: `${nightShort(event.starts_at as string).toUpperCase()} · ARRIVE ${CALL_TIME}`,
    doors,
    callTime: CALL_TIME,
    field: rows.length,
    nextRoundOn: nextRound?.starts_at
      ? nightLong(nextRound.starts_at as string)
      : "the next knockout round",
  });

  const kind = `knockout_reminder_${night}`;
  const { data: already } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", kind);
  const sentBefore = new Set(
    (already ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );

  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }

    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });

    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, failed, skipped, field: letters.length, night: label, on };
}


/**
 * Round Three fixtures, one letter to each of the competitors playing.
 *
 * Built from the same draw the front page shows, at the moment it sends, so a
 * letter can never name a different opponent from the bracket. The three
 * with a bye are not in the draw's matches and so get nothing here; they had
 * their own letter.
 */
export async function sendRoundThreeFixtures(
  supabase: Supabase,
  options: { reminder?: boolean } = {},
): Promise<Record<string, unknown>> {
  refuseOutOfSeason("round_three_fixture");
  const round = await roundThree();
  if (!round || round.matches.length === 0) {
    throw new Error(round?.problem ?? "Round Three is not drawn");
  }

  const { data: event } = await supabase
    .from("events")
    .select("starts_at")
    .eq("label", "Knockout Round Three")
    .maybeSingle();
  if (event?.starts_at && new Date(event.starts_at as string).getTime() <= Date.now()) {
    throw new Error("Round Three has already started, refusing to send fixtures late");
  }

  const ids = round.matches.flatMap((m) => [m.top.id, m.bottom.id]);
  const { data: djs, error } = await supabase
    .from("djs")
    .select("id, booking_email")
    .in("id", ids);
  if (error) throw new Error(`could not read the roster: ${error.message}`);
  const emailOf = new Map(
    (djs ?? []).map((d) => [d.id as string, (d.booking_email as string | null)?.trim() || null]),
  );

  const SITE = "https://opendecks.taverndenver.com";
  const letters = roundThreeFixtureLetters(
    round.matches.flatMap((m) =>
      [
        [m.top, m.bottom],
        [m.bottom, m.top],
      ].map(([me, them]) => ({
        stageName: me!.stageName,
        slug: me!.slug,
        email: emailOf.get(me!.id) ?? null,
        photoUrl: me!.photoUrl ? `${SITE}${me!.photoUrl.replace(/@\d+$/, "")}@480` : null,
        opponent: them!.stageName,
        matchNumber: m.number,
      })),
    ),
    {
      on: round.label,
      doors: "8:00 PM",
      callTime: CALL_TIME,
      cutoff: "8:00 PM",
      nextOn: round.nextOn ?? "the next round",
      note: `${round.when.split(" · ")[0]!.toUpperCase()} · ARRIVE ${CALL_TIME}`,
    },
    options,
  );

  // Its own ledger, so having had the fixture never stops the reminder.
  const kind = options.reminder ? "round_three_reminder" : "round_three_fixture";
  const { data: already } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", kind);
  const sentBefore = new Set(
    (already ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );

  let sent = 0;
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }
    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });
    if (result.sent) {
      sent += 1;
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, failed, skipped, field: letters.length, night: round.label };
}

/**
 * The October 21 letters: top six through to the Final Remix, a thank-you to
 * everybody else on the points night.
 *
 * Read from what is published, never from what has only been called, and
 * refused unless the whole field has a published result and exactly six are
 * through: half a night of letters is worse than none. Its own ledger, so a
 * second run sends only to whoever the first one missed.
 */
export async function sendQuarterFinalResults(
  supabase: Supabase,
  options: { reminder?: boolean } = {},
): Promise<Record<string, unknown>> {
  refuseOutOfSeason("quarter_final_results");
  const qf = await quarterFinal();
  const field = qf?.points?.field ?? [];
  const results = qf?.points?.results ?? {};
  if (!qf || field.length === 0) throw new Error("the Quarter-Final field is not set up");
  const unpublished = field.filter((f) => results[f.id]?.advanced == null).map((f) => f.stageName);
  if (unpublished.length) {
    throw new Error(`no published result yet for ${unpublished.join(", ")}`);
  }
  if (qf.finalistIds.length !== 6) {
    throw new Error(`expected six through to the Final Remix, found ${qf.finalistIds.length}`);
  }

  const { data: djs, error } = await supabase
    .from("djs")
    .select("id, booking_email")
    .in("id", field.map((f) => f.id));
  if (error) throw new Error(`could not read the roster: ${error.message}`);
  const emailOf = new Map(
    (djs ?? []).map((d) => [d.id as string, (d.booking_email as string | null)?.trim() || null]),
  );

  const SITE = "https://opendecks.taverndenver.com";
  // The reminder goes to the six only, and never once the night has begun.
  if (options.reminder) {
    const { data: finale } = await supabase
      .from("events")
      .select("starts_at")
      .eq("kind", "showdown")
      .neq("status", "cancelled")
      .maybeSingle();
    if (finale?.starts_at && new Date(finale.starts_at as string).getTime() <= Date.now()) {
      throw new Error("the Final Remix has already started, refusing to send the reminder late");
    }
  }
  const build = options.reminder ? finalRemixReminderLetters : quarterFinalResultLetters;
  const letters = build(
    field.map((f) => ({
      stageName: f.stageName,
      slug: f.slug,
      email: emailOf.get(f.id) ?? null,
      photoUrl: f.photoUrl ? `${SITE}${f.photoUrl.replace(/@\d+$/, "")}@480` : null,
      outcome: qf.finalistIds.includes(f.id) ? ("final" as const) : ("out" as const),
    })),
  );

  // Its own ledger, so having had the results letter never stops the reminder.
  const kind = options.reminder ? "final_remix_reminder" : "quarter_final_results";
  const { data: already } = await supabase.from("email_recipients").select("email").eq("kind", kind);
  const sentBefore = new Set((already ?? []).map((r) => (r.email as string).trim().toLowerCase()));

  let sent = 0;
  const sentTo: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const letter of letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }
    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });
    if (result.sent) {
      sent += 1;
      sentTo.push(`${letter.stageName} (${letter.outcome})`);
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }
    // The same pacing every other send uses, for the same rate limit.
    await new Promise((resolve) => setTimeout(resolve, 550));
  }

  return { sent, sentTo, failed, skipped };
}

/**
 * The thank-you to the six after the Final Remix.
 *
 * Refused until the winner is called and published, so a letter can never
 * name a winner the site does not. Its own ledger, so a re-run never
 * double-sends.
 */
export async function sendFinalRemixThanks(
  supabase: Supabase,
): Promise<Record<string, unknown>> {
  refuseOutOfSeason("final_remix_thanks");
  const final = await finalRemix();
  if (!final || final.field.length === 0) throw new Error("the Final Remix field is not set up");
  const winner = final.field.find((f) => f.id === final.winnerId);
  if (!winner) throw new Error("no published Final Remix winner yet");

  const { data: djs, error } = await supabase
    .from("djs")
    .select("id, booking_email")
    .in("id", final.field.map((f) => f.id));
  if (error) throw new Error(`could not read the roster: ${error.message}`);
  const emailOf = new Map(
    (djs ?? []).map((d) => [d.id as string, (d.booking_email as string | null)?.trim() || null]),
  );

  const SITE = "https://opendecks.taverndenver.com";
  const letters = finalRemixThankYouLetters(
    final.field.map((f) => ({
      stageName: f.stageName,
      slug: f.slug,
      email: emailOf.get(f.id) ?? null,
      photoUrl: f.photoUrl ? `${SITE}${f.photoUrl.replace(/@\d+$/, "")}@480` : null,
      outcome: "final" as const,
    })),
    winner.stageName,
  );

  const kind = "final_remix_thanks";
  const { data: already } = await supabase.from("email_recipients").select("email").eq("kind", kind);
  const sentBefore = new Set((already ?? []).map((r) => (r.email as string).trim().toLowerCase()));

  let sent = 0;
  const sentTo: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];
  for (const letter of letters) {
    if (!letter.to) {
      skipped.push(`${letter.stageName}: no address`);
      continue;
    }
    if (sentBefore.has(letter.to.trim().toLowerCase())) {
      skipped.push(`${letter.stageName}: already had one`);
      continue;
    }
    const result = await sendCampaignEmail({
      to: letter.to,
      subject: letter.subject,
      preheader: letter.preheader,
      paragraphs: letter.paragraphs,
      cta: letter.cta,
      banner: letter.banner,
      photo: letter.photo,
    });
    if (result.sent) {
      sent += 1;
      sentTo.push(letter.stageName);
      try {
        await supabase.from("email_recipients").insert({
          email: letter.to.trim().toLowerCase(),
          kind,
          subject: letter.subject,
        });
      } catch {
        // The letter is already gone; a missing ledger row is not a failure.
      }
    } else {
      failed.push(`${letter.stageName}: ${result.error ?? "unknown"}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 550));
  }
  return { sent, sentTo, failed, skipped, winner: winner.stageName };
}
