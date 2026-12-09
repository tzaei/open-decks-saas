import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";

/**
 * The nights scored by five judges, from October 7 on.
 *
 * Each judge gives one score out of 30, with the set, the transitions and the
 * crowd all built into that one number. There is no separate crowd score on
 * these nights, so a total is the judges added together, out of 30 times the
 * number of judges who scored.
 */
export const FIVE_JUDGE_NIGHTS = [
  "Knockout Round Four",
  "Knockout Round of 16",
  "Knockout Quarter-Final",
  "The Final Remix",
] as const;

/** One line of plain explanation, used wherever these scores appear. */
export const SCORING_EXPLAINER =
  "Each judge gives one score out of 30, with the set, the transitions and the crowd all built into that one number. There is no separate crowd score. A DJ's total is their judges' scores added together.";

export type FiveJudgeNight = {
  label: string;
  /** "October 14". */
  date: string;
  judges: (number | null)[];
  total: number;
  /** 30 times the number of judges who scored. */
  outOf: number;
  advanced: boolean | null;
  saved: boolean;
};

export async function fiveJudgeNightsFor(djId: string): Promise<FiveJudgeNight[]> {
  const supabase = createSupabaseAdminClient();
  const { data: events } = await supabase
    .from("events")
    .select("id, label, starts_at")
    .in("label", [...FIVE_JUDGE_NIGHTS]);
  if (!events?.length) return [];
  const { data: rows } = await supabase
    .from("round_scores")
    .select("event_id, judge_1, judge_2, judge_3, judge_4, judge_5, advanced, saved, saved_published_at")
    .eq("dj_id", djId)
    .in("event_id", events.map((e) => e.id as string))
    .not("published_at", "is", null);

  return (rows ?? [])
    .map((r) => {
      const e = events.find((x) => x.id === r.event_id)!;
      const judges = [r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5] as (number | null)[];
      const scored = judges.filter((j) => j !== null).length;
      return {
        startsAt: e.starts_at as string,
        night: {
          label: e.label as string,
          date: new Date(e.starts_at as string).toLocaleDateString("en-US", {
            timeZone: "America/Denver",
            month: "long",
            day: "numeric",
          }),
          judges,
          total: judges.reduce((s: number, j) => s + (j ?? 0), 0),
          outOf: scored * 30,
          advanced: (r.advanced as boolean | null) ?? null,
          saved: r.saved === true && Boolean(r.saved_published_at) && r.advanced === false,
        } satisfies FiveJudgeNight,
      };
    })
    .filter((x) => x.night.outOf > 0)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((x) => x.night);
}
