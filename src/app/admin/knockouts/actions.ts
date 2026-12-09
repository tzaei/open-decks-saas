"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type MatchResult = { ok: boolean; message: string } | null;

/**
 * Running a head to head match from the booth.
 *
 * Two things happen here and they are deliberately separate calls. Scores are
 * typed as each competitor comes off, one row at a time, the same way the
 * challenger sheet worked. The result is a second, explicit decision: somebody
 * presses a name.
 *
 * They are separate because they are not the same judgement. A total is
 * arithmetic and can be corrected; who went through is a call made in the room
 * and announced out loud, and inferring it from whichever number happened to
 * be larger would mean a typo could quietly eliminate the wrong person.
 */

/** A column the migration has not been run for yet, named plainly. */
function missingColumn(message: string | undefined): string | null {
  const m = /column "?([a-z_]+)"? .*does not exist|Could not find the '([a-z_]+)' column/i.exec(
    message ?? "",
  );
  return m ? (m[1] ?? m[2] ?? null) : null;
}

export async function saveMatchScore(
  _prev: MatchResult,
  form: FormData,
): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const djId = String(form.get("dj_id") ?? "");
  if (!eventId || !djId) return { ok: false, message: "Missing the night or the DJ." };

  /** Blank clears the number rather than storing a zero somebody never gave. */
  const num = (name: string) => {
    const raw = String(form.get(name) ?? "").trim();
    if (raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };

  /*
   * Only the boxes this card actually has. The Semi-Final's card has five
   * judges and no crowd box; writing a field the form never sent would blank
   * a number somebody else entered.
   */
  const marks = Object.fromEntries(
    (["judge_1", "judge_2", "judge_3", "judge_4", "judge_5", "crowd"] as const)
      .filter((f) => form.has(f))
      .map((f) => [f, num(f)]),
  );
  // A judge scores out of 30. Anything above it is a typo, not a score.
  const over = (["judge_1", "judge_2", "judge_3", "judge_4", "judge_5"] as const).find(
    (f) => typeof marks[f] === "number" && (marks[f] as number) > 30,
  );
  if (over) {
    return { ok: false, message: `Judge ${over.slice(-1)} is over 30. Each judge scores out of 30` };
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("round_scores").upsert(
    {
      event_id: eventId,
      dj_id: djId,
      ...marks,
      updated_at: new Date().toISOString(),
      updated_by: admin.email ?? "unknown",
    },
    { onConflict: "event_id,dj_id" },
  );

  if (error) {
    const column = missingColumn(error.message);
    if (column) {
      return { ok: false, message: `The "${column}" column does not exist yet. Run the latest migration.` };
    }
    return { ok: false, message: `Didn't save: ${error.message}` };
  }

  await recordAudit("score.save", { event_id: eventId, dj_id: djId, round: "knockout" }, admin);
  revalidatePath("/admin/knockouts");
  return { ok: true, message: "Saved" };
}

/**
 * Calling the match.
 *
 * One press writes both sides: the winner goes through and the other is out,
 * in a single statement, because a match with two winners or two losers is not
 * a state this competition can be in. Pressing the same name again clears the
 * result rather than doing nothing, so a wrong call is undone the same way it
 * was made.
 */
export async function callMatch(
  _prev: MatchResult,
  form: FormData,
): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const winnerId = String(form.get("winner_id") ?? "");
  const loserId = String(form.get("loser_id") ?? "");
  const clear = String(form.get("clear") ?? "") === "yes";
  if (!eventId || !winnerId || !loserId) {
    return { ok: false, message: "Missing the night or one of the competitors." };
  }

  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("round_scores").upsert(
    [
      {
        event_id: eventId,
        dj_id: winnerId,
        advanced: clear ? null : true,
        updated_at: now,
        updated_by: admin.email ?? "unknown",
      },
      {
        event_id: eventId,
        dj_id: loserId,
        advanced: clear ? null : false,
        updated_at: now,
        updated_by: admin.email ?? "unknown",
      },
    ],
    { onConflict: "event_id,dj_id" },
  );

  if (error) {
    const column = missingColumn(error.message);
    if (column) {
      return { ok: false, message: `The "${column}" column does not exist yet. Run the latest migration.` };
    }
    return { ok: false, message: `Didn't save: ${error.message}` };
  }

  await recordAudit(
    "score.publish",
    { event_id: eventId, winner: winnerId, loser: loserId, cleared: clear },
    admin,
  );

  revalidatePath("/admin/knockouts");
  revalidatePath("/");
  return { ok: true, message: clear ? "Result cleared" : "Result called" };
}

