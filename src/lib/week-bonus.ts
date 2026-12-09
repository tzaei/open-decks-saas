/**
 * A week's bonus, when the venue has decided there is one.
 *
 * The first version of this was `weekOneBonus`: it knew the amount was $250
 * and knew the night was 2026-08-05 because both were written into the code.
 * That was honest for one week and wrong as a rule. Whether a week carries a
 * bonus, how much it is, and what it is called are the venue's decisions, made
 * week to week - not a developer's to hold and not something that should need
 * a deploy to change.
 *
 * So the facts come from the week's own row and this file only decides who is
 * currently pointing at it. A week with no row, or a row with the bonus
 * switched off, has no bonus and nothing renders.
 *
 * Week one is deliberately not represented here. It is finished, it was paid,
 * and its board is published; nothing should be able to recompute it.
 */

export type WeekBonusConfig = {
  weekOf: string;
  enabled: boolean;
  /** Whole currency units, from `bonus_amount_cents`. */
  amount: number;
  label: string;
};

export type BonusState = {
  /** Who holds it. Null while genuinely undecided, and null on a tie. */
  holderId: string | null;
  /** Every competitor in the week has closed, so it is decided. */
  settled: boolean;
  /** There is a bonus, and a field competing for it. */
  active: boolean;
  amount: number;
  label: string;
};

export const NO_BONUS: BonusState = {
  holderId: null,
  settled: false,
  active: false,
  amount: 0,
  label: "",
};

type Rankable = {
  id: string;
  voting_closes_at?: string | null;
  final_votes?: number | null;
  score?: number | null;
  total_votes?: number | null;
};

/**
 * Who a week's bonus is currently pointing at.
 *
 * Two states worth keeping apart. While any clock in the week is still running
 * the holder is provisional, and the wording that goes with it has to be "in
 * line for" - a competitor named as the winner on Friday and overtaken on
 * Sunday has been publicly given something and then had it taken away.
 *
 * A tie names nobody. The tiebreak in the view is alphabetical, and handing
 * real money to whoever comes first in the alphabet would be indefensible; with
 * no holder the board simply shows the bonus as still open.
 *
 * The field is matched on the week's closing time, the same definition of a
 * cohort every other part of the system uses, so Wednesday's and Thursday's
 * competitors compete for it together.
 */
export function weekBonus(
  config: WeekBonusConfig | null | undefined,
  standings: Rankable[],
  weekCloses: string | null | undefined,
): BonusState {
  if (!config?.enabled || !weekCloses) return NO_BONUS;

  const field = standings.filter((s) => s.voting_closes_at === weekCloses);
  if (field.length === 0) {
    return { ...NO_BONUS, amount: config.amount, label: config.label };
  }

  // Decided only when every competitor in the week has closed. A week is not
  // settled while anyone in it can still be voted for.
  const settled = field.every((s) => s.final_votes != null);
  const value = (s: Rankable) =>
    settled ? (s.final_votes ?? 0) : (s.score ?? s.total_votes ?? 0);

  const top = Math.max(...field.map(value));
  const leaders = field.filter((s) => value(s) === top);

  return {
    // Nobody leads on nothing, and nobody wins a tie.
    holderId: top > 0 && leaders.length === 1 ? leaders[0]!.id : null,
    settled,
    active: true,
    amount: config.amount,
    label: config.label,
  };
}
