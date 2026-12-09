"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import {
  callCut,
  checkScore,
  checkVoteWindow,
  hasScoresInUse,
  isPlaying,
  roundHasVoting,
  saveProblem,
  votePointsFor,
} from "@/lib/rounds";
import { battlesOnNight } from "@/lib/s2-challengers-data";
import { ROUNDS_OFF_MESSAGE, isMissingSchema, loadNight, type NightSheet } from "@/lib/rounds-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Run the night: every step is a server action that re-checks the admin,
 * re-reads the night, refuses anything out of order, and logs what it did.
 *
 * Season 2 only: every action refuses a night, a round or a DJ that isn't
 * in the current season, so nothing here can touch Season 1.
 *
 * Locks, so the numbers can't drift under a decision already made:
 * - once the cut is called, the line-up, check-in, scores and votes are
 *   frozen until "Clear the call" (score and check-in writes only land on
 *   rows the cut hasn't reached, so a late tap can't slip in after it);
 * - the cut, saves, publish, unpublish and the voting window run as single
 *   database transactions that lock the night first (migration 0038), so two
 *   phones pressing at once queue up instead of interleaving;
 * - once published, only Unpublish works.
 */

export type NightResult = { ok: boolean; message: string } | null;

type Admin = NonNullable<Awaited<ReturnType<typeof getAdminUser>>>;

async function open(
  form: FormData,
  { allowStrangers = false }: { allowStrangers?: boolean } = {},
): Promise<{ error: NightResult } | { admin: Admin; sheet: NightSheet; eventId: string }> {
  const admin = await getAdminUser();
  if (!admin) return { error: { ok: false, message: "You're signed out. Sign in again, then retry." } };
  const eventId = String(form.get("event_id") ?? "");
  if (!eventId) return { error: { ok: false, message: "Pick a night first." } };
  try {
    const sheet = await loadNight(eventId);
    if (!sheet) {
      return { error: { ok: false, message: "That night has no scored round. Give it one in the Calendar." } };
    }
    const problem = seasonProblem(sheet, allowStrangers);
    if (problem) return { error: { ok: false, message: problem } };
    // A Knockout night is run from its battles (the database refuses too).
    if ((await battlesOnNight(eventId)).length > 0) {
      return { error: { ok: false, message: "This is a Knockout night: run it from its battles. Reload the page." } };
    }
    return { admin, sheet, eventId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      error: {
        ok: false,
        message: isMissingSchema({ message }) ? ROUNDS_OFF_MESSAGE : `Couldn't read that night: ${message}`,
      },
    };
  }
}

/**
 * The night, its round and everyone on it must be this season's. Removing a
 * DJ is the one thing allowed with a stranger on the line-up, since it's how
 * they come off.
 */
function seasonProblem(sheet: NightSheet, allowStrangers: boolean): string | null {
  if (sheet.event.season !== CURRENT_SEASON || sheet.round.season !== CURRENT_SEASON) {
    return `That night isn't part of Season ${CURRENT_SEASON}, so it can't be run from here.`;
  }
  if (sheet.round.kind === "draw") return "Draw nights aren't scored.";
  const strangers = sheet.rows.filter((r) => r.djSeason !== CURRENT_SEASON);
  if (strangers.length > 0 && !allowStrangers) {
    return `Not Season ${CURRENT_SEASON} DJs: ${strangers.map((r) => r.stageName).join(", ")}. Remove them from the line-up first.`;
  }
  return null;
}

const published = (s: NightSheet) => Boolean(s.event.resultsPublishedAt);
const cutCalled = (s: NightSheet) => s.rows.some((r) => r.advanced !== null);

const LOCKED_PUBLISHED: NightResult = {
  ok: false,
  message: "This night is published. Unpublish it first to change anything.",
};
const LOCKED_CUT: NightResult = {
  ok: false,
  message: "The cut has been called. Press “Clear the call” first to change this.",
};

