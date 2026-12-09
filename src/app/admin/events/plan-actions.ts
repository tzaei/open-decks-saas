"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { denverToday, toDenverISO } from "@/lib/dates";
import { DEFAULT_DOORS, DEFAULT_ROOM, DEFAULT_STARTS, nightSlug } from "@/lib/night-types";
import type { Round, RoundRules } from "@/lib/rounds";
import { ROUNDS_OFF_MESSAGE, isMissingSchema, listRounds, roundColumns } from "@/lib/rounds-data";
import {
  MAX_PLANNED_NIGHTS,
  STAGE_KIND,
  formatProblems,
  nightTimes,
  type FormatNight,
  type PlanExisting,
  type Stage,
} from "@/lib/season-plan";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type PlanResult = { ok: boolean; message: string } | null;

const HHMM = /^\d{2}:\d{2}$/;
const STAGES: Stage[] = ["open_decks", "challenger", "knockout", "final"];

/** The judging rules a new round starts with: 3 judges out of 10, judges only. Editable in Season setup. */
function rules(kind: "draw" | "scored" | "final", name: string, goThrough: number | null): RoundRules {
  if (kind === "draw") {
    return { name, kind, judges: null, judgeMax: null, crowdMax: 0, votePointsMax: 0, advanceMode: null, advanceCount: null, minScore: null, savesMax: 0, notes: null };
  }
  return {
    name,
    kind,
    judges: 3,
    judgeMax: 10,
    crowdMax: 0,
    votePointsMax: 0,
    advanceMode: "top_n",
    advanceCount: kind === "final" ? 1 : goThrough,
    minScore: null,
    savesMax: kind === "final" ? 0 : 3,
    notes: null,
  };
}

/**
 * Plan the season: add the planned nights in the owner's format, making
 * whatever Season setup needs for them first (the Open Decks nights' round,
 * a Quarter / Semi Final round for each of those nights with its "go through" number, and
 * The Final Remix). Nights already on the calendar are never added again.
 */
