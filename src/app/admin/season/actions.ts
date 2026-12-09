"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { STANDARD_FORMAT, changedScoringRules, isOneNightRound, validateRound } from "@/lib/rounds";
import {
  ROUNDS_OFF_MESSAGE,
  getSeasonRound,
  isMissingSchema,
  listRounds,
  roundColumns,
  roundsWithScores,
} from "@/lib/rounds-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Season setup: the rounds of this season.
 *
 * Anyone in the admin can read the format; changing it needs a superadmin,
 * because it decides who goes through.
 */

export type SeasonResult = { ok: boolean; message: string } | null;

const SIGNED_OUT: SeasonResult = {
  ok: false,
  message: "Changing the season's rounds needs an owner (superadmin) account.",
};

function friendly(error: { code?: string; message?: string }, what: string): SeasonResult {
  if (isMissingSchema(error)) return { ok: false, message: ROUNDS_OFF_MESSAGE };
  // Refusals from the database's own checks (migration 0038) are written for staff.
  if (error.code === "P0001" || error.code === "23514") return { ok: false, message: error.message ?? `Couldn't ${what}.` };
  return { ok: false, message: `Couldn't ${what}: ${error.message}` };
}

const NOT_THIS_SEASON: SeasonResult = {
  ok: false,
  message: `That round isn't one of Season ${CURRENT_SEASON}'s. Reload the page.`,
};

function refresh() {
  revalidatePath("/admin/season");
  revalidatePath("/admin/events");
  revalidatePath("/admin/tonight");
  revalidatePath("/admin/voting");
  revalidatePath("/admin");
}