function fail(error: { code?: string; message?: string }, what: string): NightResult {
  return { ok: false, message: isMissingSchema(error) ? ROUNDS_OFF_MESSAGE : `Couldn't ${what}: ${error.message}` };
}

/**
 * A refusal raised by one of the 0038 database functions is already written
 * for staff ("All 3 saves are used…"), so it is shown as it is.
 */
function rpcFail(error: { code?: string; message?: string }, what: string): NightResult {
  if (isMissingSchema(error)) return { ok: false, message: ROUNDS_OFF_MESSAGE };
  if (error.code === "P0001" || error.code === "23514") return { ok: false, message: error.message ?? `Couldn't ${what}.` };
  return { ok: false, message: `Couldn't ${what}: ${error.message}` };
}

const JUDGES_ONLY: NightResult = {
  ok: false,
  message: "This night is judges only, so it has no online votes and no voting times.",
};

const STALE_ROW: NightResult = {
  ok: false,
  message: "Not saved: the cut was called (or that DJ came off the line-up) a moment ago. Refresh the page.",
};

/**
 * Vote points are relative to the most-voted DJ playing, so any change to who
 * is playing makes the frozen counts stale. Clear them; the cut then asks for
 * a recount.
 */
async function staleVotes(sheet: NightSheet, eventId: string) {
  if (!sheet.rows.some((r) => r.votes !== null)) return;
  await createSupabaseAdminClient()
    .from("round_scores")
    .update({ votes: null, vote_points: null })
    .eq("event_id", eventId)
    .is("advanced", null);
}

function refresh(publicToo = false) {
  revalidatePath("/admin/tonight");
  revalidatePath("/admin/voting");
  revalidatePath("/admin");
  if (publicToo) {
    revalidatePath("/");
    revalidatePath("/djs/[slug]", "page");
  }
}

/* ------------------------------------------------------------- line-up */

/**
 * A DJ added to a night's line-up takes the night's voting window, so the
 * public site and the vote check agree with what Count votes will count.
 * (Saving the window on the Voting page sets it for whoever is on the line-up
 * then; this covers everyone added after.) Nothing happens while the night
 * has no window, or when its round has no vote points: a judges-only night
 * (every night after the draws) leaves each DJ's draw-night window alone.
 * Returns a sentence for the result, or null.
 */
async function applyNightWindow(sheet: NightSheet, djIds: string[]): Promise<{ note: string | null; changed: number }> {
  if (!roundHasVoting(sheet.round)) return { note: null, changed: 0 };
  const { voteOpensAt, voteClosesAt } = sheet.event;
  if (!voteOpensAt || !voteClosesAt || djIds.length === 0) return { note: null, changed: 0 };
  const { data, error } = await createSupabaseAdminClient()
    .from("djs")
    .update({ voting_opens_at: voteOpensAt, voting_closes_at: voteClosesAt })
    .in("id", djIds)
    .eq("season", CURRENT_SEASON)
    .eq("status", "active")
    .select("id");
  if (error) {
    return {
      note: ` Their public voting window couldn't be set to this night's (${error.message}): save it again on the Voting page.`,
      changed: 0,
    };
  }
  const n = data?.length ?? 0;
  return {
    note: n ? ` ${n === 1 ? "Their" : `All ${n}`} public voting window${n === 1 ? " is" : "s are"} now this night's.` : null,
    changed: n,
  };
}

export async function addEveryone(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;

  const supabase = createSupabaseAdminClient();
  const { data: djs, error } = await supabase
    .from("djs")
    .select("id")
    .eq("season", CURRENT_SEASON)
    .eq("status", "active");
  if (error) return fail(error, "read the board");
  const have = new Set(ctx.sheet.rows.map((r) => r.djId));
  const add = (djs ?? []).map((d) => d.id as string).filter((id) => !have.has(id));
  if (add.length === 0) return { ok: true, message: "Everyone still in is already on the line-up." };
  const { error: insertError } = await supabase
    .from("round_scores")
    .upsert(
      add.map((dj_id) => ({ event_id: ctx.eventId, dj_id, updated_by: ctx.admin.email ?? "unknown" })),
      { onConflict: "event_id,dj_id", ignoreDuplicates: true },
    );
  if (insertError) return fail(insertError, "add the line-up");
  await staleVotes(ctx.sheet, ctx.eventId);
  const win = await applyNightWindow(ctx.sheet, add);
  await recordAudit(
    "night.lineup",
    { event_id: ctx.eventId, added: add.length, vote_window_set: win.changed },
    ctx.admin,
  );
  refresh(win.changed > 0);
  return { ok: true, message: `Added ${add.length} DJ${add.length === 1 ? "" : "s"}.${win.note ?? ""}` };
}

