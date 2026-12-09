/**
 * The knockout bracket: who plays whom, and on which night.
 *
 * One round, split across two Wednesdays because sixty-two competitors do not
 * fit in one. Not two rounds: every match here is a first-round match, and the
 * night somebody is on says nothing about how far they have got.
 *
 * Seeding is the whole design. The competition has three tiers behind it and
 * they are not comparable to each other by number: a Challenger night score is
 * judges plus a door count on one Wednesday, and a vote total is four days of
 * a website. Stacking the tiers rather than merging their numbers is the only
 * honest way to put them in one list, and it matches what competitors were
 * already told: top five of your week played the first night, sixth through
 * tenth the second, eleventh and below went straight to the knockouts.
 *
 * Then seed one plays the bottom seed, seed two the one above that, and so on
 * inward. The reward for finishing well is a soft first match, which is what a
 * seeded bracket is for.
 *
 * Pure functions on plain rows. No database, no dates, no rendering, so every
 * claim about who plays whom is pinned by a test.
 */

export type Tier = "challenger1" | "challenger2" | "direct";

export type Contender = {
  id: string;
  stageName: string;
  slug: string;
  photoUrl: string | null;
  tier: Tier;
  /** Where they finished inside their own tier, 1-based. */
  rankInTier: number;
  /** How many are in that tier, for "3rd of 20". */
  tierField: number;
  /** Their judged total, or their vote count for a direct entry. */
  figure: number;
};

export type Seeded = Contender & {
  /** Their position in the single combined list, 1 is the strongest. */
  seed: number;
};

export type Match = {
  /** 1-based, in seed order: match 1 is the top seed against the bottom. */
  number: number;
  top: Seeded;
  bottom: Seeded;
  /** Which of the two nights this match is played on. */
  night: 1 | 2;
  /**
   * Why this match is not on the night the split would have given it.
   *
   * Staff move matches when somebody cannot make a date. Recording the reason
   * on the match means the board can say so, rather than leaving a competitor
   * to wonder why they are on the later night when the pattern says otherwise.
   */
  movedBecause?: string;
};

/** The order the tiers are stacked in. First is strongest. */
const TIER_ORDER: Tier[] = ["challenger1", "challenger2", "direct"];

/**
 * One combined list, strongest first.
 *
 * Inside a tier they are already ranked, so this only concatenates. Ties were
 * settled when the tier was ranked; nothing here reorders them.
 */
export function seedField(field: Contender[]): Seeded[] {
  const ordered = TIER_ORDER.flatMap((tier) =>
    field
      .filter((c) => c.tier === tier)
      .sort((a, b) => a.rankInTier - b.rankInTier),
  );
  return ordered.map((c, i) => ({ ...c, seed: i + 1 }));
}

/**
 * Top against bottom, working inward.
 *
 * An odd field would leave somebody without an opponent, which is a bye and a
 * decision for a person rather than a function. Rather than invent one, this
 * throws: a bracket that quietly drops a competitor is the worst bug this file
 * could have.
 */
export function pairSeeds(seeds: Seeded[]): { top: Seeded; bottom: Seeded }[] {
  if (seeds.length % 2 !== 0) {
    throw new Error(
      `${seeds.length} competitors cannot be paired without a bye — decide who gets it`,
    );
  }
  const pairs: { top: Seeded; bottom: Seeded }[] = [];
  for (let i = 0; i < seeds.length / 2; i++) {
    pairs.push({ top: seeds[i]!, bottom: seeds[seeds.length - 1 - i]! });
  }
  return pairs;
}

export type NightOverride = {
  /** The competitor who cannot make their night, by slug. */
  slug: string;
  /** The night they must play instead. */
  night: 1 | 2;
  /** Said on the board, so the change explains itself. */
  because: string;
  /**
   * Whether to pull another match back the other way to keep the nights level.
   *
   * On by default, which is right while a bracket is still being planned. It
   * has to be turned off for a move made on the night itself: dragging some
   * other pair into an evening that is already under way would tell two people
   * to be in a room they are not in.
   */
  rebalance?: boolean;
};

/**
 * Splitting one round across two nights without stacking one of them.
 *
 * Matches alternate, so the strong end and the weak end of the seeding are
 * spread evenly: take every other match rather than the first half. A night of
 * the top sixteen matches would be a night where every result is a foregone
 * conclusion, and the other night would be a scrappy bottom half nobody came
 * for.
 *
 * Overrides are applied afterwards and rebalanced: moving a match off a night
 * pulls the nearest-seeded match back the other way, so the two nights stay
 * within one match of each other and the strength stays spread.
 */
export function splitNights(
  pairs: { top: Seeded; bottom: Seeded }[],
  overrides: NightOverride[] = [],
): Match[] {
  const matches: Match[] = pairs.map((p, i) => ({
    number: i + 1,
    top: p.top,
    bottom: p.bottom,
    // Odd-numbered matches on the first night, even on the second.
    night: (i % 2 === 0 ? 1 : 2) as 1 | 2,
  }));

  for (const override of overrides) {
    const match = matches.find(
      (m) => m.top.slug === override.slug || m.bottom.slug === override.slug,
    );
    if (!match || match.night === override.night) continue;

    const from = match.night;
    match.night = override.night;
    match.movedBecause = override.because;

    /*
     * Pull the closest untouched match back the other way.
     *
     * Closest by match number, which is closest by seed, so the swap costs the
     * evening as little strength as possible. A match that was itself moved by
     * an override is never taken back.
     */
    if (override.rebalance === false) continue;

    const swap = matches
      .filter((m) => m.night === override.night && !m.movedBecause)
      .sort((a, b) => Math.abs(a.number - match.number) - Math.abs(b.number - match.number))[0];
    if (swap) swap.night = from;
  }

  return matches.sort((a, b) => a.number - b.number);
}

/** Everything the board needs, in one call. */
export function buildBracket(
  field: Contender[],
  overrides: NightOverride[] = [],
): { seeds: Seeded[]; matches: Match[] } {
  const seeds = seedField(field);
  return { seeds, matches: splitNights(pairSeeds(seeds), overrides) };
}

/** "3rd of 20". Ties were already settled upstream. */
export function placeLabel(c: Contender): string {
  return `${ordinal(c.rankInTier)} of ${c.tierField}`;
}

export function ordinal(n: number): string {
  const rest = n % 100;
  if (rest >= 11 && rest <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th"}`;
}

/**
 * When competitors are asked to be in the building, ahead of doors.
 *
 * Thirty-two ten minute sets do not fit between doors and last call with any
 * room to spare, so the night only runs if it starts on time. Lives here
 * because the fixture letters and the public board both say it, and the day it
 * moves it has to move in both.
 */
export const CALL_TIME = "7:30";

export const TIER_LABEL: Record<Tier, string> = {
  challenger1: "Challenger Week 1",
  challenger2: "Challenger Week 2",
  direct: "Straight to the knockouts",
};
