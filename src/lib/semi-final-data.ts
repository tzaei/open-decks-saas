import "server-only";

import type { PublicResult } from "./knockout-data";
import { roundThree } from "./round-three-data";
import { drawSecondSet, drawSemi, type SemiDraw, type SemiEntrant } from "./semi-final";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * The Knockout Semi-Final, resolved from what Round Three published.
 *
 * One night, two sets. All twenty-four play the first; the top twelve, plus
 * anybody saved, play a second; the top six of that, plus anybody saved, go
 * to the Final. The second set is its own night row (hidden from the public
 * calendar) because scores are one row per DJ per night.
 *
 * Derived rather than stored, like every round before it. Only published
 * results count, so nothing here can get ahead of the board.
 */

type Stage = SemiDraw & {
  eventId: string;
  results: Record<string, PublicResult>;
};

export type SemiFinal = Stage & {
  /** "Wednesday, October 7". */
  label: string;
  /** "Oct 7 · Doors 8 PM". */
  when: string;
  /** "Wednesday, October 14": the next night after this one, whatever it is called. */
  nextOn: string | null;
  /** The second set, once the first set's cut is public. Null before. */
  second: Stage | null;
  /** Through to the second set: published wins and saves from the first. */
  secondSetIds: string[];
  /** Through to the Final: published wins and saves from the second. */
  finalistIds: string[];
  problem: string | null;
};

export const SEMI_LABEL = "Knockout Round Four";
export const SECOND_SET_LABEL = "Knockout Semi-Final, Second Set";

/** A published win or a published save. */
const goesOn = (r: PublicResult | undefined) => r?.advanced === true || r?.saved === true;

export async function publishedResults(eventId: string): Promise<Record<string, PublicResult>> {
  const { data } = await createSupabaseAdminClient()
    .from("round_scores")
    .select("dj_id, judge_1, judge_2, judge_3, judge_4, judge_5, crowd, advanced, saved, saved_published_at")
    .eq("event_id", eventId)
    .not("published_at", "is", null);
  const results: Record<string, PublicResult> = {};
  for (const r of data ?? []) {
    const marks = [r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5, r.crowd] as (number | null)[];
    results[r.dj_id as string] = {
      total: marks.some((m) => m !== null) ? marks.reduce((s: number, m) => s + (m ?? 0), 0) : null,
      advanced: (r.advanced as boolean | null) ?? null,
      saved:
        r.saved === true && Boolean(r.saved_published_at) && r.advanced === false ? true : undefined,
    };
  }
  return results;
}

