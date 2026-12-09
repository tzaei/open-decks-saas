"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { roundColumns, isMissingSchema, listRounds, roundsWithScores } from "@/lib/rounds-data";
import {
  autoSplit,
  layoutChanges,
  moveBattle,
  normalize,
  seedChallengers,
  settledTieOrder,
  shiftBattle,
  type Slot,
} from "@/lib/s2-challengers";
import {
  CHALLENGERS_OFF_MESSAGE,
  loadAdminChallengers,
  loadChallengerNights,
  loadDrawResults,
  type AdminBattle,
} from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Season setup → Knockouts, Quarter & Semi Finals and The Final Remix.
 *
 * Owner (superadmin) only: these decide who plays whom and who goes through.
 * Every multi-row change goes to one database function (migration 0043) that
 * does it under a lock, in one transaction, and refuses anything out of
 * order; this file works out the change and explains refusals in plain words.
 */

export type SetupResult = { ok: boolean; message: string } | null;

const OWNER_ONLY: SetupResult = { ok: false, message: "This needs the owner account." };

function friendly(error: { code?: string; message?: string }, what: string): SetupResult {
  if (isMissingSchema(error)) return { ok: false, message: CHALLENGERS_OFF_MESSAGE };
  // Refusals written for staff by the database functions.
  if (error.code === "P0001" || error.code === "23514") return { ok: false, message: error.message ?? `Couldn't ${what}.` };
  return { ok: false, message: `Couldn't ${what}: ${error.message}` };
}

function refresh() {
  revalidatePath("/admin/season");
  revalidatePath("/admin/tonight");
  revalidatePath("/admin/events");
  revalidatePath("/admin/email", "layout");
  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/knockouts");
  revalidatePath("/djs/[slug]", "page");
}

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/* ------------------------------------------------------------- lock */

/**
 * Lock the battles: the seed list is worked out again from the results as
 * they stand now, with the tie order the owner picked, and refused if it
 * differs from the preview they confirmed (`expect`).
 */
export async function lockChallengers(_prev: SetupResult, form: FormData): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const order = list(form.get("order"));
  const expect = list(form.get("expect"));
  const now = Date.now();
  const [state, results] = await Promise.all([loadAdminChallengers(CURRENT_SEASON), loadDrawResults(CURRENT_SEASON, now)]);
  if (!state.ready) return { ok: false, message: state.error };
  if (state.record?.lockedAt) return { ok: false, message: "The battles are already locked." };
  if (!results.ready) return { ok: false, message: `Couldn't read the Open Decks nights: ${results.error}` };
  const open = results.nights.filter((n) => n.open);
  if (open.length) {
    return {
      ok: false,
      message: `Not yet: voting for ${open.map((n) => n.label).join(", ")} isn't over. Lock the battles once every Open Decks night's voting has closed.`,
    };
  }
  if (results.unplaced.length) {
    return {
      ok: false,
      message: `${results.unplaced.map((d) => d.stageName).join(", ")} ${results.unplaced.length === 1 ? "is" : "are"} still in but not on any Open Decks night, so can't be seeded.`,
    };
  }
  const seeding = seedChallengers(results.nights, order);
  if (seeding.problem) return { ok: false, message: seeding.problem };
  if (seeding.seeds.map((s) => s.djId).join(",") !== expect.join(",")) {
    return { ok: false, message: "The results changed since you looked. Have another look, then lock them." };
  }
  // Every tie as it was seeded, the admin's picks and the draw's alike, so
  // the record shows exactly how each one was settled.
  const tieOrder = settledTieOrder(seeding);
  const { data, error } = await createSupabaseAdminClient().rpc("challenger_lock", {
    p_season: CURRENT_SEASON,
    p_seeds: seeding.seeds.map((s) => ({ seed: s.seed, dj_id: s.djId, event_id: s.eventId, place: s.place, votes: s.votes })),
    p_tie_order: tieOrder,
    p_by: admin.email ?? "unknown",
  });
  if (error) return friendly(error, "lock the battles");
  const r = (data ?? {}) as { battles?: number; three_way?: boolean };
  await recordAudit("challenger.lock", { season: CURRENT_SEASON, seeds: seeding.seeds.map((s) => s.djId), tie_order: tieOrder, by_draw: seeding.unresolved }, admin);
  // One tap does the lot: the battles go straight onto the Knockout nights,
  // spread the recommended way, so all that's left is to look and Confirm.
  const spread = await splitBattles();
  refresh();
  const count = `${seeding.seeds.length} DJs, ${r.battles ?? Math.floor(seeding.seeds.length / 2)} battles${(r.three_way ?? seeding.seeds.length % 2 === 1) ? " (the three lowest seeds in one three-way)" : ""}`;
  return {
    ok: true,
    message: spread?.ok
      ? `Locked and spread across the Knockout nights: ${count}. Look it over, then tap Confirm to email every DJ.`
      : `Locked: ${count}. ${spread?.message ?? ""}`,
  };
}

