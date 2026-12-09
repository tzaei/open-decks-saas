"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { loadAdminChallengers } from "@/lib/s2-challengers-data";
import { layoutChanges, moveBattle, normalize, shiftBattle, type Slot } from "@/lib/s2-challengers";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * "Someone can't make it?": the Knockout changes a manager (any admin, not
 * only the owner) makes on the day. Swap two DJs, move a whole battle to
 * another night, or take someone out of the three-way.
 *
 * No change emails anyone by itself. The DJs hear only once a manager taps
 * "Publish changes" (publishChanges below): an hour later each DJ whose
 * battle changed gets one email saying where they stand now.
 */

export type ChangeResult = {
  ok: boolean;
  message: string;
  /** A walk-in's one-time profile link, shown as a QR for them to scan. */
  profile?: { link: string; name: string };
} | null;

const SIGNED_OUT: ChangeResult = { ok: false, message: "You're signed out. Sign in again, then retry." };
const UUID = /^[0-9a-f-]{36}$/i;

const slotsOf = (battles: { id: string; eventId: string | null; position: number; b: string | null }[]): Slot[] =>
  battles.filter((b) => b.b !== null).map((b) => ({ id: b.id, eventId: b.eventId, position: b.position }));

function friendly(error: { code?: string; message?: string }, what: string): ChangeResult {
  if (error.code === "P0001" || error.code === "23514") return { ok: false, message: error.message ?? `Couldn't ${what}.` };
  return { ok: false, message: `Couldn't ${what}. Reload the page and try again.` };
}

function refresh() {
  for (const p of ["/admin/season", "/admin/tonight", "/admin/door", "/admin/knockout-checkin", "/admin/knockout-nights", "/door", "/admin", "/", "/knockouts"]) revalidatePath(p);
  revalidatePath("/djs/[slug]", "page");
}

/** Start the email run now, so the DJs hear within a minute or two. */
async function emailNow(): Promise<boolean> {
  try {
    const { error } = await createSupabaseAdminClient().rpc("call_hourly_check");
    return !error;
  } catch {
    return false;
  }
}

// Changes wait for "Publish changes", whoever they affect.
const emailed = (...[]: [number, boolean]) => "Nobody is emailed until you tap Publish changes.";

/** Two DJs in two different battles trade places (each keeps their own seed). */
export async function swapKnockoutDjs(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const a = String(form.get("dj_a") ?? "");
  const b = String(form.get("dj_b") ?? "");
  if (!UUID.test(a) || !UUID.test(b)) return { ok: false, message: "Pick both DJs first." };
  if (a === b) return { ok: false, message: "Pick two different DJs." };

  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = (id: string | null | undefined) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const inBattle = (id: string) => state.battles.find((x) => [x.a, x.b, x.c].includes(id));
  const x = inBattle(a);
  const y = inBattle(b);
  if (!x || !y) return { ok: false, message: "One of those DJs isn't in a battle any more. Reload the page." };
  const affected = new Set([x.a, x.b, x.c, y.a, y.b, y.c].filter((v): v is string => Boolean(v)));

  const { error } = await createSupabaseAdminClient().rpc("challenger_swap_djs", {
    p_season: CURRENT_SEASON,
    p_dj_a: a,
    p_dj_b: b,
  });
  if (error) return friendly(error, "swap them");
  await recordAudit("challenger.swap", { swapped: [name(a), name(b)], dj_a: a, dj_b: b }, admin);
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return {
    ok: true,
    message: `Swapped ${name(a)} and ${name(b)}. ${
      state.record?.confirmedAt ? emailed(affected.size, now) : "Nobody is emailed until the schedule is confirmed."
    }`,
  };
}

