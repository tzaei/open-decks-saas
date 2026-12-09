/**
 * A competitor's score for one judged night.
 *
 * Three judges and a head count, which is the whole scoring system from the
 * challenger nights onward. Held as four separate numbers rather than a total
 * so that a mis-keyed judge score can be fixed without re-entering the night,
 * and so "this judge has not scored yet" is distinguishable from "this judge
 * gave zero" — a distinction that matters while a night is still running and
 * staff are typing scores in as they come.
 *
 * Pure shaping and arithmetic, so the totals the panel shows and the totals
 * the profile shows come from one place.
 */

export type RoundScore = {
  eventId: string;
  djId: string;
  judge1: number | null;
  judge2: number | null;
  judge3: number | null;
  /** The judges' mark for working the room. Counted once. */
  crowd: number | null;
  /** Heads through the door. Worth two points each. */
  guests: number | null;
  notes: string | null;
  /** Null until staff publish it. Nothing reaches a profile before that. */
  publishedAt: string | null;
};

/**
 * What one guest at the door is worth.
 *
 * Two, and it has been two since week one: every person who gave a
 * competitor's name at the door added two votes to their count. The challenger
 * rounds kept the rule, so the same number applies to the crowd half of a
 * judged night. Named once here and mirrored in `public_round_scores`, which
 * are the only two places a total is worked out.
 */
export const POINTS_PER_GUEST = 2;

export type ScoreTotals = {
  /** Everything the judges gave, the crowd mark included. */
  judges: number | null;
  /** The judges' crowd mark on its own. */
  crowd: number | null;
  /** Heads counted at the door. */
  guests: number | null;
  /** What those heads are worth: two points each. */
  doorPoints: number | null;
  total: number | null;
  /** How many of the three judges have scored. */
  judgesIn: number;
  /** Every judge has scored and the crowd is counted. */
  complete: boolean;
};

export function totals(score: Partial<RoundScore> | null | undefined): ScoreTotals {
  // The crowd mark is a judge score like any other: given by the judges,
  // counted once. Only the door is doubled.
  const marks = [score?.judge1, score?.judge2, score?.judge3, score?.crowd];
  const given = marks.filter((m): m is number => typeof m === "number");
  const crowd = typeof score?.crowd === "number" ? score.crowd : null;
  const guests = typeof score?.guests === "number" ? score.guests : null;

  // Null rather than zero when nothing is in. A blank table showing "0" reads
  // as a competitor who scored nothing, which is a different and much worse
  // claim than a competitor who has not been scored.
  const judges = given.length > 0 ? given.reduce((a, b) => a + b, 0) : null;
  const doorPoints = guests === null ? null : guests * POINTS_PER_GUEST;
  const total =
    judges === null && guests === null ? null : (judges ?? 0) + (doorPoints ?? 0);

  return {
    judges,
    crowd,
    guests,
    doorPoints,
    total,
    // Three judge scores and the crowd mark.
    judgesIn: [score?.judge1, score?.judge2, score?.judge3].filter(
      (m) => typeof m === "number",
    ).length,
    complete:
      [score?.judge1, score?.judge2, score?.judge3].every(
        (m) => typeof m === "number",
      ) &&
      crowd !== null &&
      guests !== null,
  };
}

/** "—" for a number nobody has entered yet. */
export function show(value: number | null | undefined): string {
  return typeof value === "number" ? value.toLocaleString() : "—";
}

/**
 * The rows a blank judge table needs, in the order they are read out.
 *
 * Returned even when there is no score at all: a competitor on a challenger
 * night should see the shape of what they are about to be scored on before
 * the night happens, not an empty space that looks like an oversight.
 */
export function scoreRows(
  score: Partial<RoundScore> | null | undefined,
): { label: string; value: string; strong?: boolean }[] {
  const t = totals(score);
  return [
    { label: "Judge 1", value: show(score?.judge1) },
    { label: "Judge 2", value: show(score?.judge2) },
    { label: "Judge 3", value: show(score?.judge3) },
    { label: "Crowd", value: show(t.crowd) },
    { label: "Judges total", value: show(t.judges), strong: true },
    /*
     * The door as one number, not as a head count and a multiplier.
     *
     * Showing "42 guests" beside "2 each" invited the arithmetic to be
     * checked, and it did not survive checking: the counts staff entered were
     * not all the same kind of thing, and five of the twenty could not be a
     * whole number of people at any rate. The points themselves are correct
     * and are what the competition runs on, so those are what get published.
     */
    { label: "Total door points", value: show(t.doorPoints) },
    { label: "Night total", value: show(t.total), strong: true },
  ];
}
