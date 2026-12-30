"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { isMissingSchema } from "@/lib/rounds-data";
import {
  decideBattle,
  doorPoints,
  judgeCount,
  MAX_JUDGES,
  MIN_JUDGES,
  readJudgeSheet,
  type BattleSide,
  type JudgeScores,
} from "@/lib/s2-challengers";
import { CHALLENGERS_OFF_MESSAGE, loadAdminChallengers } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Run the night on a Knockout night: set how many judges score it, save each
 * battle's judges' scores (the top points win: judges' total plus 2 a door
 * ticket; a tie at the top is the judges' pick), then publish the night, or
 * undo the publish. Every step re-checks the admin; the database (migrations
 * 0043, 0052, 0053, 0056) does each one under a lock and refuses anything out
 * of order, including a winner door tickets have since overtaken (publish
 * checks again).
 */

export type BattleResult = { ok: boolean; message: string } | null;

const SIGNED_OUT: BattleResult = { ok: false, message: "You're signed out. Sign in again, then retry." };

function rpcFail(error: { code?: string; message?: string }, what: string): BattleResult {
  if (isMissingSchema(error)) return { ok: false, message: CHALLENGERS_OFF_MESSAGE };
  if (error.code === "P0001" || error.code === "23514") return { ok: false, message: error.message ?? `Couldn't ${what}.` };
  return { ok: false, message: `Couldn't ${what}: ${error.message}` };
}

function refresh(publicToo = false) {
  revalidatePath("/admin/tonight");
  revalidatePath("/admin/door");
  revalidatePath("/admin/season");
  revalidatePath("/admin");
  if (publicToo) {
    revalidatePath("/");
    revalidatePath("/knockouts");
    revalidatePath("/djs/[slug]", "page");
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How many judges a night has now, or null if that can't be read (before migration 0056). */
async function nightJudges(eventId: string | null): Promise<number | null> {
  if (!eventId) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from("events")
    .select("knockout_judges")
    .eq("id", eventId)
    .maybeSingle();
  if (error || !data) return null;
  return judgeCount((data as { knockout_judges?: number | null }).knockout_judges);
}

/** How many judges score tonight: the − / + on Run the night. Refused once it's published. */
export async function setKnockoutJudges(_prev: BattleResult, form: FormData): Promise<BattleResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const eventId = String(form.get("event_id") ?? "");
  const judges = Number(form.get("judges"));
  if (!Number.isInteger(judges) || judges < MIN_JUDGES || judges > MAX_JUDGES) {
    return { ok: false, message: `A night has between ${MIN_JUDGES} and ${MAX_JUDGES} judges.` };
  }
  const { error } = await createSupabaseAdminClient().rpc("challenger_set_judges", {
    p_event: eventId,
    p_season: CURRENT_SEASON,
    p_judges: judges,
  });
  if (error) return rpcFail(error, "change the judges");
  await recordAudit("challenger.judges", { event_id: eventId, judges }, admin);
  refresh();
  return { ok: true, message: `${plural(judges, "judge")} tonight.` };
}

/**
 * One battle's result. Three ways in:
 *
 *  - Save scores: every judge's score for every DJ ("a", "b" and in the
 *    three-way "c", one value per judge, with "judges" the count the page
 *    showed). They're added up into each DJ's total, door tickets add 2
 *    points each, and the top points win. A tie at the top saves the scores
 *    and waits for the judges' pick (a pick already made among the tied
 *    stays).
 *  - "pick" a, b or c: the judges' pick in a tie, against the saved totals.
 *  - "pick" "clear": takes the winner off again (the scores stay).
 */
export async function setBattleResult(_prev: BattleResult, form: FormData): Promise<BattleResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const id = String(form.get("battle_id") ?? "");
  const pickRaw = String(form.get("pick") ?? "");
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const b = state.battles.find((x) => x.id === id);
  if (!b || !b.b) return { ok: false, message: "That battle isn't there any more. Reload the page." };
  const name = (dj: string | null) => (dj ? (state.djs.get(dj)?.name ?? "Unknown DJ") : "");

  const three = Boolean(b.c);
  const djOf = (side: BattleSide) => (side === "a" ? b.a : side === "b" ? b.b : b.c);
  const sideOf = (dj: string | null): BattleSide | null =>
    !dj ? null : dj === b.a ? "a" : dj === b.b ? "b" : three && dj === b.c ? "c" : null;
  const tickets = { a: b.ticketsA, b: b.ticketsB, c: b.ticketsC };

  let totals = { a: b.scoreA, b: b.scoreB, c: three ? b.scoreC : null };
  let judgeScores: JudgeScores | null = null;
  let winner: string | null = null;
  let picked = false;
  let note: string | null = null;

  if (form.has("a")) {
    // Save scores.
    const judges = Number(form.get("judges"));
    if (!Number.isInteger(judges) || judges < MIN_JUDGES || judges > MAX_JUDGES) {
      return { ok: false, message: "Reload the page: the judge boxes didn't come through." };
    }
    const now = await nightJudges(b.eventId);
    if (now !== null && now !== judges) {
      return {
        ok: false,
        message: `The number of judges changed to ${now} on another phone. Reload the page to get ${now} boxes for each DJ.`,
      };
    }
    const sheet = {
      a: form.getAll("a").map(String),
      b: form.getAll("b").map(String),
      ...(three ? { c: form.getAll("c").map(String) } : {}),
    };
    const read = readJudgeSheet(sheet, judges, three);
    if (!read.ok) {
      const who = name(djOf(read.side));
      const where = judges === 1 ? "the judge" : `Judge ${read.judge + 1}`;
      return {
        ok: false,
        message:
          read.message === "Type a score for every judge."
            ? `Type a score for every judge: ${who} has nothing from ${where}.`
            : `${who}, ${where}: ${read.message}`,
      };
    }
    totals = read.totals;
    judgeScores = read.scores;
    const d = decideBattle(totals.a, totals.b, null, three ? { scoreC: totals.c } : null, tickets);
    if (d.ok) winner = djOf(d.winner);
    else if (d.tie) {
      // Re-saving the same tie keeps the judges' pick if it's still one of the
      // tied. A winner the scores decided on their own is not a pick: a tie
      // that appears later goes back to the judges.
      const kept = b.winnerPicked ? sideOf(b.winner) : null;
      if (kept && d.tie.sides.includes(kept)) {
        winner = b.winner;
        picked = true;
        note = `Tied at ${d.tie.at}: ${name(b.winner)} stays the judges' pick.`;
      } else note = `Tied at ${d.tie.at}. Tap the DJ the judges picked.`;
    } else return { ok: false, message: d.problem };
  } else if (pickRaw !== "clear") {
    // The judges' pick in a tie, on the saved totals.
    const pick = pickRaw === "a" || pickRaw === "b" || (three && pickRaw === "c") ? pickRaw : null;
    if (!pick) return { ok: false, message: "Reload the page and try again." };
    const d = decideBattle(totals.a, totals.b, pick, three ? { scoreC: totals.c } : null, tickets);
    if (!d.ok) return { ok: false, message: d.problem };
    winner = djOf(d.winner);
    // It counts as the judges' pick only when it settled a tie.
    const open = decideBattle(totals.a, totals.b, null, three ? { scoreC: totals.c } : null, tickets);
    picked = !open.ok && Boolean(open.tie);
  }

  const { error } = await createSupabaseAdminClient().rpc("challenger_set_result", {
    p_battle: id,
    p_season: CURRENT_SEASON,
    p_winner: winner,
    p_score_a: totals.a,
    p_score_b: totals.b,
    p_score_c: three ? totals.c : null,
    // Null keeps what's saved (a pick, or taking the winner off).
    p_judge_scores: judgeScores,
    // The judges' pick in a tie (the database refuses a tie without one).
    p_picked: picked,
  });
  if (error) return rpcFail(error, "save that");
  await recordAudit(
    "challenger.result",
    {
      battle_id: id,
      winner,
      score_a: totals.a,
      score_b: totals.b,
      ...(three ? { score_c: totals.c } : {}),
      ...(judgeScores ? { judge_scores: judgeScores } : {}),
    },
    admin,
  );
  refresh();
  if (note) return { ok: true, message: `Scores saved. ${note}` };
  if (winner) {
    const side = sideOf(winner)!;
    const pts = Math.round(((totals[side] ?? 0) + doorPoints(tickets[side] ?? 0)) * 100) / 100;
    return { ok: true, message: `Saved. ${name(winner)} wins on ${pts} points.` };
  }
  return { ok: true, message: "Winner taken off. The scores are kept." };
}

/** Publish tonight: the losers are out, the winners through to the Quarter Finals, and it's on the website. */
export async function publishChallengerNight(_prev: BattleResult, form: FormData): Promise<BattleResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const eventId = String(form.get("event_id") ?? "");
  const { data, error } = await createSupabaseAdminClient().rpc("challenger_publish_night", {
    p_event: eventId,
    p_season: CURRENT_SEASON,
  });
  if (error) return rpcFail(error, "publish");
  const r = (data ?? {}) as { eliminated?: string[]; through?: string[] };
  await recordAudit("challenger.publish", { event_id: eventId, through: r.through ?? [], eliminated: r.eliminated ?? [] }, admin);
  refresh(true);
  const out = r.eliminated?.length ?? 0;
  return {
    ok: true,
    message: `Published. ${r.through?.length ?? 0} through to the Quarter Finals, ${out} DJ${out === 1 ? "" : "s"} out. It's on the website now.`,
  };
}