/** Move a whole battle to another Knockout night (to the end of that night). */
export async function moveKnockoutBattle(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const id = String(form.get("battle_id") ?? "");
  const to = String(form.get("event_id") ?? "");
  if (!UUID.test(id) || !UUID.test(to)) return { ok: false, message: "Pick the battle and the night first." };

  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const battle = state.battles.find((x) => x.id === id && x.b);
  if (!battle) return { ok: false, message: "That battle isn't there any more. Reload the page." };
  if (battle.eventId === to) return { ok: true, message: "It's already on that night." };
  if (battle.winner || battle.publishedAt || battle.scoreA !== null || battle.ticketsA + battle.ticketsB + battle.ticketsC > 0) {
    return { ok: false, message: "That battle has started (scores, tickets or a result), so it stays on its night." };
  }

  const before = slotsOf(state.battles);
  const from = new Map(before.map((s) => [s.id, s.eventId]));
  const changes = layoutChanges(before, moveBattle(before, id, to));
  const { error } = await createSupabaseAdminClient().rpc("challenger_set_schedule", {
    p_season: CURRENT_SEASON,
    p_plan: changes.map((s) => ({ id: s.id, event_id: s.eventId, position: s.position, from_event_id: from.get(s.id) ?? null })),
  });
  if (error) return friendly(error, "move it");
  const names = [battle.a, battle.b, battle.c].filter((v): v is string => Boolean(v)).map((d) => state.djs.get(d)?.name ?? "a DJ");
  await recordAudit("challenger.move", { battle_id: id, from: battle.eventId, to, djs: names }, admin);
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return {
    ok: true,
    message: `Moved ${names.join(" vs ")}. ${
      state.record?.confirmedAt ? emailed(names.length, now) : "Nobody is emailed until the schedule is confirmed."
    }`,
  };
}