export async function addOne(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;
  const djId = String(form.get("dj_id") ?? "");
  if (!djId) return { ok: false, message: "Pick a DJ to add." };

  const supabase = createSupabaseAdminClient();
  const { data: dj } = await supabase
    .from("djs")
    .select("id, stage_name, season, status")
    .eq("id", djId)
    .maybeSingle();
  if (!dj || dj.season !== CURRENT_SEASON) return { ok: false, message: `That DJ isn't in Season ${CURRENT_SEASON}.` };
  if (dj.status !== "active") {
    return { ok: false, message: `${dj.stage_name} isn't still in (they're ${dj.status}). Only DJs still in can play.` };
  }
  const { error } = await supabase
    .from("round_scores")
    .upsert(
      { event_id: ctx.eventId, dj_id: djId, updated_by: ctx.admin.email ?? "unknown" },
      { onConflict: "event_id,dj_id", ignoreDuplicates: true },
    );
  if (error) return fail(error, "add that DJ");
  await staleVotes(ctx.sheet, ctx.eventId);
  const win = await applyNightWindow(ctx.sheet, [djId]);
  await recordAudit(
    "night.lineup",
    { event_id: ctx.eventId, added: djId, vote_window_set: win.changed },
    ctx.admin,
  );
  refresh(win.changed > 0);
  return { ok: true, message: `Added ${dj.stage_name}.${win.note ?? ""}` };
}

export async function removeOne(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form, { allowStrangers: true });
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;
  const djId = String(form.get("dj_id") ?? "");
  const row = ctx.sheet.rows.find((r) => r.djId === djId);
  if (!row) return { ok: false, message: "That DJ isn't on the line-up." };
  // Only the boxes this round uses: a stray number in an unused judge box
  // isn't a score anyone can see or clear.
  if (hasScoresInUse(row, ctx.sheet.round)) {
    return { ok: false, message: `${row.stageName} already has scores. Clear them before removing.` };
  }
  const { error } = await createSupabaseAdminClient()
    .from("round_scores")
    .delete()
    .eq("event_id", ctx.eventId)
    .eq("dj_id", djId)
    .is("advanced", null);
  if (error) return fail(error, "remove that DJ");
  await staleVotes(ctx.sheet, ctx.eventId);
  await recordAudit("night.lineup", { event_id: ctx.eventId, removed: djId }, ctx.admin);
  refresh();
  return { ok: true, message: `Removed ${row.stageName}.` };
}

/* ------------------------------------------------------------ check-in */

export async function setArrival(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;
  const djId = String(form.get("dj_id") ?? "");
  const state = String(form.get("state") ?? "");
  const row = ctx.sheet.rows.find((r) => r.djId === djId);
  if (!row) return { ok: false, message: "That DJ isn't on the line-up." };
  if (!["here", "no_show", "reset"].includes(state)) return { ok: false, message: "Unknown check-in." };

  const now = new Date().toISOString();
  const patch =
    state === "here"
      ? { arrived_at: now, no_show: false }
      : state === "no_show"
        ? { arrived_at: null, no_show: true }
        : { arrived_at: null, no_show: false };
  const { data, error } = await createSupabaseAdminClient()
    .from("round_scores")
    .update({ ...patch, updated_at: now, updated_by: ctx.admin.email ?? "unknown" })
    .eq("event_id", ctx.eventId)
    .eq("dj_id", djId)
    .is("advanced", null)
    .select("dj_id");
  if (error) return fail(error, "check that DJ in");
  if (!data?.length) return STALE_ROW;
  await staleVotes(ctx.sheet, ctx.eventId);
  await recordAudit("night.checkin", { event_id: ctx.eventId, dj_id: djId, state }, ctx.admin);
  refresh();
  return {
    ok: true,
    message: state === "here" ? `${row.stageName} is here.` : state === "no_show" ? `${row.stageName}: no-show.` : "Reset.",
  };
}