export async function semiFinal(): Promise<SemiFinal | null> {
  const supabase = createSupabaseAdminClient();
  const [round, { data: events }] = await Promise.all([
    roundThree(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .in("label", [SEMI_LABEL, SECOND_SET_LABEL]),
  ]);
  const at = (label: string) => (events ?? []).find((e) => e.label === label);
  const event = at(SEMI_LABEL);
  const secondEvent = at(SECOND_SET_LABEL);
  if (!event?.starts_at || !round) return null;
  /*
   * Where tonight's winners go next: the first public night after this one,
   * found by date rather than by name, because the season's end keeps moving.
   */
  const { data: after } = await supabase
    .from("events")
    .select("starts_at")
    .eq("hidden", false)
    .neq("status", "cancelled")
    .gt("starts_at", event.starts_at as string)
    .order("starts_at")
    .limit(1);
  const next = after?.[0];

  const entrants: SemiEntrant[] = [
    ...round.byes.map((b) => ({
      id: b.id,
      stageName: b.stageName,
      slug: b.slug,
      photoUrl: b.photoUrl,
      tier: b.tier,
      total: b.total,
      how: "bye" as const,
      byeSeed: b.seed,
    })),
    ...round.matches.flatMap((m) =>
      [m.top, m.bottom].flatMap((dj) => {
        const r = round.results[dj.id];
        const how = r?.advanced === true ? "won" : r?.saved ? "saved" : null;
        if (!how) return [];
        return [{
          id: dj.id,
          stageName: dj.stageName,
          slug: dj.slug,
          photoUrl: dj.photoUrl,
          tier: dj.tier,
          total: r?.total ?? 0,
          how,
        } satisfies SemiEntrant];
      }),
    ),
  ];

  const iso = event.starts_at as string;
  const base = {
    eventId: event.id as string,
    label: longNight(iso),
    when: shortNight(iso),
    nextOn: next?.starts_at ? longNight(next.starts_at as string) : null,
  };

  let first: SemiDraw;
  try {
    first = drawSemi(entrants);
  } catch (error) {
    return {
      seeds: [],
      matches: [],
      results: {},
      ...base,
      second: null,
      secondSetIds: [],
      finalistIds: [],
      problem: error instanceof Error ? error.message : "Cannot draw the Semi-Final.",
    };
  }

  const results = await publishedResults(event.id as string);
  const secondSetIds = first.seeds.filter((s) => goesOn(results[s.id])).map((s) => s.id);

  let second: Stage | null = null;
  let problem: string | null = null;
  if (secondEvent && secondSetIds.length > 0) {
    try {
      const draw = drawSecondSet(
        first.seeds
          .filter((s) => secondSetIds.includes(s.id))
          .map((s) => ({ ...s, firstSet: results[s.id]?.total ?? 0 })),
      );
      second = {
        ...draw,
        eventId: secondEvent.id as string,
        results: await publishedResults(secondEvent.id as string),
      };
    } catch (error) {
      problem = error instanceof Error ? error.message : "Cannot draw the second set.";
    }
  }

  const finalistIds = second
    ? second.seeds.filter((s) => goesOn(second!.results[s.id])).map((s) => s.id)
    : [];

  return { ...first, results, ...base, second, secondSetIds, finalistIds, problem };
}

/**
 * Where one competitor stands after the Semi-Final, from published results
 * only. For profiles and posters.
 */
export function semiStanding(
  semi: SemiFinal | null,
  djId: string,
): "playing" | "second" | "final" | "out" | null {
  if (!semi || !semi.seeds.some((s) => s.id === djId)) return null;
  if (semi.finalistIds.includes(djId)) return "final";
  const r2 = semi.second?.results[djId];
  if (r2 && r2.advanced === false && !r2.saved) return "out";
  if (semi.secondSetIds.includes(djId)) return "second";
  const r1 = semi.results[djId];
  if (r1 && r1.advanced === false && !r1.saved) return "out";
  return "playing";
}

function longNight(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function shortNight(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { timeZone: "America/Denver", month: "short", day: "numeric" })} · Doors ${d
    .toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" })
    .replace(":00", "")}`;
}

export type SemiMarks = {
  judges: (number | null)[];
  total: number;
  /** Won their match in this set, lost it, or not called. */
  advanced: boolean | null;
  /** Lost, and the save is published. */
  saved: boolean;
};

/**
 * One competitor's published Semi-Final marks, both sets, for their profile.
 * Published rows only: nothing here can reach a page before the board shows it.
 */
export async function semiScoresFor(
  djId: string,
): Promise<{ first: SemiMarks | null; second: SemiMarks | null }> {
  const supabase = createSupabaseAdminClient();
  const { data: events } = await supabase
    .from("events")
    .select("id, label")
    .in("label", [SEMI_LABEL, SECOND_SET_LABEL]);
  const idOf = (label: string) => (events ?? []).find((e) => e.label === label)?.id as string | undefined;
  const ids = [idOf(SEMI_LABEL), idOf(SECOND_SET_LABEL)].filter(Boolean) as string[];
  if (ids.length === 0) return { first: null, second: null };

  const { data } = await supabase
    .from("round_scores")
    .select("event_id, judge_1, judge_2, judge_3, judge_4, judge_5, advanced, saved, saved_published_at")
    .eq("dj_id", djId)
    .in("event_id", ids)
    .not("published_at", "is", null);

  const marksFor = (eventId: string | undefined): SemiMarks | null => {
    const r = (data ?? []).find((x) => x.event_id === eventId);
    if (!r) return null;
    const judges = [r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5] as (number | null)[];
    if (judges.every((j) => j === null)) return null;
    return {
      judges,
      total: judges.reduce((s: number, j) => s + (j ?? 0), 0),
      advanced: (r.advanced as boolean | null) ?? null,
      saved: r.saved === true && Boolean(r.saved_published_at) && r.advanced === false,
    };
  };
  return { first: marksFor(idOf(SEMI_LABEL)), second: marksFor(idOf(SECOND_SET_LABEL)) };
}
