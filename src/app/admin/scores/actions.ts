"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Entering a night's scores.
 *
 * Saved per competitor rather than as one form for the whole night: scores
 * arrive one DJ at a time while the night is running, and a single save button
 * over twenty rows means either waiting until the end or overwriting somebody
 * else's entry halfway through.
 *
 * Blank is preserved as blank. An empty box is "not scored yet", which is a
 * different thing from a zero, and coercing one into the other is how a
 * competitor ends up publicly credited with nothing.
 */

/**
 * The column Postgres is complaining about, when that is the problem.
 *
 * A schema-cache error names the column it could not find, and that is the
 * only part of it anybody can act on.
 */
function missingColumn(message: string): string | null {
  const m = /could not find the '([^']+)' column/i.exec(message);
  return m ? m[1]! : null;
}

/** "" to null, "0" to 0, anything not a number to null. */
function num(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export type ScoreResult = { ok: boolean; message: string } | null;

export async function saveScore(
  _prev: ScoreResult,
  form: FormData,
): Promise<ScoreResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const djId = String(form.get("dj_id") ?? "");
  if (!eventId || !djId) return { ok: false, message: "Missing the night or the DJ." };

  const row = {
    event_id: eventId,
    dj_id: djId,
    judge_1: num(form.get("judge_1")),
    judge_2: num(form.get("judge_2")),
    judge_3: num(form.get("judge_3")),
    crowd: num(form.get("crowd")),
    guests: num(form.get("guests")),
    notes: String(form.get("notes") ?? "").trim() || null,
    updated_at: new Date().toISOString(),
    updated_by: admin.email ?? "unknown",
  };

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from("round_scores")
    .upsert(row, { onConflict: "event_id,dj_id" });

  if (error) {
    return {
      ok: false,
      /*
       * Name the column, not a migration number.
       *
       * This said "has migration 0024 been run?" for every failure, including
       * one caused by a column added in 0027 — so the person reading it went
       * and checked the wrong thing. The database already says which column is
       * missing; repeating that is more use than a number nobody has memorised.
       */
      message: missingColumn(error.message)
        ? `Not saved: the "${missingColumn(error.message)}" column does not exist yet. Run the latest migration and press save again — your numbers are still on screen.`
        : `Not saved: ${error.message}`,
    };
  }

  await recordAudit("score.save", { ...row }, admin);
  revalidatePath("/admin/scores");
  return { ok: true, message: "Saved." };
}

/**
 * Publishing a night.
 *
 * One switch for the whole night rather than per competitor. Scores go up
 * together or not at all: a board showing four of twenty competitors reads as
 * a result, and the four at the top of a half-entered list have not won
 * anything.
 */
export async function publishNight(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const eventId = String(form.get("event_id") ?? "");
  const publish = String(form.get("publish") ?? "") === "yes";
  if (!eventId) return;

  const supabase = createSupabaseAdminClient();
  await supabase
    .from("round_scores")
    .update({
      published_at: publish ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
      updated_by: admin.email ?? "unknown",
    })
    .eq("event_id", eventId);

  await recordAudit("score.publish", { event_id: eventId, publish }, admin);
  revalidatePath("/admin/scores");
  revalidatePath("/djs");
}

/**
 * Marking a competitor as arrived, or not.
 *
 * A toggle rather than a one-way button. The commonest thing that goes wrong
 * at a door is the wrong name being tapped, and a check-in that cannot be
 * undone means the fix is a phone call to whoever has the laptop.
 *
 * Upserted onto the same row the scores land on, so a competitor checked in at
 * the door and scored an hour later is one record for the night rather than
 * two that have to agree.
 */
export async function toggleArrival(
  _prev: ScoreResult,
  form: FormData,
): Promise<ScoreResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const djId = String(form.get("dj_id") ?? "");
  const here = String(form.get("here") ?? "") === "yes";
  if (!eventId || !djId) return { ok: false, message: "Missing the night or the DJ." };

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("round_scores").upsert(
    {
      event_id: eventId,
      dj_id: djId,
      arrived_at: here ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
      updated_by: admin.email ?? "unknown",
    },
    { onConflict: "event_id,dj_id" },
  );

  if (error) {
    if (missingColumn(error.message)) {
      return {
        ok: false,
        message: `The "${missingColumn(error.message)}" column does not exist yet. Run the latest migration.`,
      };
    }
    return { ok: false, message: `Didn't save: ${error.message}` };
  }

  await recordAudit(
    "round.checkin",
    { event_id: eventId, dj_id: djId, here },
    admin,
  );

  revalidatePath("/admin/checkin");
  revalidatePath("/admin/scores");
  return { ok: true, message: here ? "Here" : "Not here" };
}


/**
 * On the bill and not in the building.
 *
 * Kept apart from the score fields on purpose: a no-show is not a zero. Zero
 * is a mark a judge gave; this is a competitor who was never scored at all,
 * and the board draws them differently for exactly that reason. Reversible in
 * one press, because "he just walked in" is the normal way this goes wrong.
 */
export async function toggleNoShow(
  _prev: ScoreResult,
  form: FormData,
): Promise<ScoreResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(form.get("event_id") ?? "");
  const djId = String(form.get("dj_id") ?? "");
  const noShow = String(form.get("no_show") ?? "") === "yes";
  if (!eventId || !djId) return { ok: false, message: "Missing the night or the DJ." };

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("round_scores").upsert(
    {
      event_id: eventId,
      dj_id: djId,
      no_show: noShow,
      updated_at: new Date().toISOString(),
      updated_by: admin.email ?? "unknown",
    },
    { onConflict: "event_id,dj_id" },
  );

  if (error) {
    if (missingColumn(error.message)) {
      return {
        ok: false,
        message: `The "${missingColumn(error.message)}" column does not exist yet. Run the latest migration.`,
      };
    }
    return { ok: false, message: `Didn't save: ${error.message}` };
  }

  await recordAudit(
    "score.save",
    { event_id: eventId, dj_id: djId, no_show: noShow },
    admin,
  );

  revalidatePath("/admin/scores");
  revalidatePath("/");
  return { ok: true, message: noShow ? "Marked a no-show" : "Back on the bill" };
}
