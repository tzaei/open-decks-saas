import "server-only";

import type { PublicResult } from "./knockout-data";
import { drawSecondSet, type SemiDraw } from "./semi-final";
import { publishedResults, semiFinal } from "./semi-final-data";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * The knockout nights after October 7, one at a time.
 *
 * Each is drawn from the night before it: everybody whose win or save there
 * is published, ranked on that night's score, highest against lowest and
 * meeting in the middle. Derived rather than stored, like every round before,
 * so the draw can never name somebody the board has not.
 */

export type LaterRound = SemiDraw & {
  eventId: string;
  /** "Knockout Round of 16". */
  name: string;
  /** "Wednesday, October 14". */
  label: string;
  /** "Oct 14 · Doors 8 PM". */
  when: string;
  /** The night after this one, by date. */
  nextOn: string | null;
  /** The night this one was drawn from, for the meta line: "Oct 7". */
  fromShort: string;
  results: Record<string, PublicResult>;
  /** Published wins and saves on this night: who goes on. */
  throughIds: string[];
  /**
   * Through, but not playing this night: they play off for a place at the
   * start of the next one.
   */
  deferred: (SemiDraw["seeds"][number])[];
  problem: string | null;
};

export const ROUND_OF_16 = "Knockout Round of 16";

/*
 * October 14, as it was actually run.
 *
 * Degrees, DJ JT and KAIZEN were booked to play weddings that night. They
 * stay in, and play off at the start of October 21 for the last place in the
 * eight. Bender was brought back as a save to keep the night full. The five
 * matches nobody was missing from are exactly as drawn; the four DJs left
 * without an opponent were re-paired highest against lowest. Match numbers
 * follow the original draw so the letters already sent still line up.
 */
const R16_DEFERRED = ["degrees", "dj-jt", "kaizen"];
const R16_BROUGHT_BACK = ["bender"];
const R16_PAIRS: [string, string][] = [
  ["da-ra", "tldr"],
  ["dead-connection", "enve-won"],
  ["refocuz", "sevz"],
  ["altitude", "evasive"],
  ["fader-breaker", "nocturnxl"],
  ["the-kid-frankie", "bender"],
  ["ty", "vialobo"],
];

const goesOn = (r: PublicResult | undefined) => r?.advanced === true || r?.saved === true;

export async function roundOf16(): Promise<LaterRound | null> {
  const supabase = createSupabaseAdminClient();
  const [semi, { data: event }] = await Promise.all([
    semiFinal(),
    supabase.from("events").select("id, label, starts_at").eq("label", ROUND_OF_16).maybeSingle(),
  ]);
  if (!semi || !event?.starts_at) return null;

  const { data: after } = await supabase
    .from("events")
    .select("starts_at")
    .eq("hidden", false)
    .neq("status", "cancelled")
    .gt("starts_at", event.starts_at as string)
    .order("starts_at")
    .limit(1);

  const iso = event.starts_at as string;
  const base = {
    eventId: event.id as string,
    name: ROUND_OF_16,
    label: longNight(iso),
    when: shortNight(iso),
    nextOn: after?.[0]?.starts_at ? longNight(after[0].starts_at as string) : null,
    fromShort: "Oct 7",
  };

  const entrant = (s: (typeof semi.seeds)[number], brought = false) => ({
    ...s,
    how: (brought || semi.results[s.id]?.saved ? "saved" : "won") as "saved" | "won",
    firstSet: semi.results[s.id]?.total ?? 0,
  });
  const through = semi.seeds.filter((s) => semi.secondSetIds.includes(s.id));
  const field = [
    ...through.filter((s) => !R16_DEFERRED.includes(s.slug) && !R16_BROUGHT_BACK.includes(s.slug)).map((s) => entrant(s)),
    ...semi.seeds.filter((s) => R16_BROUGHT_BACK.includes(s.slug)).map((s) => entrant(s, true)),
  ];

  let draw: SemiDraw;
  let deferred: SemiDraw["seeds"] = [];
  try {
    /*
     * Seeds stay as originally drawn from the full sixteen, so a card reads as
     * the draw everybody was sent, with three swaps, not a re-seed that only
     * half happened. Bender came in as a save and has no seed (0).
     */
    const original = new Map(
      through
        .filter((s) => !R16_BROUGHT_BACK.includes(s.slug))
        .map((s) => entrant(s))
        .sort((a, b) => b.firstSet - a.firstSet || a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }))
        .map((s, i) => [s.slug, i + 1] as const),
    );
    const seeded = drawSecondSet(field).seeds.map((s) => ({ ...s, seed: original.get(s.slug) ?? 0 }));
    const bySlug = new Map(seeded.map((s) => [s.slug, s]));
    const matches = R16_PAIRS.map(([a, b], i) => {
      const top = bySlug.get(a);
      const bottom = bySlug.get(b);
      if (!top || !bottom) throw new Error(`Round of 16 pairing ${a} vs ${b} is missing a DJ`);
      return { number: i + 1, top, bottom };
    });
    if (matches.length * 2 !== seeded.length) {
      throw new Error(`${seeded.length} in the Round of 16 field but ${matches.length} matches`);
    }
    draw = { seeds: seeded, matches };
    // Three of them, so ranked rather than paired: pairing refuses an odd field.
    deferred = through
      .filter((s) => R16_DEFERRED.includes(s.slug))
      .map((s) => entrant(s))
      // No order among them: alphabetical, so nobody reads a ranking into it.
      .sort((a, b) => a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }))
      .map((s) => ({ ...s, total: s.firstSet, seed: original.get(s.slug) ?? 0 }));
  } catch (error) {
    return {
      seeds: [], matches: [], results: {}, throughIds: [], deferred: [], ...base,
      problem: error instanceof Error ? error.message : "Cannot draw the Round of 16.",
    };
  }
  const results = await publishedResults(event.id as string);
  return {
    ...draw,
    ...base,
    results,
    throughIds: draw.seeds.filter((s) => goesOn(results[s.id])).map((s) => s.id),
    deferred,
    problem: null,
  };
}