/** Undo the publish: everyone it marked out goes back in, and the results come off the website. */
export async function unpublishChallengerNight(_prev: BattleResult, form: FormData): Promise<BattleResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const eventId = String(form.get("event_id") ?? "");
  const { data, error } = await createSupabaseAdminClient().rpc("challenger_unpublish_night", {
    p_event: eventId,
    p_season: CURRENT_SEASON,
  });
  if (error) return rpcFail(error, "undo that");
  const r = (data ?? {}) as { restored?: string[]; left_alone?: string[] };
  await recordAudit("challenger.unpublish", { event_id: eventId, restored: r.restored ?? [], left_alone: r.left_alone ?? [] }, admin);
  refresh(true);
  const n = r.restored?.length ?? 0;
  const left = r.left_alone?.length ?? 0;
  return {
    ok: true,
    message:
      `Undone. The results are off the website and ${n} DJ${n === 1 ? " is" : "s are"} back in. The winners you picked are kept.` +
      (left ? ` ${left} left as they are, because someone changed them by hand since.` : ""),
  };
}

/**
 * A judges' save on a Knockout night: up to three DJs who lost (the owner's
 * rule, as on the Quarter and Semi Finals). Before publish it's only noted,
 * and publish leaves them in; after publish they're put back in straight
 * away, the website shows "Saved", and their "you've been saved" email goes at
 * the next hourly check. Unsave undoes it (after publish: out again). The
 * database (migration 0072, challenger_save_dj) does it under the night's lock.
 */