/**
 * Putting a match on the public bracket.
 *
 * Kept apart from saving, because the booth and the room run on different
 * clocks. Numbers get typed the moment a DJ walks off, often while the next
 * one is still setting up, and a judge may still be arguing about the crowd
 * mark. None of that belongs on the front page yet.
 *
 * So a score is saved privately and stays private until somebody presses this.
 * A competitor refreshing the bracket between sets sees nothing half-finished,
 * and staff can fix a typo without anybody having watched it change.
 *
 * Both sides of the match go live together. Half a result is worse than none.
 */
export async function publishMatch(
  _prev: MatchResult,
  form: FormData,
): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const djIds = String(form.get("dj_ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const live = String(form.get("live") ?? "") === "yes";
  if (!eventId || djIds.length === 0) {
    return { ok: false, message: "Missing the night or the competitors." };
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("round_scores")
    .update({
      published_at: live ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
      updated_by: admin.email ?? "unknown",
    })
    .eq("event_id", eventId)
    .in("dj_id", djIds);

  if (error) return { ok: false, message: `Didn't publish: ${error.message}` };

  await recordAudit(
    "score.publish",
    { event_id: eventId, dj_ids: djIds, live, scope: "match" },
    admin,
  );

  revalidatePath("/admin/knockouts");
  revalidatePath("/");
  return { ok: true, message: live ? "Live on the site" : "Taken down" };
}

/**
 * The whole night at once, for the end of the evening.
 *
 * Only rows that have something in them. A night where four matches have been
 * played and twelve have not should put four results on the board, not twelve
 * empty ones, and a competitor who has not been on yet should never appear
 * with a published nothing beside their name.
 */
export async function publishAllMatches(
  _prev: MatchResult,
  form: FormData,
): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  if (!eventId) return { ok: false, message: "Missing the night." };

  const supabase = createSupabaseAdminClient();
  const { data: rows, error: readError } = await supabase
    .from("round_scores")
    .select("dj_id, judge_1, judge_2, judge_3, judge_4, judge_5, crowd, advanced")
    .eq("event_id", eventId);
  if (readError) return { ok: false, message: `Couldn't read the night: ${readError.message}` };

  const worth = (rows ?? []).filter(
    (r) =>
      r.advanced !== null ||
      [r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5, r.crowd].some((n) => n !== null),
  );
  if (worth.length === 0) {
    return { ok: false, message: "Nothing entered yet, so nothing to publish." };
  }

  const { error } = await supabase
    .from("round_scores")
    .update({
      published_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      updated_by: admin.email ?? "unknown",
    })
    .eq("event_id", eventId)
    .in("dj_id", worth.map((r) => r.dj_id as string));

  if (error) return { ok: false, message: `Didn't publish: ${error.message}` };

  await recordAudit(
    "score.publish",
    { event_id: eventId, count: worth.length, scope: "night" },
    admin,
  );

  revalidatePath("/admin/knockouts");
  revalidatePath("/");
  return { ok: true, message: `${worth.length} competitors are live on the site` };
}

/**
 * Marking a competitor as a survivor set, or taking the mark off.
 *
 * Saved the moment the box is ticked, the same way every score row saves on
 * its own, so two people at the booth can work it at once and nothing is lost
 * to a tab left open. Private until the section is published.
 *
 * Unticking a save that is already public takes it off the site straight away.
 * A published save the panel has changed its mind about is worse left up than
 * briefly missing.
 */
export async function setSaved(input: {
  eventId: string;
  djId: string;
  saved: boolean;
}): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };
  if (!input.eventId || !input.djId) {
    return { ok: false, message: "Missing the night or the DJ." };
  }

  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("round_scores").upsert(
    {
      event_id: input.eventId,
      dj_id: input.djId,
      saved: input.saved,
      // Unsaving clears the publish stamp, so re-saving later needs a fresh
      // publish rather than silently reappearing on the board.
      ...(input.saved ? {} : { saved_published_at: null }),
      updated_at: now,
      updated_by: admin.email ?? "unknown",
    },
    { onConflict: "event_id,dj_id" },
  );

  if (error) {
    const column = missingColumn(error.message);
    if (column) {
      return { ok: false, message: `The "${column}" column does not exist yet. Run the latest migration.` };
    }
    return { ok: false, message: `Didn't save: ${error.message}` };
  }

  await recordAudit(
    "score.save",
    { event_id: input.eventId, dj_id: input.djId, saved: input.saved, scope: "survivor" },
    admin,
  );

  revalidatePath("/admin/knockouts");
  revalidatePath("/");
  return { ok: true, message: input.saved ? "Saved" : "Removed" };
}

