/**
 * The Knockout Semi-Final: who plays whom, and who goes to the Final.
 *
 * Everybody still in after Round Three. The three who had a bye are seeded
 * first, in the order they earned it; everybody who came through Round Three,
 * by winning or by being saved, follows on their Round Three score. Then the
 * same draw as every knockout night: top against bottom, working inward.
 *
 * The pairings are the running order and the cards on the board. They do not
 * decide who goes through. The top six scores on the night go to the Final,
 * whoever they were paired with, so two DJs from one pairing can both go and
 * neither might.
 *
 * Equal totals are broken alphabetically, the same rule as every other draw.
 *
 * Pure, so the draw and the cut are pinned by tests.
 */

export type SemiEntrant = {
  id: string;
  stageName: string;
  slug: string;
  photoUrl: string | null;
  tier: "challenger1" | "challenger2" | "direct";
  /** Their Round Three score, or for a bye the total that earned it. */
  total: number;
  how: "bye" | "won" | "saved";
  /** Bye order, 1 to 3. Only for a bye. */
  byeSeed?: number;
};

export type SemiSeed = SemiEntrant & { seed: number };

export type SemiMatch = { number: number; top: SemiSeed; bottom: SemiSeed };

export type SemiDraw = { seeds: SemiSeed[]; matches: SemiMatch[] };

/** How many play the second set. */
export const SECOND_SET = 12;

/** How many go through to the Final. */
export const FINALISTS = 6;

/**
 * The second set's pairings: the twelve on their first-set score, top
 * against bottom. Same cards, same reading as the first set.
 */
export function drawSecondSet(
  players: (SemiSeed & { firstSet: number })[],
): SemiDraw {
  const seeds = players
    .slice()
    .sort((a, b) => b.firstSet - a.firstSet || byName(a, b))
    .map((p, i) => ({ ...p, total: p.firstSet, seed: i + 1 }));
  if (seeds.length % 2 !== 0) {
    throw new Error(`${seeds.length} in the second set, which cannot be paired`);
  }
  const half = seeds.length / 2;
  return {
    seeds,
    matches: Array.from({ length: half }, (_, i) => ({
      number: i + 1,
      top: seeds[i]!,
      bottom: seeds[seeds.length - 1 - i]!,
    })),
  };
}

const byName = (a: { stageName: string }, b: { stageName: string }) =>
  a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" });

export function seedSemi(entrants: SemiEntrant[]): SemiSeed[] {
  const byes = entrants
    .filter((e) => e.how === "bye")
    .sort((a, b) => (a.byeSeed ?? 99) - (b.byeSeed ?? 99) || byName(a, b));
  const rest = entrants
    .filter((e) => e.how !== "bye")
    .sort((a, b) => b.total - a.total || byName(a, b));
  return [...byes, ...rest].map((e, i) => ({ ...e, seed: i + 1 }));
}

export function drawSemi(entrants: SemiEntrant[]): SemiDraw {
  const seeds = seedSemi(entrants);
  if (seeds.length % 2 !== 0) {
    throw new Error(`${seeds.length} competitors, which cannot be paired`);
  }
  const half = seeds.length / 2;
  const matches = Array.from({ length: half }, (_, i) => ({
    number: i + 1,
    top: seeds[i]!,
    bottom: seeds[seeds.length - 1 - i]!,
  }));
  return { seeds, matches };
}

export type Cut = {
  /** In finishing order. Empty when the cut cannot be made yet. */
  through: string[];
  /** Why not, for staff. Null when it can be made. */
  problem: string | null;
};

/**
 * The top N on the night: twelve after the first set, six after the second.
 *
 * Refuses rather than guesses in two cases: somebody has not been scored yet,
 * or two totals tie across the line between sixth and seventh. Alphabetical
 * order is fine for seeding a draw; it is not how anybody should lose a place
 * in the Final. That one is for a person to decide.
 */
export function topCut(
  rows: { id: string; stageName: string; total: number | null; arrived: boolean }[],
  places = FINALISTS,
): Cut {
  const unscored = rows.filter((r) => r.total === null && r.arrived);
  if (unscored.length > 0) {
    return {
      through: [],
      problem: `Not scored yet: ${unscored.map((r) => r.stageName).join(", ")}`,
    };
  }
  const ranked = rows
    .map((r) => ({ ...r, total: r.total ?? 0 }))
    .sort((a, b) => b.total - a.total || byName(a, b));
  if (ranked.length <= places) return { through: ranked.map((r) => r.id), problem: null };

  const line = ranked[places - 1]!.total;
  const next = ranked[places]!.total;
  if (line === next) {
    const tied = ranked.filter((r) => r.total === line).map((r) => r.stageName);
    return {
      through: [],
      problem: `Tied on ${line} across the cut: ${tied.join(", ")}. Break the tie before calling it.`,
    };
  }
  return { through: ranked.slice(0, places).map((r) => r.id), problem: null };
}
