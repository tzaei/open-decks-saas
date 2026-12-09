import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";
import { NO_BONUS, weekBonus, type BonusState } from "./week-bonus";

/**
 * The bonus the site should currently be announcing, if any.
 *
 * Reads the weeks table rather than a constant, so "no bonus this week" is a
 * checkbox rather than a deploy, and so the amount and the wording belong to
 * the venue. Returns nothing at all when no week has one switched on, which is
 * the state the season is in by default.
 *
 * Fails soft. Until migration 0020 has run the table does not exist, and a
 * missing bonus must not take the board down with it — every caller gets
 * `NO_BONUS` and renders as though there were none, which is true.
 */
export type ActiveBonus = {
  state: BonusState;
  /** "Week 2", for wording that used to say "Night One" and mean week one. */
  weekLabel: string;
};

const NONE: ActiveBonus = { state: NO_BONUS, weekLabel: "" };

type Rankable = {
  id: string;
  voting_closes_at?: string | null;
  final_votes?: number | null;
  score?: number | null;
  total_votes?: number | null;
};

export async function activeBonus(standings: Rankable[]): Promise<ActiveBonus> {
  let rows: {
    week_of: string;
    round_number: number | null;
    label: string | null;
    voting_closes_at: string;
    bonus_enabled: boolean;
    bonus_amount_cents: number;
    bonus_label: string | null;
  }[] = [];

  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from("public_weeks")
      .select(
        "week_of, round_number, label, voting_closes_at, bonus_enabled, bonus_amount_cents, bonus_label",
      )
      .eq("bonus_enabled", true)
      .order("week_of", { ascending: false });
    if (error) return NONE;
    rows = (data ?? []) as typeof rows;
  } catch {
    return NONE;
  }

  // The newest week with a bonus that actually has a field on the board. A
  // week whose competitors have not been drawn yet has nothing to announce.
  for (const row of rows) {
    const state = weekBonus(
      {
        weekOf: row.week_of,
        enabled: row.bonus_enabled,
        amount: Math.round(row.bonus_amount_cents / 100),
        label: row.bonus_label ?? `Week ${row.round_number ?? ""} bonus`.trim(),
      },
      standings,
      row.voting_closes_at,
    );
    if (state.active) {
      return {
        state,
        weekLabel: row.label ?? `Week ${row.round_number ?? ""}`.trim(),
      };
    }
  }

  return NONE;
}