export async function createSeasonPlan(_prev: PlanResult, form: FormData): Promise<PlanResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };
  const doors = String(form.get("doors") ?? "").trim() || DEFAULT_DOORS;
  const starts = String(form.get("starts") ?? "").trim() || DEFAULT_STARTS;
  if (!HHMM.test(doors) || !HHMM.test(starts)) return { ok: false, message: "Doors and start need a time, like 8:00 PM." };
  if (starts < doors) return { ok: false, message: "The show can't start before doors open." };
  const hidden = form.get("hidden") === "on";

  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("nights") ?? "[]"));
  } catch {
    return { ok: false, message: "That list didn't come through. Reload the page and try again." };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, message: "There are no nights in the list." };
  if (raw.length > MAX_PLANNED_NIGHTS) return { ok: false, message: `That's more than ${MAX_PLANNED_NIGHTS} nights. Add them in two goes.` };

  const nights: FormatNight[] = [];
  for (const [i, item] of raw.entries()) {
    const o = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const stage = STAGES.find((s) => s === o.stage);
    if (!stage) return { ok: false, message: "A night in the list has no stage. Reload the page and try again." };
    const label = String(o.label ?? "").trim().replace(/\s+/g, " ");
    if (label.length > 80) return { ok: false, message: `“${label.slice(0, 30)}…” is too long a name. Keep it under 80 letters.` };
    const goThrough = Number(o.goThrough);
    nights.push({
      key: `n${i}`,
      date: String(o.date ?? "").trim(),
      label,
      kind: STAGE_KIND[stage],
      stage,
      ...(stage === "knockout" ? { knockout: { index: Number(o.index ?? i), goThrough } } : {}),
    });
  }

  const supabase = createSupabaseAdminClient();
  const today = denverToday(new Date());
  const startOfToday = toDenverISO(`${today}T00:00`);
  const { data: onCalendar, error: readError } = await supabase
    .from("events")
    .select("id, label, kind, starts_at, round_id, status")
    .or(`season.eq.${CURRENT_SEASON},starts_at.gte.${startOfToday}`);
  if (readError) return { ok: false, message: `Couldn't read the calendar: ${readError.message}` };
  const existing: PlanExisting[] = (onCalendar ?? []).map((e) => ({
    id: e.id as string,
    date: denverToday(new Date(e.starts_at as string)),
    label: e.label as string,
    kind: e.kind as string,
    roundId: (e.round_id as string | null) ?? null,
    cancelled: e.status === "cancelled",
  }));
  const problems = formatProblems(nights, existing, today);
  const bad = nights.find((n) => problems.has(n.key));
  if (bad) return { ok: false, message: `${bad.label || "A night"} (${bad.date || "no date"}): ${problems.get(bad.key)} Nothing was added.` };

  // ------------------------------------------------ Season setup first
  const listed = await listRounds(CURRENT_SEASON);
  if (!listed.ready) return { ok: false, message: listed.error };
  const rounds: Round[] = [...listed.rounds].sort((a, b) => a.position - b.position);
  const usedRounds = new Set(existing.filter((e) => !e.cancelled && e.roundId).map((e) => e.roundId!));
  const owner = await getSuperadminUser();
  const needOwner = () => ({ ok: false, message: "Setting up the Quarter & Semi Finals and The Final Remix needs the owner account. Ask an owner to plan the season, or add Open Decks and Knockout nights only." });
  let nextPos = Math.max(0, ...rounds.map((r) => r.position)) + 1;
  const created: string[] = [];

  async function addRound(r: RoundRules): Promise<Round | { error: string }> {
    const { data, error } = await supabase
      .from("season_rounds")
      .insert({ ...roundColumns(r), season: CURRENT_SEASON, position: nextPos++ })
      .select("id, position")
      .single();
    if (error || !data) return { error: isMissingSchema(error) ? ROUNDS_OFF_MESSAGE : `Couldn't set up “${r.name}”: ${error?.message}` };
    created.push(r.name);
    const round = { ...r, id: data.id as string, season: CURRENT_SEASON, position: data.position as number } as Round;
    rounds.push(round);
    return round;
  }

  const roundFor = new Map<string, string | null>();
  // Open Decks nights share one round.
  if (nights.some((n) => n.stage === "open_decks")) {
    let draw = rounds.find((r) => r.kind === "draw");
    if (!draw) {
      if (!owner) return needOwner();
      const made = await addRound(rules("draw", "Open Decks nights", null));
      if ("error" in made) return { ok: false, message: made.error };
      draw = made;
    }
    for (const n of nights.filter((x) => x.stage === "open_decks")) roundFor.set(n.key, draw.id);
  }
  // Each Quarter / Semi Final night gets a round of its own, named like the night, with its number.
  const free = rounds.filter((r) => r.kind === "scored" && !usedRounds.has(r.id));
  const kos = nights.filter((n) => n.stage === "knockout").sort((a, b) => a.knockout!.index - b.knockout!.index);
  for (const [i, n] of kos.entries()) {
    const goThrough = n.knockout!.goThrough;
    let round = free[i];
    if (!owner) return needOwner();
    if (round) {
      if (round.advanceMode !== "top_n" || round.advanceCount !== goThrough) {
        const { error } = await supabase
          .from("season_rounds")
          .update({ advance_mode: "top_n", advance_count: goThrough, min_score: null })
          .eq("id", round.id)
          .eq("season", CURRENT_SEASON);
        if (error) return { ok: false, message: `Couldn't set how many go through ${round.name}: ${error.message}. Nothing was added.` };
      }
    } else {
      const scoredSoFar = rounds.filter((r) => r.kind === "scored").length;
      const made = await addRound(rules("scored", n.label.trim() || `Finals round ${scoredSoFar + 1}`, goThrough));
      if ("error" in made) return { ok: false, message: made.error };
      round = made;
    }
    roundFor.set(n.key, round.id);
  }
  // The Final Remix.
  const finalNight = nights.find((n) => n.stage === "final");
  if (finalNight) {
    let final = rounds.find((r) => r.kind === "final");
    if (final && usedRounds.has(final.id)) {
      return { ok: false, message: "The Final Remix is already on the calendar. Take it out of the list. Nothing was added." };
    }
    if (!final) {
      if (!owner) return needOwner();
      const made = await addRound(rules("final", "The Final Remix", 1));
      if ("error" in made) return { ok: false, message: made.error };
      final = made;
    }
    roundFor.set(finalNight.key, final.id);
  }
  // Keep Season setup in the format's order: Open Decks, Quarter & Semi Finals, the final.
  if (created.length) {
    const rank = (r: Round) => (r.kind === "draw" ? 0 : r.kind === "scored" ? 1 : 2);
    const ordered = [...rounds].sort((a, b) => rank(a) - rank(b) || a.position - b.position);
    for (const [k, r] of ordered.entries()) {
      if (r.position !== k + 1) await supabase.from("season_rounds").update({ position: k + 1 }).eq("id", r.id).eq("season", CURRENT_SEASON);
    }
  }

  // ------------------------------------------------ the nights
  const dates = nights.map((n) => n.date).sort();
  const { data: slugRows } = await supabase.from("events").select("slug").gte("slug", dates[0]!).lte("slug", `${dates.at(-1)!}~`);
  const slugs = new Set((slugRows ?? []).map((r) => r.slug as string));
  const rows: Record<string, unknown>[] = [];
  for (const n of nights) {
    const times = nightTimes(n.date, doors, starts);
    if (!times) return { ok: false, message: `${n.label}: that date or time doesn't work. Nothing was added.` };
    const base = nightSlug(n.date, n.kind);
    let slug = base;
    for (let k = 2; slugs.has(slug); k++) slug = `${base}-${k}`;
    slugs.add(slug);
    rows.push({
      slug,
      kind: n.kind,
      label: n.label,
      starts_at: times.startsAt,
      doors_at: times.doorsAt,
      room: DEFAULT_ROOM,
      hidden,
      season: CURRENT_SEASON,
      round_id: roundFor.get(n.key) ?? null,
    });
  }
  const { error } = await supabase.from("events").insert(rows);
  if (error) {
    if (isMissingSchema(error)) return { ok: false, message: ROUNDS_OFF_MESSAGE };
    if (error.code === "23505") return { ok: false, message: "Someone added a night at the same moment. Reload the page and try again. Nothing was added." };
    const why = error.code === "23514" || error.code === "P0001" ? error.message : `Couldn't add them: ${error.message}`;
    return { ok: false, message: `${why} Nothing was added.` };
  }
  await recordAudit(
    "event.create",
    { planned: rows.map((r) => ({ label: r.label, kind: r.kind, date: String(r.starts_at).slice(0, 10) })), rounds_created: created },
    admin,
  );
  revalidatePath("/admin/events");
  revalidatePath("/admin/season");
  revalidatePath("/admin");
  revalidatePath("/shows");
  revalidatePath("/");
  return {
    ok: true,
    message: `Added ${rows.length} night${rows.length === 1 ? "" : "s"} to the calendar${hidden ? " (hidden from the website for now)" : ""}.${
      created.length ? ` Season setup now has ${created.join(", ")}.` : ""
    }`,
  };
}