export async function unlockChallengers(): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const { error } = await createSupabaseAdminClient().rpc("challenger_unlock", { p_season: CURRENT_SEASON });
  if (error) return friendly(error, "unlock the battles");
  await recordAudit("challenger.unlock", { season: CURRENT_SEASON }, admin);
  refresh();
  return { ok: true, message: "Unlocked. The pairings are off the website until you lock them again." };
}

/* ---------------------------------------------------------- schedule */

const played = (b: AdminBattle) => b.b !== null;
const slotsOf = (battles: AdminBattle[]): Slot[] =>
  battles.filter(played).map((b) => ({ id: b.id, eventId: b.eventId, position: b.position }));

/** Send a new layout: only what changed, each with the night the admin saw it on. */
async function sendLayout(battles: AdminBattle[], after: Slot[]): Promise<{ error: SetupResult } | { moved: number; changed: number }> {
  const before = slotsOf(battles);
  const from = new Map(before.map((s) => [s.id, s.eventId]));
  const changes = layoutChanges(before, after);
  if (!changes.length) return { moved: 0, changed: 0 };
  const { data, error } = await createSupabaseAdminClient().rpc("challenger_set_schedule", {
    p_season: CURRENT_SEASON,
    p_plan: changes.map((s) => ({ id: s.id, event_id: s.eventId, position: s.position, from_event_id: from.get(s.id) ?? null })),
  });
  if (error) return { error: friendly(error, "change the schedule") };
  return { moved: Number(data ?? 0), changed: changes.length };
}

async function lockedState(): Promise<{ error: SetupResult } | { state: Extract<Awaited<ReturnType<typeof loadAdminChallengers>>, { ready: true }> }> {
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { error: { ok: false, message: state.error } };
  if (!state.record?.lockedAt) return { error: { ok: false, message: "Lock the battles first." } };
  return { state };
}

/**
 * Split the battles evenly across the Knockout nights to come, in seed
 * order (the top seeds' battles on the first night). Only before the
 * schedule is confirmed; after that, move battles one at a time.
 */
export async function splitBattles(): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const got = await lockedState();
  if ("error" in got) return got.error;
  const { state } = got;
  if (state.record!.confirmedAt) {
    return { ok: false, message: "The schedule is confirmed, so it can't be redone in one go. Move battles one at a time instead." };
  }
  const now = Date.now();
  const nights = (await loadChallengerNights(CURRENT_SEASON)).filter(
    (n) => !n.published && !n.hidden && Date.parse(n.startsAt) > now - 12 * 3600_000,
  );
  if (!nights.length) {
    return { ok: false, message: "There are no Knockout nights on the Calendar yet. Add them there (type: Knockout night), then come back." };
  }
  const order = state.battles.filter(played).sort((a, b) => a.seedA - b.seedA).map((b) => b.id);
  const r = await sendLayout(state.battles, autoSplit(order, nights.map((n) => n.id)));
  if ("error" in r) return r.error;
  await recordAudit("challenger.split", { season: CURRENT_SEASON, nights: nights.map((n) => n.id) }, admin);
  refresh();
  return { ok: true, message: `Spread over ${nights.length} night${nights.length === 1 ? "" : "s"}: the top DJs are shared out and each night starts with its best battle. Move any battle below if you need to.` };
}

