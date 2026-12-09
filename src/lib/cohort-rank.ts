/**
 * Where a competitor placed on their own night.
 *
 * The `standings` view ranks everyone active against everyone else active.
 * That was right when there had only been one night, and it stops being right
 * the moment there are two: competitors from different nights never shared a
 * clock, a room, or a voting window, so a number comparing them is arithmetic
 * with nothing behind it. From week two a global rank would quietly fold week
 * one's totals into week two's board and tell a competitor they were "#9" in a
 * contest they were not in.
 *
 * A cohort is defined by its shared closing time, which is the same definition
 * the results emails and the week filters use, so all of them move together.
 *
 * It also carries whether that night is over, because "Currently #1" is a
 * different claim from "#1", and the first one is a lie once the clocks have
 * stopped.
 */

export type CohortPlace = {
  /** Position within that night's field. Ties share a position. */
  rank: number;
  /** How many competitors were on that night. */
  field: number;
  /** 1-based, oldest night first. */
  week: number;
  /** Their window has run out; the number is a result, not a scoreboard. */
  closed: boolean;
  /** Shown only when the count is public or the night is done. */
  votes: number | null;
};

type Rankable = {
  id: string;
  voting_closes_at?: string | null;
  final_votes?: number | null;
  score?: number | null;
  total_votes?: number | null;
};

/** The number a competitor is ranked on, whichever is available. */
function value(s: Rankable): number {
  return s.final_votes ?? s.score ?? s.total_votes ?? 0;
}

/**
 * Every competitor's place on their own night, keyed by id.
 *
 * Competitors with no closing time yet are left out rather than lumped into a
 * pseudo-cohort: they have not been given a window, so they have not got a
 * position in one.
 */
export function cohortPlaces(standings: Rankable[]): Map<string, CohortPlace> {
  const byClose = new Map<string, Rankable[]>();
  for (const s of standings) {
    if (!s.voting_closes_at) continue;
    const list = byClose.get(s.voting_closes_at) ?? [];
    list.push(s);
    byClose.set(s.voting_closes_at, list);
  }

  // Oldest night is week one.
  const closes = [...byClose.keys()].sort();
  const out = new Map<string, CohortPlace>();

  closes.forEach((close, i) => {
    const field = byClose.get(close)!;
    const ordered = [...field].sort((a, b) => value(b) - value(a));

    // A night is over when every competitor on it has a final count. One
    // still collecting means the whole board is provisional.
    const closed = field.every((s) => s.final_votes != null);

    let rank = 0;
    let lastValue: number | null = null;
    ordered.forEach((s, index) => {
      const v = value(s);
      // Ties share a position, and the next one skips: 1, 1, 3.
      if (lastValue === null || v !== lastValue) {
        rank = index + 1;
        lastValue = v;
      }
      out.set(s.id, {
        rank,
        field: field.length,
        week: i + 1,
        closed,
        votes: s.final_votes ?? s.total_votes ?? null,
      });
    });
  });

  return out;
}