/**
 * Putting the night's survivor sets on the public board, or taking them down.
 *
 * One press for the whole section, because it is one announcement. The board
 * still only shows a save whose own match result is published as well, so
 * publishing this ahead of the results cannot give a result away.
 */
export async function publishSaves(
  _prev: MatchResult,
  form: FormData,
): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const live = String(form.get("live") ?? "") === "yes";
  if (!eventId) return { ok: false, message: "Missing the night." };

  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("round_scores")
    .update({
      saved_published_at: live ? now : null,
      updated_at: now,
      updated_by: admin.email ?? "unknown",
    })
    .eq("event_id", eventId)
    .eq("saved", true)
    .select("dj_id");

  if (error) return { ok: false, message: `Didn't publish: ${error.message}` };

  await recordAudit(
    "score.publish",
    { event_id: eventId, count: data?.length ?? 0, live, scope: "survivors" },
    admin,
  );

  revalidatePath("/admin/knockouts");
  revalidatePath("/");
  const n = data?.length ?? 0;
  return {
    ok: true,
    message: live
      ? `${n} survivor set${n === 1 ? "" : "s"} live on the site`
      : "Survivor sets taken down",
  };
}

/**
 * Calling an October 21 stage on points: the play-off's one place, or the
 * points night's top six. Everybody else in that stage is out. No saves.
 *
 * Refuses while somebody in the stage has no score, or when the totals tie
 * across the line; both are for a person to decide, not for the arithmetic.
 * Pressing it again with `clear` takes the call off. Publishing is still the
 * publish button.
 */
export async function callOnPoints(
  _prev: MatchResult,
  form: FormData,
): Promise<MatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const { finalRemix, quarterFinal, QF_PLACES } = await import("@/lib/later-rounds-data");
  const { topCut } = await import("@/lib/semi-final");

  const raw = String(form.get("stage") ?? "");
  const stageName = raw === "playoff" ? "playoff" : raw === "final" ? "final" : "points";
  const clear = String(form.get("clear") ?? "") === "yes";
  // The Final Remix is one more points stage: the six, one place.
  const stage =
    stageName === "final"
      ? await finalRemix()
      : await quarterFinal().then((qf) => (stageName === "playoff" ? qf?.playoff : qf?.points));
  if (!stage || stage.field.length === 0) {
    return { ok: false, message: "That part of the night isn't set up yet." };
  }
  const places = stageName === "points" ? QF_PLACES : 1;

  const supabase = createSupabaseAdminClient();
  const { data: rows, error: readError } = await supabase
    .from("round_scores")
    .select("dj_id, judge_1, judge_2, judge_3, judge_4, judge_5, crowd")
    .eq("event_id", stage.eventId);
  if (readError) return { ok: false, message: `Couldn't read the scores: ${readError.message}` };
  const byDj = new Map((rows ?? []).map((r) => [r.dj_id as string, r]));

  let through = new Set<string>();
  if (!clear) {
    const cut = topCut(
      stage.field.map((s) => {
        const r = byDj.get(s.id);
        const marks = r
          ? ([r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5, r.crowd] as (number | null)[])
          : [];
        return {
          id: s.id,
          stageName: s.stageName,
          total: marks.some((m) => m !== null) ? marks.reduce((t: number, m) => t + (m ?? 0), 0) : null,
          // Everybody in the stage has to be scored, including a no-show (enter zeros).
          arrived: true,
        };
      }),
      places,
    );
    if (cut.problem) return { ok: false, message: cut.problem };
    through = new Set(cut.through);
  }

  const now = new Date().toISOString();
  const { error } = await supabase.from("round_scores").upsert(
    stage.field.map((s) => ({
      event_id: stage.eventId,
      dj_id: s.id,
      advanced: clear ? null : through.has(s.id),
      updated_at: now,
      updated_by: admin.email ?? "unknown",
    })),
    { onConflict: "event_id,dj_id" },
  );
  if (error) return { ok: false, message: `Didn't save: ${error.message}` };

  await recordAudit(
    "score.publish",
    { event_id: stage.eventId, scope: `${stageName}_top_${places}`, cleared: clear, through: [...through] },
    admin,
  );
  revalidatePath("/admin/knockouts");
  revalidatePath("/");
  return {
    ok: true,
    message: clear
      ? "Call cleared"
      : stageName === "final"
        ? "Winner called. Publish to put it on the site."
        : stageName === "playoff"
          ? "Play-off winner called. Publish to put it on the site."
          : `Top ${places} called. Publish to put it on the site.`,
  };
}