/* --------------------------------------------------------------- score */

const SCORE_FIELDS = ["judge_1", "judge_2", "judge_3", "judge_4", "judge_5", "crowd"] as const;

export async function saveScore(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;
  const { round } = ctx.sheet;
  const djId = String(form.get("dj_id") ?? "");
  const field = String(form.get("field") ?? "") as (typeof SCORE_FIELDS)[number];
  if (!SCORE_FIELDS.includes(field)) return { ok: false, message: "Unknown score box." };
  const row = ctx.sheet.rows.find((r) => r.djId === djId);
  if (!row) return { ok: false, message: "That DJ isn't on the line-up." };
  if (!isPlaying(row)) return { ok: false, message: `Check ${row.stageName} in before scoring.` };

  let max: number;
  if (field === "crowd") {
    if (round.crowdMax <= 0) return { ok: false, message: "This round has no crowd score." };
    max = round.crowdMax;
  } else {
    const n = Number(field.slice(-1));
    if (n > (round.judges ?? 0)) return { ok: false, message: `This round has ${round.judges} judges.` };
    max = round.judgeMax ?? 0;
  }
  const checked = checkScore(String(form.get("value") ?? ""), max);
  if (!checked.ok) return { ok: false, message: checked.message };

  const { data, error } = await createSupabaseAdminClient()
    .from("round_scores")
    .update({ [field]: checked.value, updated_at: new Date().toISOString(), updated_by: ctx.admin.email ?? "unknown" })
    .eq("event_id", ctx.eventId)
    .eq("dj_id", djId)
    .is("advanced", null)
    .select("dj_id");
  if (error) return fail(error, "save that score");
  if (!data?.length) return STALE_ROW;
  await recordAudit("night.score", { event_id: ctx.eventId, dj_id: djId, field, value: checked.value }, ctx.admin);
  refresh();
  return { ok: true, message: "Saved" };
}

/* ------------------------------------------------------- voting window */

/**
 * Set this night's voting window (from the Voting page's timeline). The same
 * window goes on the DJs on the night's line-up, and nobody else, so the
 * public site and the database's vote check agree with what Count votes
 * counts. With no line-up yet only the night's window is saved; each DJ gets
 * it when added to the line-up (applyNightWindow).
 */
export async function saveVoteWindow(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (!roundHasVoting(ctx.sheet.round)) return JUDGES_ONLY;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;
  const checked = checkVoteWindow(String(form.get("opens") ?? ""), String(form.get("closes") ?? ""));
  if (!checked.ok) return { ok: false, message: checked.message };
  const opens = new Date(checked.value.opensMs).toISOString();
  const closes = new Date(checked.value.closesMs).toISOString();

  const { data, error } = await createSupabaseAdminClient().rpc("round_set_vote_window", {
    p_event: ctx.eventId,
    p_season: CURRENT_SEASON,
    p_opens: opens,
    p_closes: closes,
  });
  if (error) return rpcFail(error, "save the voting window");
  const result = (data ?? {}) as { djs?: number; lineup?: number };
  const djs = Number(result.djs ?? 0);
  const lineup = Number(result.lineup ?? ctx.sheet.rows.length);
  await recordAudit("night.vote_window", { event_id: ctx.eventId, opens, closes, djs, lineup }, ctx.admin);
  refresh(true);
  return {
    ok: true,
    message:
      (lineup === 0
        ? "Saved for the night. Nobody is on its line-up yet: each DJ gets this window when added to the line-up in Run the night."
        : `Saved, and set for the ${djs} DJ${djs === 1 ? "" : "s"} on the line-up who ${djs === 1 ? "is" : "are"} still in.`) +
      (ctx.sheet.rows.some((r) => r.votes !== null) ? " Vote counts were cleared: count them again." : ""),
  };
}