/** Add a round (no id) or edit one (with id). */
export async function saveRound(_prev: SeasonResult, form: FormData): Promise<SeasonResult> {
  const admin = await getSuperadminUser();
  if (!admin) return SIGNED_OUT;

  const raw: Record<string, string> = {};
  for (const [k, v] of form.entries()) raw[k] = String(v);
  // Season 2 on: a scored round or the final is judges only (votes worth 0).
  const checked = validateRound(raw, CURRENT_SEASON);
  if (!checked.ok) return { ok: false, message: checked.message };

  const supabase = createSupabaseAdminClient();
  const id = (raw.id ?? "").trim();
  let columns = roundColumns(checked.value);

  if (id) {
    // Only this season's rounds, by id and season both.
    const before = await getSeasonRound(id, CURRENT_SEASON);
    if (!before) return NOT_THIS_SEASON;
    // Draw nights share one round; a scored round or final is one night's.
    // So a round several draw nights use can't become one (the database
    // refuses too, in season_rounds_rules_lock).
    if (!isOneNightRound(before.kind) && isOneNightRound(checked.value.kind)) {
      const { data: using, error: usingError } = await supabase.from("events").select("label").eq("round_id", id);
      if (usingError) return friendly(usingError, "check that round");
      if ((using?.length ?? 0) > 1) {
        return {
          ok: false,
          message: `${using!.length} nights use this round (${using!.map((e) => e.label).join(", ")}). A scored round or final is for one night: add a new round for it instead.`,
        };
      }
    }
    let locked: boolean;
    try {
      locked = (await roundsWithScores([id])).has(id);
    } catch (e) {
      return { ok: false, message: `Couldn't check that round: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (locked) {
      // The rules are locked, so a round that was played with votes keeps
      // them: only its name and note can change now.
      checked.value.votePointsMax = before.votePointsMax;
      columns = roundColumns(checked.value);
      const changed = changedScoringRules(before, checked.value);
      if (changed.length > 0) {
        return {
          ok: false,
          message: `A night using this round already has scores, so its scoring rules are locked (you changed: ${changed.join(", ")}). You can still change the name and the note. For different rules, add a new round.`,
        };
      }
    }
    const { data, error } = await supabase
      .from("season_rounds")
      .update(columns)
      .eq("id", id)
      .eq("season", CURRENT_SEASON)
      .select("id");
    if (error) return friendly(error, "save that round");
    if (!data?.length) return NOT_THIS_SEASON;
    await recordAudit("round.update", { id, ...columns }, admin);
    refresh();
    return { ok: true, message: `Saved “${checked.value.name}”.` };
  }

  const existing = await listRounds(CURRENT_SEASON);
  if (!existing.ready) return { ok: false, message: existing.error };
  const position = Math.max(0, ...existing.rounds.map((r) => r.position)) + 1;
  const { error } = await supabase
    .from("season_rounds")
    .insert({ ...columns, season: CURRENT_SEASON, position });
  if (error) return friendly(error, "add that round");
  await recordAudit("round.create", { season: CURRENT_SEASON, position, ...columns }, admin);
  refresh();
  return { ok: true, message: `Added “${checked.value.name}”.` };
}

/** Swap a round with its neighbour. */
export async function moveRound(_prev: SeasonResult, form: FormData): Promise<SeasonResult> {
  const admin = await getSuperadminUser();
  if (!admin) return SIGNED_OUT;
  const id = String(form.get("id") ?? "");
  const dir = String(form.get("dir") ?? "") === "up" ? -1 : 1;

  const list = await listRounds(CURRENT_SEASON);
  if (!list.ready) return { ok: false, message: list.error };
  const i = list.rounds.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.rounds.length) return { ok: false, message: "It can't move any further." };

  // Renumber the whole list 1..n with the two swapped, so positions stay tidy
  // even if an earlier edit left gaps or duplicates.
  const order = list.rounds.slice();
  [order[i], order[j]] = [order[j]!, order[i]!];
  const supabase = createSupabaseAdminClient();
  for (let k = 0; k < order.length; k++) {
    if (order[k]!.position === k + 1) continue;
    const { error } = await supabase
      .from("season_rounds")
      .update({ position: k + 1 })
      .eq("id", order[k]!.id)
      .eq("season", CURRENT_SEASON);
    if (error) return friendly(error, "move that round");
  }
  await recordAudit("round.move", { id, dir: dir < 0 ? "up" : "down" }, admin);
  refresh();
  return { ok: true, message: "Moved." };
}

/** Delete a round, but never one a night on the calendar is using. */
export async function deleteRound(_prev: SeasonResult, form: FormData): Promise<SeasonResult> {
  const admin = await getSuperadminUser();
  if (!admin) return SIGNED_OUT;
  const id = String(form.get("id") ?? "");
  if (!id) return { ok: false, message: "That round is missing its id." };

  const supabase = createSupabaseAdminClient();
  if (!(await getSeasonRound(id, CURRENT_SEASON))) return NOT_THIS_SEASON;
  const { data: using, error: checkError } = await supabase
    .from("events")
    .select("label")
    .eq("round_id", id)
    .limit(5);
  if (checkError) return friendly(checkError, "check that round");
  if (using && using.length > 0) {
    return {
      ok: false,
      message: `Nights still use this round (${using.map((e) => e.label).join(", ")}). Change their round in the Calendar first.`,
    };
  }
  const { error } = await supabase.from("season_rounds").delete().eq("id", id).eq("season", CURRENT_SEASON);
  if (error) return friendly(error, "delete that round");
  await recordAudit("round.delete", { id }, admin);
  refresh();
  return { ok: true, message: "Deleted." };
}

/**
 * One press: the season's format (Open Decks nights, the Quarter Finals and Semi Finals,
 * The Final Remix), only on an empty season. The check and the
 * insert happen together in the database (seed_season_rounds, migration
 * 0038), so a double press or two owners at once can't add it twice.
 */
export async function startStandardFormat(): Promise<SeasonResult> {
  const admin = await getSuperadminUser();
  if (!admin) return SIGNED_OUT;
  const list = await listRounds(CURRENT_SEASON);
  if (!list.ready) return { ok: false, message: list.error };
  if (list.rounds.length > 0) {
    return { ok: false, message: "This season already has rounds. Edit them below instead." };
  }
  const rows = STANDARD_FORMAT.map((r) => roundColumns(r));
  const { data, error } = await createSupabaseAdminClient().rpc("seed_season_rounds", {
    p_season: CURRENT_SEASON,
    p_rounds: rows,
  });
  if (error) return friendly(error, "set up the format");
  await recordAudit("round.standard", { season: CURRENT_SEASON, rounds: Number(data ?? rows.length) }, admin);
  refresh();
  return { ok: true, message: "Set up: Open Decks nights, Quarter Finals (top 12 go through), Semi Finals (top 5 go through) and The Final Remix. Change any number below." };
}