/** Where one competitor stands on this night, from published results only. */
export function laterStanding(
  round: LaterRound | null,
  djId: string,
): "playing" | "through" | "out" | "deferred" | null {
  if (round?.deferred.some((s) => s.id === djId)) return "deferred";
  if (!round || !round.seeds.some((s) => s.id === djId)) return null;
  if (round.throughIds.includes(djId)) return "through";
  const r = round.results[djId];
  if (r && r.advanced === false && !r.saved) return "out";
  return "playing";
}

function longNight(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver", weekday: "long", month: "long", day: "numeric",
  });
}

function shortNight(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { timeZone: "America/Denver", month: "short", day: "numeric" })} · Doors ${d
    .toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" })
    .replace(":00", "")}`;
}

export const QF_LABEL = "Knockout Quarter-Final";
export const QF_PLAYOFF_LABEL = "Knockout Quarter-Final Play-off";

/** How many go through from the October 21 points night. Four until October 25. */
export const QF_PLACES = 6;

/** One DJ on a points night: their seed for display, how they got here. */
export type PointsEntrant = SemiDraw["seeds"][number];

export type PointsStage = {
  eventId: string;
  field: PointsEntrant[];
  results: Record<string, PublicResult>;
  /** Published, called through: advanced true. */
  throughIds: string[];
};

export type QuarterFinal = {
  /** "Wednesday, October 21". */
  label: string;
  playoff: PointsStage | null;
  points: PointsStage | null;
  /** The play-off winner, once published. */
  playoffWinnerId: string | null;
  /** The top six, once called and published. */
  finalistIds: string[];
  problem: string | null;
};

/**
 * October 21: one points night.
 *
 * No brackets and no saves. It was planned with a play-off for the three
 * excused on October 14, but on the night all thirteen were ranked together
 * on a single set each and the top six went through. So the field is
 * everybody through from October 14 plus those three, and there is no
 * play-off stage; its hidden event stays in the database unused.
 */
export async function quarterFinal(): Promise<QuarterFinal | null> {
  const supabase = createSupabaseAdminClient();
  const [r16, { data: qf }] = await Promise.all([
    roundOf16(),
    supabase.from("events").select("id, label, starts_at").eq("label", QF_LABEL).maybeSingle(),
  ]);
  if (!r16 || !qf?.starts_at) return null;

  const advancedIds = (results: Record<string, PublicResult>, ids: string[]) =>
    ids.filter((id) => results[id]?.advanced === true);

  const playoff: PointsStage | null = null;
  const playoffWinnerId: string | null = null;

  const fromR16 = r16.seeds
    .filter((s) => r16.throughIds.includes(s.id))
    .map((s) => ({ ...s, total: r16.results[s.id]?.total ?? 0 }));
  const field = [...fromR16, ...r16.deferred].sort(
    (a, b) => b.total - a.total || a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }),
  );
  const results = await publishedResults(qf.id as string);
  const points: PointsStage = {
    eventId: qf.id as string,
    field,
    results,
    throughIds: advancedIds(results, field.map((f) => f.id)),
  };

  return {
    label: longNight(qf.starts_at as string),
    playoff,
    points,
    playoffWinnerId,
    finalistIds: points.throughIds,
    problem: r16.problem,
  };
}

export const FINAL_LABEL = "The Final Remix";

export type FinalRemixResult = {
  eventId: string;
  /** The six, from the published October 21 call. */
  field: PointsEntrant[];
  /** Published Final Remix scores and the call, keyed by DJ. */
  results: Record<string, PublicResult>;
  /** The winner, once called and published. */
  winnerId: string | null;
};

/**
 * October 28: the six, scored once more, and one winner.
 *
 * The field is whoever the October 21 call put through, so it can never name
 * somebody the board has not. Results come from published rows only: nothing
 * here reaches the site until staff press publish.
 */
export async function finalRemix(): Promise<FinalRemixResult | null> {
  const supabase = createSupabaseAdminClient();
  const [qf, { data: event }] = await Promise.all([
    quarterFinal(),
    supabase.from("events").select("id").eq("label", FINAL_LABEL).maybeSingle(),
  ]);
  if (!qf?.points || !event?.id) return null;
  const field = qf.points.field
    .filter((f) => qf.finalistIds.includes(f.id))
    .sort((a, b) => a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }));
  const results = await publishedResults(event.id as string);
  const winnerId = field.find((f) => results[f.id]?.advanced === true)?.id ?? null;
  return { eventId: event.id as string, field, results, winnerId };
}