/** Take one DJ out of the three-way battle; it becomes a head-to-head. */
export async function dropFromThreeWay(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  if (!UUID.test(dj)) return { ok: false, message: "Pick the DJ first." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const battle = state.battles.find((x) => x.c && [x.a, x.b, x.c].includes(dj));
  if (!battle) return { ok: false, message: "That DJ isn't in the three-way. Reload the page." };
  const name = state.djs.get(dj)?.name ?? "That DJ";
  const rest = [battle.a, battle.b, battle.c].filter((v): v is string => Boolean(v) && v !== dj).map((d) => state.djs.get(d)?.name ?? "a DJ");

  const { error } = await createSupabaseAdminClient().rpc("challenger_drop_from_three_way", { p_season: CURRENT_SEASON, p_dj: dj });
  if (error) return friendly(error, "take them out");
  await recordAudit("challenger.drop", { dj_id: dj, stage_name: name, now: rest }, admin);
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return {
    ok: true,
    message: `${name} is out. It's now ${rest.join(" vs ")}, head to head. ${
      state.record?.confirmedAt ? emailed(2, now) : ""
    }`.trim(),
  };
}

/**
 * Two battles on different nights trade places: each takes the other's night
 * and its spot in the running order, so every night keeps the same number of
 * battles. All the DJs in both are emailed their new day.
 */
export async function swapKnockoutBattles(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const xId = String(form.get("battle_a") ?? "");
  const yId = String(form.get("battle_b") ?? "");
  if (!UUID.test(xId) || !UUID.test(yId)) return { ok: false, message: "Pick both battles first." };
  if (xId === yId) return { ok: false, message: "Pick two different battles." };

  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const x = state.battles.find((b) => b.id === xId && b.b);
  const y = state.battles.find((b) => b.id === yId && b.b);
  if (!x || !y) return { ok: false, message: "One of those battles isn't there any more. Reload the page." };
  if (x.eventId === y.eventId) return { ok: false, message: "Those two are on the same night. Pick a battle on another night." };
  const started = (b: typeof x) =>
    Boolean(b.winner || b.publishedAt || b.scoreA !== null || b.scoreB !== null || b.scoreC !== null || b.ticketsA + b.ticketsB + b.ticketsC > 0);
  if (started(x) || started(y)) {
    return { ok: false, message: "One of those battles has started (scores, tickets or a result), so it stays on its night." };
  }

  const { error } = await createSupabaseAdminClient().rpc("challenger_set_schedule", {
    p_season: CURRENT_SEASON,
    p_plan: [
      { id: x.id, event_id: y.eventId, position: y.position, from_event_id: x.eventId },
      { id: y.id, event_id: x.eventId, position: x.position, from_event_id: y.eventId },
    ],
  });
  if (error) return friendly(error, "swap them");
  const names = (b: typeof x) =>
    [b.a, b.b, b.c].filter((v): v is string => Boolean(v)).map((d) => state.djs.get(d)?.name ?? "a DJ");
  const nx = names(x);
  const ny = names(y);
  await recordAudit("challenger.move", { swapped_battles: [nx.join(" vs "), ny.join(" vs ")], battle_a: x.id, battle_b: y.id }, admin);
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return {
    ok: true,
    message: `Swapped nights: ${nx.join(" vs ")} and ${ny.join(" vs ")}. ${
      state.record?.confirmedAt ? emailed(nx.length + ny.length, now) : "Nobody is emailed until the schedule is confirmed."
    }`,
  };
}

/** Move one DJ out of a three-way into another battle, which becomes a three-way. */
export async function moveDjIntoBattle(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const to = String(form.get("battle_id") ?? "");
  if (!UUID.test(dj) || !UUID.test(to)) return { ok: false, message: "Pick the DJ and the battle first." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const from = state.battles.find((x) => [x.a, x.b, x.c].includes(dj));
  const target = state.battles.find((x) => x.id === to);
  if (!from || !target) return { ok: false, message: "That's changed since the page loaded. Reload the page." };
  const name = (id: string | null) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const affected = new Set([from.a, from.b, from.c, target.a, target.b, target.c].filter((v): v is string => Boolean(v)));

  const { error } = await createSupabaseAdminClient().rpc("challenger_move_dj", { p_season: CURRENT_SEASON, p_dj: dj, p_target: to });
  if (error) return friendly(error, "move them");
  await recordAudit(
    "challenger.move",
    { moved_dj: name(dj), into: [name(target.a), name(target.b)].join(" vs "), dj_id: dj, battle_id: to },
    admin,
  );
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return {
    ok: true,
    message: `${name(dj)} is now in a three-way with ${name(target.a)} and ${name(target.b)}. ${
      state.record?.confirmedAt ? emailed(affected.size, now) : ""
    }`.trim(),
  };
}

/** Move a battle one place earlier or later in its night's running order. */
export async function shiftKnockoutBattle(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const id = String(form.get("battle_id") ?? "");
  const dir = String(form.get("dir") ?? "") === "up" ? -1 : 1;
  if (!UUID.test(id)) return { ok: false, message: "Pick a battle first." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const before = normalize(slotsOf(state.battles));
  const from = new Map(before.map((s) => [s.id, s.eventId]));
  const changes = layoutChanges(before, shiftBattle(before, id, dir));
  if (!changes.length) return { ok: true, message: "It can't move any further that way." };
  const { error } = await createSupabaseAdminClient().rpc("challenger_set_schedule", {
    p_season: CURRENT_SEASON,
    p_plan: changes.map((s) => ({ id: s.id, event_id: s.eventId, position: s.position, from_event_id: from.get(s.id) ?? null })),
  });
  if (error) return friendly(error, "change the order");
  refresh();
  return { ok: true, message: dir < 0 ? "Moved one place earlier." : "Moved one place later." };
}

/**
 * A DJ who can't make their night is rescheduled: they join a battle on
 * another night as its third DJ (a three-way). Their opponent either gets
 * someone from a three-way in their place (`fill_dj`), or goes straight
 * through to the Quarter Finals (`walkover`). Out of a three-way, the other
 * two just play head to head.
 */
export async function rescheduleDj(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const to = String(form.get("battle_id") ?? "");
  const fill = String(form.get("fill_dj") ?? "");
  const walkover = String(form.get("walkover") ?? "") === "yes";
  if (!UUID.test(dj) || !UUID.test(to)) return { ok: false, message: "Pick the DJ and the battle they join." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = (id: string | null | undefined) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const from = state.battles.find((x) => [x.a, x.b, x.c].includes(dj));
  const target = state.battles.find((x) => x.id === to);
  const filler = fill ? state.battles.find((x) => [x.a, x.b, x.c].includes(fill)) : null;
  if (!from || !target) return { ok: false, message: "That's changed since the page loaded. Reload the page." };
  const affected = new Set(
    [from.a, from.b, from.c, target.a, target.b, target.c, filler?.a, filler?.b, filler?.c].filter((v): v is string => Boolean(v)),
  );
  const opponent = from.c ? null : from.a === dj ? from.b : from.a;

  const { error } = await createSupabaseAdminClient().rpc("challenger_reschedule_dj", {
    p_season: CURRENT_SEASON,
    p_dj: dj,
    p_target: to,
    p_fill: UUID.test(fill) ? fill : null,
    p_walkover: walkover,
  });
  if (error) return friendly(error, "reschedule them");
  await recordAudit(
    "challenger.move",
    {
      rescheduled_dj: name(dj),
      into: [name(target.a), name(target.b)].join(" vs "),
      ...(UUID.test(fill) ? { filled_by: name(fill) } : {}),
      ...(walkover && opponent ? { straight_through: name(opponent) } : {}),
      dj_id: dj,
      battle_id: to,
    },
    admin,
  );
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  const what = opponent
    ? UUID.test(fill)
      ? ` ${name(fill)} takes their place against ${name(opponent)}.`
      : walkover
        ? ` ${name(opponent)} goes straight through to the Quarter Finals.`
        : ""
    : "";
  return {
    ok: true,
    message: `${name(dj)} is rescheduled into ${name(target.a)} vs ${name(target.b)} (now a three-way).${what} ${
      state.record?.confirmedAt ? emailed(affected.size, now) : ""
    }`.trim(),
  };
}

/**
 * A DJ didn't show up: they're out. Their opponent goes straight through
 * (`through`), or joins another battle as its third DJ (`join`, a three-way).
 * Out of a three-way, the other two play head to head. Works after doors
 * open (door tickets go with the opponent), not once judges' scores are in.
 */
export async function noShow(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const mode = String(form.get("mode") ?? "");
  const to = String(form.get("battle_id") ?? "");
  if (!UUID.test(dj)) return { ok: false, message: "Pick who didn't show up." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = (id: string | null | undefined) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const from = state.battles.find((x) => [x.a, x.b, x.c].includes(dj));
  if (!from) return { ok: false, message: "That's changed since the page loaded. Reload the page." };
  const target = UUID.test(to) ? state.battles.find((x) => x.id === to) : null;
  const rest = [from.a, from.b, from.c].filter((v): v is string => Boolean(v) && v !== dj);
  const affected = new Set([...rest, target?.a, target?.b].filter((v): v is string => Boolean(v)));

  // Neither showed: two half-empty battles become one.
  if (mode === "pair" && !from.c) {
    const other = String(form.get("other_out") ?? "");
    if (!UUID.test(other)) return { ok: false, message: "Pick who else didn't show up." };
    const otherBattle = state.battles.find((x) => [x.a, x.b, x.c].includes(other));
    if (!otherBattle) return { ok: false, message: "That's changed since the page loaded. Reload the page." };
    const keep = [otherBattle.a, otherBattle.b].find((v) => v && v !== other) ?? null;
    const { error: pairError } = await createSupabaseAdminClient().rpc("challenger_pair_no_shows", {
      p_season: CURRENT_SEASON,
      p_out1: dj,
      p_out2: other,
    });
    if (pairError) return friendly(pairError, "save that");
    const outcome = `${name(rest[0])} now battles ${name(keep)} (${name(other)} didn't show either)`;
    await recordAudit("challenger.drop", { stage_name: name(dj), no_show: true, outcome, dj_id: dj }, admin);
    await recordAudit("challenger.drop", { stage_name: name(other), no_show: true, outcome, dj_id: other }, admin);
    refresh();
    const now = state.record?.confirmedAt ? await emailNow() : false;
    return {
      ok: true,
      message: `${name(dj)} and ${name(other)} are out (didn't show). ${name(rest[0])} now battles ${name(keep)}. ${
        state.record?.confirmedAt ? emailed(2, now) : ""
      }`.trim(),
    };
  }

  const { error } = await createSupabaseAdminClient().rpc("challenger_no_show", {
    p_season: CURRENT_SEASON,
    p_dj: dj,
    p_mode: from.c ? "three" : mode,
    p_target: target?.id ?? null,
  });
  if (error) return friendly(error, "save that");
  const outcome = from.c
    ? `${rest.map(name).join(" and ")} play head to head`
    : mode === "through"
      ? `${name(rest[0])} goes straight through`
      : `${name(rest[0])} joins ${name(target?.a)} vs ${name(target?.b)} (now a three-way)`;
  await recordAudit("challenger.drop", { stage_name: name(dj), no_show: true, outcome, dj_id: dj }, admin);
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return {
    ok: true,
    message: `${name(dj)} is out (didn't show). ${outcome}. ${state.record?.confirmedAt ? emailed(affected.size, now) : ""}`.trim(),
  };
}

/**
 * Take a DJ off their battle onto the waiting list (no new night yet). Their
 * opponent: someone from a three-way takes the spot (`fill`), straight
 * through (`through`), or onto the waiting list too (`hold`).
 */
export async function holdDj(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const mode = String(form.get("opp_mode") ?? "");
  const fill = String(form.get("fill_dj") ?? "");
  const note = String(form.get("note") ?? "").slice(0, 200);
  if (!UUID.test(dj)) return { ok: false, message: "Pick the DJ first." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = (id: string | null | undefined) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const from = state.battles.find((x) => [x.a, x.b, x.c].includes(dj));
  if (!from) return { ok: false, message: "That's changed since the page loaded. Reload the page." };
  const filler = UUID.test(fill) ? state.battles.find((x) => [x.a, x.b, x.c].includes(fill)) : null;
  const rest = [from.a, from.b, from.c].filter((v): v is string => Boolean(v) && v !== dj);
  const affected = new Set([...rest, filler?.a, filler?.b, filler?.c].filter((v): v is string => Boolean(v)));

  const { error } = await createSupabaseAdminClient().rpc("challenger_hold_dj", {
    p_season: CURRENT_SEASON,
    p_dj: dj,
    p_opp_mode: from.c ? null : mode,
    p_fill: UUID.test(fill) ? fill : null,
    p_note: note || null,
  });
  if (error) return friendly(error, "save that");
  const opp = from.c ? null : rest[0];
  const outcome = from.c
    ? `${rest.map(name).join(" and ")} play head to head`
    : mode === "fill"
      ? `${name(fill)} takes their place against ${name(opp)}`
      : mode === "through"
        ? `${name(opp)} goes straight through for now`
        : `${name(opp)} is on the waiting list too`;
  await recordAudit("challenger.move", { waiting: name(dj), outcome, dj_id: dj }, admin);
  refresh();
  const now = state.record?.confirmedAt && mode !== "hold" ? await emailNow() : false;
  return {
    ok: true,
    message: `${name(dj)} is on the waiting list. ${outcome}. ${
      state.record?.confirmedAt && affected.size && mode !== "hold" ? emailed(affected.size, now) : ""
    } Place them from "Waiting for a new night" when you know when they can play.`.replace(/\s+/g, " ").trim(),
  };
}

/**
 * Put a waiting DJ back into a battle: into a head-to-head as its third DJ
 * (`join`), into a new battle against another waiting DJ on a night (`pair`),
 * or against a DJ who went straight through (`bye`).
 */
export async function placeHeld(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const mode = String(form.get("mode") ?? "");
  const target = String(form.get("battle_id") ?? "");
  const other = String(form.get("other_dj") ?? "");
  const night = String(form.get("event_id") ?? "");
  if (!UUID.test(dj)) return { ok: false, message: "Pick who you're placing." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = (id: string | null | undefined) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const t = UUID.test(target) ? state.battles.find((x) => x.id === target) : null;

  const { error } = await createSupabaseAdminClient().rpc("challenger_place_held", {
    p_season: CURRENT_SEASON,
    p_dj: dj,
    p_mode: mode,
    p_target: UUID.test(target) ? target : null,
    p_other: UUID.test(other) ? other : null,
    p_event: UUID.test(night) ? night : null,
  });
  if (error) return friendly(error, "place them");
  const outcome =
    mode === "pair"
      ? `${name(dj)} vs ${name(other)} is a new battle`
      : mode === "bye"
        ? `${name(dj)} now battles ${name(t?.a)}`
        : `${name(dj)} joins ${name(t?.a)} vs ${name(t?.b)} (a three-way)`;
  await recordAudit("challenger.move", { placed: name(dj), outcome, dj_id: dj }, admin);
  refresh();
  const now = state.record?.confirmedAt ? await emailNow() : false;
  const n = mode === "pair" ? 2 : mode === "bye" ? 2 : 3;
  return { ok: true, message: `${outcome}. ${state.record?.confirmedAt ? emailed(n, now) : ""}`.trim() };
}

/** A DJ marked out (a no-show who got back in touch) goes onto the waiting list. */
export async function bringBack(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const note = String(form.get("note") ?? "").slice(0, 200);
  if (!UUID.test(dj)) return { ok: false, message: "Pick who's back." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = state.djs.get(dj)?.name ?? "They";
  const { error } = await createSupabaseAdminClient().rpc("challenger_bring_back", { p_season: CURRENT_SEASON, p_dj: dj, p_note: note || null });
  if (error) return friendly(error, "bring them back");
  await recordAudit("challenger.move", { brought_back: name, dj_id: dj }, admin);
  refresh();
  return { ok: true, message: `${name} is back in, on the waiting list. Place them in a battle from "Waiting for a new night".` };
}

/** Every battle on one night (that hasn't started) moves to another night: a cancelled night. */
export async function moveWholeNight(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const fromNight = String(form.get("from") ?? "");
  const toNight = String(form.get("to") ?? "");
  if (!UUID.test(fromNight) || !UUID.test(toNight) || fromNight === toNight) return { ok: false, message: "Pick two different nights." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const moving = state.battles.filter(
    (b) =>
      b.eventId === fromNight &&
      b.b &&
      !b.winner &&
      !b.publishedAt &&
      b.scoreA === null &&
      b.scoreB === null &&
      b.scoreC === null &&
      b.ticketsA + b.ticketsB + b.ticketsC === 0,
  );
  if (!moving.length) return { ok: false, message: "No battles on that night can move (they've started, or there are none)." };
  const start = Math.max(0, ...state.battles.filter((b) => b.eventId === toNight).map((b) => b.position));
  const { error } = await createSupabaseAdminClient().rpc("challenger_set_schedule", {
    p_season: CURRENT_SEASON,
    p_plan: moving
      .sort((x, y) => x.position - y.position)
      .map((b, i) => ({ id: b.id, event_id: toNight, position: start + i + 1, from_event_id: fromNight })),
  });
  if (error) return friendly(error, "move the night");
  await recordAudit("challenger.move", { whole_night: true, from: fromNight, to: toNight, battles: moving.length }, admin);
  refresh();
  const djs = moving.reduce((n, b) => n + (b.c ? 3 : 2), 0);
  const now = state.record?.confirmedAt ? await emailNow() : false;
  return { ok: true, message: `Moved ${moving.length} battles. ${state.record?.confirmedAt ? emailed(djs, now) : ""}`.trim() };
}

/**
 * A DJ didn't show up and a walk-in (not signed up, not in the system) takes
 * their spot tonight: a new DJ record with just their name, in the same
 * battle against the same opponent, checked in. The no-show is out.
 */
export async function walkInDj(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  const walkIn = String(form.get("walk_in_name") ?? "").replace(/\s+/g, " ").trim();
  if (!UUID.test(dj)) return { ok: false, message: "Pick who didn't show up." };
  if (!walkIn) return { ok: false, message: "Type the walk-in DJ's name." };
  if (walkIn.length > 60) return { ok: false, message: "That name is too long (60 characters at most)." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = (id: string | null | undefined) => (id ? (state.djs.get(id)?.name ?? "a DJ") : "");
  const from = state.battles.find((x) => [x.a, x.b, x.c].includes(dj));
  if (!from) return { ok: false, message: "That's changed since the page loaded. Reload the page." };
  const rest = [from.a, from.b, from.c].filter((v): v is string => Boolean(v) && v !== dj);

  const { data: made, error } = await createSupabaseAdminClient().rpc("challenger_walk_in", {
    p_season: CURRENT_SEASON,
    p_dj: dj,
    p_name: walkIn,
    p_by: admin.email ?? null,
  });
  if (error) return friendly(error, "add the walk-in");
  await recordAudit("challenger.drop", { stage_name: name(dj), no_show: true, outcome: `${walkIn} (walk-in) takes their place`, dj_id: dj }, admin);
  refresh();
  revalidatePath("/admin/knockout-checkin");
  revalidatePath("/door");
  revalidatePath("/admin/djs");
  const now = state.record?.confirmedAt ? await emailNow() : false;
  const token = (made as { profile_token?: string } | null)?.profile_token;
  const host = (await headers()).get("host") ?? "opendecks.taverndenver.com";
  return {
    ok: true,
    message: `${name(dj)} is out (didn't show). ${walkIn} takes their place against ${rest.map(name).join(" and ")}, and is checked in. ${
      state.record?.confirmedAt && rest.length ? emailed(rest.length, now) : ""
    }`.trim(),
    ...(token ? { profile: { link: `https://${host}/profile/${token}`, name: walkIn } } : {}),
  };
}

/**
 * "Publish changes": the battles as they stand now are final. Each DJ whose
 * battle changed since their last email gets one, an hour from now: their new
 * night and opponent, straight through, on the waiting list, or out.
 */
export async function publishChanges(): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const { publishKnockoutChanges, PUBLISH_DELAY_MS, sendsAt } = await import("@/lib/s2-challenger-mail");
  const due = Date.now() + PUBLISH_DELAY_MS;
  let changes;
  try {
    changes = await publishKnockoutChanges(createSupabaseAdminClient(), due);
  } catch {
    return { ok: false, message: "Couldn't publish. Reload the page and try again." };
  }
  const told = changes.filter((c) => c.emailed);
  await recordAudit("challenger.publish_changes", { djs: told.map((c) => `${c.stageName}: ${c.what}`) }, admin);
  refresh();
  const at = new Date(sendsAt(due)).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" });
  return {
    ok: true,
    message: told.length
      ? `Published. ${told.length === 1 ? "1 DJ gets" : `${told.length} DJs get`} an email at about ${at}.`
      : "Published. Nobody needed an email.",
  };
}

/**
 * A DJ on the waiting list is out (didn't show, disqualified): off the list
 * and marked out. They hear once changes are published. "Bring them back"
 * undoes it.
 */
export async function dropWaiting(_prev: ChangeResult, form: FormData): Promise<ChangeResult> {
  const admin = await getAdminUser();
  if (!admin) return SIGNED_OUT;
  const dj = String(form.get("dj_id") ?? "");
  if (!UUID.test(dj)) return { ok: false, message: "Pick who's out." };
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, message: state.error };
  const name = state.djs.get(dj)?.name ?? "They";
  const { error } = await createSupabaseAdminClient().rpc("challenger_drop_held", { p_season: CURRENT_SEASON, p_dj: dj });
  if (error) return friendly(error, "mark them out");
  await recordAudit("challenger.drop", { stage_name: name, from_waiting: true, outcome: "out of the Knockouts", dj_id: dj }, admin);
  refresh();
  return {
    ok: true,
    message: `${name} is out. ${state.record?.confirmedAt ? emailed(1, false) : ""} Changed your mind? Use "Bring them back".`.replace("  ", " "),
  };
}