/** Move one battle to another Knockout night (to the end of its order). */
export async function moveBattleAction(_prev: SetupResult, form: FormData): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const id = String(form.get("battle_id") ?? "");
  const to = String(form.get("event_id") ?? "") || null;
  const got = await lockedState();
  if ("error" in got) return got.error;
  const { state } = got;
  const battle = state.battles.find((b) => b.id === id && played(b));
  if (!battle) return { ok: false, message: "That battle isn't there any more. Reload the page." };
  if (battle.eventId === to) return { ok: true, message: "It's already on that night." };
  const r = await sendLayout(state.battles, moveBattle(slotsOf(state.battles), id, to));
  if ("error" in r) return r.error;
  await recordAudit("challenger.move", { battle_id: id, from: battle.eventId, to }, admin);
  refresh();
  return {
    ok: true,
    message: state.record!.confirmedAt
      ? "Moved. Both DJs get an email with the new day within the hour."
      : "Moved.",
  };
}

/** Swap one battle with its neighbour on the same night. */
export async function shiftBattleAction(_prev: SetupResult, form: FormData): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const id = String(form.get("battle_id") ?? "");
  const dir = String(form.get("dir") ?? "") === "up" ? -1 : 1;
  const got = await lockedState();
  if ("error" in got) return got.error;
  const slots = normalize(slotsOf(got.state.battles));
  const r = await sendLayout(got.state.battles, shiftBattle(slots, id, dir));
  if ("error" in r) return r.error;
  refresh();
  return { ok: true, message: r.changed ? "Moved." : "It can't move any further." };
}

/** The schedule is final: the DJs get their battle emails within the hour. */
export async function confirmSchedule(): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const { data, error } = await createSupabaseAdminClient().rpc("challenger_confirm", {
    p_season: CURRENT_SEASON,
    p_by: admin.email ?? "unknown",
  });
  if (error) return friendly(error, "confirm the schedule");
  const n = Number((data as { djs?: number } | null)?.djs ?? 0);
  // The confirmed schedule is published as it stands: everyone's battle email is due now.
  try {
    const { publishKnockoutChanges } = await import("@/lib/s2-challenger-mail");
    await publishKnockoutChanges(createSupabaseAdminClient(), Date.now());
  } catch {
    // Picked up by "Publish changes" on DJ check-in if this didn't save.
  }
  await recordAudit("challenger.confirm", { season: CURRENT_SEASON, djs: n }, admin);
  refresh();
  return {
    ok: true,
    message: `Confirmed. ${n ? `All ${n} DJs get` : "Every DJ gets"} an email with their night within the hour, and the schedule is on the website now.`,
  };
}

/* ------------------------------------- quarter & semi finals, and final */

const STANDARD_KNOCKOUT = {
  kind: "scored" as const,
  judges: 3,
  judgeMax: 10,
  crowdMax: 0,
  votePointsMax: 0,
  advanceMode: "top_n" as const,
  minScore: null,
  savesMax: 3,
  notes: null,
};

/** "How many go through" for one Quarter / Semi Final round (its top N). */
export async function setGoThrough(_prev: SetupResult, form: FormData): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const id = String(form.get("id") ?? "");
  const raw = String(form.get("count") ?? "").trim();
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || n < 1 || n > 200) return { ok: false, message: "Type a whole number, like 12." };
  const rounds = await listRounds(CURRENT_SEASON);
  if (!rounds.ready) return { ok: false, message: rounds.error };
  const round = rounds.rounds.find((r) => r.id === id);
  if (!round || round.kind !== "scored") return { ok: false, message: "That round isn't there any more. Reload the page." };
  if (round.advanceMode === "top_n" && round.advanceCount === n) return { ok: true, message: "That's what it is already." };
  try {
    if ((await roundsWithScores([id])).has(id)) {
      return { ok: false, message: `${round.name} has been scored already, so how many go through is locked.` };
    }
  } catch {
    // The database refuses too.
  }
  const { error } = await createSupabaseAdminClient()
    .from("season_rounds")
    .update({ advance_mode: "top_n", advance_count: n, min_score: null })
    .eq("id", id)
    .eq("season", CURRENT_SEASON);
  if (error) return friendly(error, "save that");
  await recordAudit("round.update", { id, advance_count: n }, admin);
  refresh();
  return { ok: true, message: `Saved: top ${n} go through ${round.name}.` };
}