/* ----------------------------------------------------- votes and cut */

/**
 * Freeze each DJ's vote count: votes for them cast inside this night's own
 * voting window (not whatever window they had in their draw week). Points
 * scale to the most-voted DJ playing tonight, unrounded.
 */
export async function countVotes(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (!roundHasVoting(ctx.sheet.round)) return JUDGES_ONLY;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return LOCKED_CUT;
  const { event } = ctx.sheet;
  if (!event.voteOpensAt || !event.voteClosesAt) {
    return { ok: false, message: "Set this night's voting window first, on the Voting page." };
  }
  const playing = ctx.sheet.rows.filter(isPlaying);
  if (playing.length === 0) return { ok: false, message: "Check DJs in first." };

  const supabase = createSupabaseAdminClient();
  const counts = new Map<string, number>();
  for (const r of playing) {
    const { count, error } = await supabase
      .from("votes")
      .select("id", { count: "exact", head: true })
      .eq("dj_id", r.djId)
      .gte("created_at", event.voteOpensAt)
      .lt("created_at", event.voteClosesAt);
    if (error) return fail(error, "count the votes");
    counts.set(r.djId, count ?? 0);
  }
  const points = votePointsFor(counts, ctx.sheet.round.votePointsMax);
  for (const r of playing) {
    const { data, error } = await supabase
      .from("round_scores")
      .update({ votes: counts.get(r.djId) ?? 0, vote_points: points.get(r.djId) ?? 0 })
      .eq("event_id", ctx.eventId)
      .eq("dj_id", r.djId)
      .is("advanced", null)
      .select("dj_id");
    if (error) return fail(error, "save the vote counts");
    if (!data?.length) return STALE_ROW;
  }
  await recordAudit(
    "night.votes",
    { event_id: ctx.eventId, opens: event.voteOpensAt, closes: event.voteClosesAt, counts: Object.fromEntries(counts) },
    ctx.admin,
  );
  refresh();
  return { ok: true, message: `Counted votes for ${playing.length} DJs.` };
}

export async function callTheCut(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  if (cutCalled(ctx.sheet)) return { ok: false, message: "The cut is already called." };
  const { rows, round } = ctx.sheet;
  const notChecked = rows.filter((r) => !r.arrived && !r.noShow);
  if (notChecked.length > 0) {
    return { ok: false, message: `Check in or mark as no-show: ${notChecked.map((r) => r.stageName).join(", ")}.` };
  }
  // A tie still level after every tie-break is the admin's call: they tick
  // who goes through, and the cut only goes ahead with exactly that many.
  const picks = form.getAll("tie_pick").map(String).filter(Boolean);
  const cut = callCut(rows, round, picks);
  if (cut.problem) return { ok: false, message: cut.problem };

  const { data, error } = await createSupabaseAdminClient().rpc("round_call_cut", {
    p_event: ctx.eventId,
    p_season: CURRENT_SEASON,
    p_through: cut.through,
    p_seen: rows.map((r) => ({ dj_id: r.djId, updated_at: r.updatedAt })),
  });
  if (error) return rpcFail(error, "call the cut");
  const result = (data ?? {}) as { through?: number; below?: number };
  await recordAudit(
    "night.cut",
    {
      event_id: ctx.eventId,
      through: cut.through,
      tie_decided: cut.tie ? { tied: cut.tie.tied.map((t) => t.djId), picked: picks } : null,
    },
    ctx.admin,
  );
  refresh();
  return {
    ok: true,
    message: `Cut called: ${result.through ?? cut.through.length} through, ${result.below ?? 0} below the line.`,
  };
}