export async function saveKnockoutDj(_prev: BattleResult, form: FormData): Promise<BattleResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const eventId = String(form.get("event_id") ?? "");
  const djId = String(form.get("dj_id") ?? "");
  const save = String(form.get("save") ?? "") === "yes";
  const djName = String(form.get("dj_name") ?? "").trim() || "That DJ";
  if (!eventId || !djId) return { ok: false, message: "Something's missing. Reload the page and try again." };
  const { data, error } = await createSupabaseAdminClient().rpc("challenger_save_dj", {
    p_event: eventId,
    p_season: CURRENT_SEASON,
    p_dj: djId,
    p_save: save,
  });
  if (error) {
    if (isMissingSchema(error)) {
      return { ok: false, message: "Saves aren't switched on yet: the database update (migration 0072) needs applying." };
    }
    return rpcFail(error, save ? "save them" : "undo the save");
  }
  const r = (data ?? {}) as { published?: boolean; changed?: boolean; back_in?: boolean; out_again?: boolean };
  if (r.changed) {
    await recordAudit(
      save ? "challenger.save" : "challenger.unsave",
      { event_id: eventId, dj_id: djId, dj: djName, published: Boolean(r.published) },
      admin,
    );
  }
  refresh(Boolean(r.published));
  if (!r.changed) return { ok: true, message: save ? `${djName} is already saved.` : `${djName} wasn't saved.` };
  if (save) {
    return {
      ok: true,
      message: r.published
        ? `${djName} is saved and back in: through to the Quarter Finals. It's on the website, and they'll be emailed.`
        : `${djName} is saved. When you publish, they go through to the Quarter Finals with the winners.`,
    };
  }
  return {
    ok: true,
    message: r.out_again
      ? `Save taken back. ${djName} is out again, and the website shows that.`
      : `Save taken back. ${djName} is out when you publish.`,
  };
}
