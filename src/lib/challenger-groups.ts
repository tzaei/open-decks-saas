/**
 * Which night each competitor is on.
 *
 * The OPEN DECKS weeks are over and the field splits three ways: the top five
 * of each week play Challenger Night 1, sixth through tenth play Challenger
 * Night 2, and everyone below that goes straight into the knockout bracket
 * seeded on the votes they already have.
 *
 * Derived from the standings rather than typed into a list, because a list is
 * a thing that goes stale. A vote correction, a withdrawal, a competitor
 * returned to the hat — any of those changes who is in which group, and the
 * only version of this that stays true is one that recomputes.
 *
 * Ranked inside the week and never across it. Week 2 ran twenty-one
 * competitors and Week 4 ran thirteen, so a Week 4 fifth place on 41 votes and
 * a Week 2 fifth place on 124 are the same achievement by the only rule that
 * was ever announced: top five of your own week.
 *
 * Pure functions on plain rows, so every boundary is pinned by a test.
 */

export type ChallengerGroup = "night1" | "night2" | "bracket";

export type Competitor = {
  id: string;
  stageName: string;
  email: string | null;
  slug: string;
  /** A raster image on a public URL, or null. */
  photoUrl: string | null;
  votes: number;
  /** "Week 3" — how the week is named to competitors. */
  weekLabel: string;
  /** The Wednesday the week is keyed on, YYYY-MM-DD. Groups are per week. */
  weekOf: string;
  /**
   * A night staff put them on by hand, overriding their week placing.
   *
   * For a competitor the venue activated outside the ladder there is no vote
   * count that lands them anywhere — they never had a week to place in — so
   * the answer has to be told to us rather than derived. Null for everybody
   * whose night comes out of the standings, which is nearly all of them.
   */
  placedOn?: ChallengerGroup | null;
  /**
   * Out of the competition, but still on every board they were ever on.
   *
   * A name that was announced, printed on a poster and emailed to sixty-six
   * people should not vanish because somebody withdrew — the room remembers
   * the bill it was given. The board says what happened instead.
   */
  withdrawn?: boolean;
};

export type Assigned = Competitor & {
  group: ChallengerGroup;
  /** Where they finished in their own week. Ties share a place. */
  place: number;
  tied: boolean;
  /** How many competed that week, for "4th of 13". */
  field: number;
  /**
   * They were placed by hand, so there is no week placing behind them.
   *
   * Anywhere the board would print "6 of 17", it has to print nothing for
   * these — a competitor who never ran a week has no position in one, and
   * inventing one is the kind of number somebody eventually disputes.
   */
  unranked?: boolean;
};

/** The cut-offs, named rather than left as bare numbers in three places. */
export const NIGHT_ONE_THROUGH = 5;
export const NIGHT_TWO_THROUGH = 10;

/**
 * Competition ranking: equal counts share a position and the next place skips.
 *
 * The same rule the results letters use. Two DJs level on 40 votes are both
 * fourth and nobody is fifth — which is the only ranking that can be defended
 * out loud, and the reason a tie at a boundary puts six people on a night
 * rather than picking one of them by something nobody announced.
 */
function rankWithinWeek(week: Competitor[]): Assigned[] {
  /*
   * Hand-placed competitors sit outside the ranking entirely.
   *
   * Not merely given a group afterwards: leaving them in the sort would push
   * everybody below them down a place, so a DJ activated with no votes would
   * quietly move somebody else off a night they had earned.
   */
  const placed = week.filter((c) => c.placedOn);
  const sorted = [...week.filter((c) => !c.placedOn)].sort(
    (a, b) => b.votes - a.votes || a.stageName.localeCompare(b.stageName),
  );
  const ranked = sorted.map((row) => {
    const ahead = sorted.filter((o) => o.votes > row.votes).length;
    const level = sorted.filter((o) => o.votes === row.votes).length;
    const place = ahead + 1;
    return {
      ...row,
      place,
      tied: level > 1,
      field: sorted.length,
      group:
        place <= NIGHT_ONE_THROUGH
          ? "night1"
          : place <= NIGHT_TWO_THROUGH
            ? "night2"
            : "bracket",
    } satisfies Assigned;
  });

  return [
    ...ranked,
    ...placed.map(
      (row) =>
        ({
          ...row,
          place: 0,
          tied: false,
          field: sorted.length,
          group: row.placedOn!,
          unranked: true,
        }) satisfies Assigned,
    ),
  ];
}

export function assignChallengerGroups(all: Competitor[]): Assigned[] {
  const byWeek = new Map<string, Competitor[]>();
  for (const row of all) {
    byWeek.set(row.weekOf, [...(byWeek.get(row.weekOf) ?? []), row]);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, week]) => rankWithinWeek(week));
}

/**
 * Ties sitting exactly on a boundary, which are the ones that need a human.
 *
 * A tie at fifth puts six competitors on Challenger Night 1; a tie at tenth
 * puts six on Night 2. Neither is wrong — it is what "top five" means when two
 * people are level — but it changes how many sets have to fit in a night, so
 * whoever is running the room finds out from this rather than on the door.
 */
export function boundaryTies(assigned: Assigned[]): {
  weekLabel: string;
  at: number;
  names: string[];
}[] {
  const out: { weekLabel: string; at: number; names: string[] }[] = [];
  const byWeek = new Map<string, Assigned[]>();
  for (const row of assigned) {
    byWeek.set(row.weekOf, [...(byWeek.get(row.weekOf) ?? []), row]);
  }

  for (const week of byWeek.values()) {
    for (const at of [NIGHT_ONE_THROUGH, NIGHT_TWO_THROUGH]) {
      // A boundary is only crossed by a tie when the tied group starts at or
      // before the cut and runs past it.
      const straddling = week.filter((r) => r.tied && r.place <= at);
      for (const row of straddling) {
        const level = week.filter((o) => o.votes === row.votes);
        if (level.length > 1 && row.place + level.length - 1 > at) {
          if (!out.some((o) => o.weekLabel === row.weekLabel && o.at === at)) {
            out.push({
              weekLabel: row.weekLabel,
              at,
              names: level.map((l) => l.stageName).sort(),
            });
          }
        }
      }
    }
  }
  return out;
}

/** How many are on each night, for the admin panel and the send preview. */
export function groupCounts(assigned: Assigned[]): Record<ChallengerGroup, number> {
  return {
    night1: assigned.filter((a) => a.group === "night1").length,
    night2: assigned.filter((a) => a.group === "night2").length,
    bracket: assigned.filter((a) => a.group === "bracket").length,
  };
}
