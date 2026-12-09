import "server-only";

import { knockoutBracket, type PublicResult } from "./knockout-data";
import {
  drawRoundThree,
  type RoundThreeDraw,
  type RoundThreeEntrant,
} from "./round-three";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Knockout Round Three, resolved from what the first two nights published.
 *
 * Derived, like the first round, rather than stored: the field is everybody
 * whose win or save is public, ranked on their knockout total. Only published
 * results count, so the draw can never name somebody as through before the
 * board does.
 *
 * Once the fixture letters go out, the totals it ranks on must not move, or
 * the pairings on the board would stop matching the letters. That is the one
 * thing to hold still from here.
 */

export type RoundThree = RoundThreeDraw & {
  /** "Wednesday, September 30". */
  label: string;
  /** "Sep 30 · Doors 8 PM". */
  when: string;
  /** "Wednesday, October 7", where the byes and the winners go next. */
  nextOn: string | null;
  /** Published Round Three results, keyed by competitor id. */
  results: Record<string, PublicResult>;
  /** Why it cannot be drawn yet, for staff. Null when it can. */
  problem: string | null;
};

const LABEL = "Knockout Round Three";
const NEXT = "Knockout Round Four";

export async function roundThree(): Promise<RoundThree | null> {
  const supabase = createSupabaseAdminClient();
  const [bracket, { data: events }] = await Promise.all([
    knockoutBracket(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .in("label", [LABEL, NEXT]),
  ]);

  const event = (events ?? []).find((e) => e.label === LABEL);
  const next = (events ?? []).find((e) => e.label === NEXT);
  if (!event?.starts_at) return null;

  const entrants: RoundThreeEntrant[] = bracket.nights.flatMap((night) =>
    night.matches
      .flatMap((m) => [m.top, m.bottom])
      .flatMap((dj) => {
        const r = night.results[dj.id];
        if (!r) return [];
        const how = r.advanced === true ? "won" : r.saved ? "saved" : null;
        if (!how) return [];
        return [
          {
            id: dj.id,
            stageName: dj.stageName,
            slug: dj.slug,
            photoUrl: dj.photoUrl,
            tier: dj.tier,
            total: r.total ?? 0,
            night: night.night,
            how,
          } satisfies RoundThreeEntrant,
        ];
      }),
  );

  const { data: published } = await supabase
    .from("round_scores")
    .select("dj_id, judge_1, judge_2, judge_3, crowd, advanced, saved, saved_published_at")
    .eq("event_id", event.id as string)
    .not("published_at", "is", null);

  const results: Record<string, PublicResult> = {};
  for (const r of published ?? []) {
    const marks = [r.judge_1, r.judge_2, r.judge_3, r.crowd] as (number | null)[];
    results[r.dj_id as string] = {
      total: marks.some((m) => m !== null)
        ? marks.reduce((s: number, m) => s + (m ?? 0), 0)
        : null,
      advanced: (r.advanced as boolean | null) ?? null,
      saved:
        r.saved === true && Boolean(r.saved_published_at) && r.advanced === false
          ? true
          : undefined,
    };
  }

  const iso = event.starts_at as string;
  const base = {
    label: longNight(iso),
    when: shortNight(iso),
    nextOn: next?.starts_at ? longNight(next.starts_at as string) : null,
    results,
  };

  try {
    return { ...drawRoundThree(entrants), ...base, problem: null };
  } catch (error) {
    return {
      seeds: [],
      byes: [],
      matches: [],
      ...base,
      problem: error instanceof Error ? error.message : "Cannot draw Round Three.",
    };
  }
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
  return `${d.toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
  })} · Doors ${d
    .toLocaleTimeString("en-US", {
      timeZone: "America/Denver",
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(":00", "")}`;
}