/** Add a Quarter / Semi Final round, just before The Final Remix: "Finals round 3 · top 6 go through". */
export async function addKnockoutRound(): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const rounds = await listRounds(CURRENT_SEASON);
  if (!rounds.ready) return { ok: false, message: rounds.error };
  const scored = rounds.rounds.filter((r) => r.kind === "scored");
  const last = scored.at(-1);
  const count = Math.max(2, Math.floor((last?.advanceCount ?? 12) / 2));
  const name = `Finals round ${scored.length + 1}`;
  const final = rounds.rounds.find((r) => r.kind === "final");
  const position = final ? final.position : Math.max(0, ...rounds.rounds.map((r) => r.position)) + 1;
  const supabase = createSupabaseAdminClient();
  // Make room before the final: everything from its place on moves down one.
  for (const r of [...rounds.rounds].filter((x) => x.position >= position).sort((a, b) => b.position - a.position)) {
    const { error } = await supabase.from("season_rounds").update({ position: r.position + 1 }).eq("id", r.id).eq("season", CURRENT_SEASON);
    if (error) return friendly(error, "make room for it");
  }
  const { error } = await supabase
    .from("season_rounds")
    .insert({ ...roundColumns({ ...STANDARD_KNOCKOUT, name, advanceCount: count }), season: CURRENT_SEASON, position });
  if (error) return friendly(error, "add that round");
  await recordAudit("round.create", { season: CURRENT_SEASON, name, advance_count: count }, admin);
  refresh();
  return { ok: true, message: `Added “${name}” (top ${count} go through). Give it a night on the Calendar (type: Quarter / Semi Final).` };
}

/** How many play The Final Remix: the last Quarter / Semi Final round's "go through" number. */
export async function setFinalists(_prev: SetupResult, form: FormData): Promise<SetupResult> {
  if (!(await getSuperadminUser())) return OWNER_ONLY;
  const rounds = await listRounds(CURRENT_SEASON);
  if (!rounds.ready) return { ok: false, message: rounds.error };
  const last = rounds.rounds.filter((r) => r.kind === "scored").at(-1);
  if (!last) return { ok: false, message: "Add a Quarter / Semi Final round first: the finalists are the top of the last one." };
  const f = new FormData();
  f.set("id", last.id);
  f.set("count", String(form.get("count") ?? ""));
  const r = await setGoThrough(null, f);
  return r?.ok ? { ok: true, message: `Saved: ${String(form.get("count")).trim()} DJs play The Final Remix.` } : r;
}

/** Add The Final Remix round when the season has none. */
export async function addFinalRemix(): Promise<SetupResult> {
  const admin = await getSuperadminUser();
  if (!admin) return OWNER_ONLY;
  const rounds = await listRounds(CURRENT_SEASON);
  if (!rounds.ready) return { ok: false, message: rounds.error };
  if (rounds.rounds.some((r) => r.kind === "final")) return { ok: false, message: "The Final Remix is already set up." };
  const { error } = await createSupabaseAdminClient()
    .from("season_rounds")
    .insert({
      ...roundColumns({ ...STANDARD_KNOCKOUT, kind: "final", name: "The Final Remix", advanceCount: 1, savesMax: 0 }),
      season: CURRENT_SEASON,
      position: Math.max(0, ...rounds.rounds.map((r) => r.position)) + 1,
    });
  if (error) return friendly(error, "add The Final Remix");
  await recordAudit("round.create", { season: CURRENT_SEASON, name: "The Final Remix" }, admin);
  refresh();
  return { ok: true, message: "Added The Final Remix. Give it a night on the Calendar (type: The Final Remix)." };
}