export async function clearTheCut(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  const { error } = await createSupabaseAdminClient().rpc("round_clear_cut", {
    p_event: ctx.eventId,
    p_season: CURRENT_SEASON,
  });
  if (error) return rpcFail(error, "clear the call");
  await recordAudit("night.cut", { event_id: ctx.eventId, cleared: true }, ctx.admin);
  refresh();
  return { ok: true, message: "Call cleared, saves too. Scores are editable again." };
}

/* --------------------------------------------------------------- saves */

export async function setSave(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return LOCKED_PUBLISHED;
  const djId = String(form.get("dj_id") ?? "");
  const on = String(form.get("on") ?? "") === "true";
  const row = ctx.sheet.rows.find((r) => r.djId === djId);
  if (!row) return { ok: false, message: "That DJ isn't on the line-up." };
  // Checked here for a quick answer, and again by the database with the
  // night locked, which is the check that counts.
  if (on) {
    const problem = saveProblem(ctx.sheet.rows, djId, ctx.sheet.round);
    if (problem) return { ok: false, message: problem };
  } else if (!row.saved) {
    return { ok: false, message: `${row.stageName} isn't saved.` };
  }
  const { error } = await createSupabaseAdminClient().rpc("round_set_save", {
    p_event: ctx.eventId,
    p_season: CURRENT_SEASON,
    p_dj: djId,
    p_on: on,
  });
  if (error) return rpcFail(error, "change that save");
  await recordAudit("night.save", { event_id: ctx.eventId, dj_id: djId, saved: on }, ctx.admin);
  refresh();
  return { ok: true, message: on ? `${row.stageName} saved.` : `Save undone for ${row.stageName}.` };
}

/* ------------------------------------------------------------- publish */

/**
 * Publish: results go public, and DJs who are out (below the line, not saved,
 * no-shows included) and still active are marked eliminated, all in one
 * database transaction. Their previous status is kept so Unpublish can put
 * back exactly what this changed.
 */
export async function publishNight(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (published(ctx.sheet)) return { ok: false, message: "Already published." };
  const { rows } = ctx.sheet;
  if (rows.length === 0 || rows.some((r) => r.advanced === null)) {
    return { ok: false, message: "Call the cut before publishing." };
  }
  const { data, error } = await createSupabaseAdminClient().rpc("round_publish", {
    p_event: ctx.eventId,
    p_season: CURRENT_SEASON,
  });
  if (error) return rpcFail(error, "publish");
  const result = (data ?? {}) as { eliminated?: string[]; saved?: string[] };
  const out = result.eliminated ?? [];
  await recordAudit(
    "night.publish",
    { event_id: ctx.eventId, eliminated: out, saved: result.saved ?? [] },
    ctx.admin,
  );
  refresh(true);
  return { ok: true, message: `Published. ${out.length} DJ${out.length === 1 ? "" : "s"} marked out.` };
}

export async function unpublishNight(_prev: NightResult, form: FormData): Promise<NightResult> {
  const ctx = await open(form);
  if ("error" in ctx) return ctx.error;
  if (!published(ctx.sheet)) return { ok: false, message: "This night isn't published." };
  const { data, error } = await createSupabaseAdminClient().rpc("round_unpublish", {
    p_event: ctx.eventId,
    p_season: CURRENT_SEASON,
  });
  if (error) return rpcFail(error, "unpublish");
  const result = (data ?? {}) as { restored?: string[]; left_alone?: string[] };
  const restored = result.restored ?? [];
  const left = result.left_alone ?? [];
  await recordAudit("night.unpublish", { event_id: ctx.eventId, restored, left_alone: left }, ctx.admin);
  refresh(true);
  const names = (ids: string[]) =>
    ids.map((id) => ctx.sheet.rows.find((r) => r.djId === id)?.stageName ?? "a DJ").join(", ");
  return {
    ok: true,
    message:
      `Unpublished. ${restored.length} DJ${restored.length === 1 ? "" : "s"} put back as before.` +
      (left.length
        ? ` Left as they are, because their status was changed after publishing: ${names(left)}.`
        : ""),
  };
}
