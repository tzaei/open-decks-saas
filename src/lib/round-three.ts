/**
 * Knockout Round Three: who gets a bye, and who plays whom.
 *
 * Everybody still in after the first two knockout nights, winners and saves
 * together, ranked on their knockout total. The top three skip the night
 * entirely and go straight to the round after. Everyone else is paired top
 * against bottom, the same way the first round was drawn: fourth plays last,
 * fifth plays second to last, and it works inward.
 *
 * Equal totals are broken alphabetically, the same rule the first round used,
 * so an order nobody chose can at least be explained in one sentence.
 *
 * Pure, so the draw is pinned by tests rather than by anybody's memory of it.
 */

export type RoundThreeEntrant = {
  id: string;
  stageName: string;
  slug: string;
  photoUrl: string | null;
  /** Their original tier, kept for the stripe colour on the board. */
  tier: "challenger1" | "challenger2" | "direct";
  /** Their knockout total, the number the ranking is on. */
  total: number;
  /** The knockout night they came through. */
  night: 1 | 2;
  /** Won their match, or saved after losing it. */
  how: "won" | "saved";
};

export type RoundThreeSeed = RoundThreeEntrant & { seed: number };

export type RoundThreeMatch = {
  number: number;
  top: RoundThreeSeed;
  bottom: RoundThreeSeed;
};

export type RoundThreeDraw = {
  seeds: RoundThreeSeed[];
  byes: RoundThreeSeed[];
  matches: RoundThreeMatch[];
};

/** How many skip the night. */
export const ROUND_THREE_BYES = 3;

/** Knockout total, highest first; equal totals alphabetically. */
export function rankEntrants(entrants: RoundThreeEntrant[]): RoundThreeSeed[] {
  return entrants
    .slice()
    .sort(
      (a, b) =>
        b.total - a.total ||
        a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }),
    )
    .map((e, i) => ({ ...e, seed: i + 1 }));
}

export function drawRoundThree(
  entrants: RoundThreeEntrant[],
  byes = ROUND_THREE_BYES,
): RoundThreeDraw {
  const seeds = rankEntrants(entrants);
  const playing = seeds.slice(byes);

  // Everybody has to have an opponent. An odd field means the bye count is
  // wrong for this many competitors, which is a decision for a person, not
  // something to paper over by quietly leaving somebody out.
  if (playing.length % 2 !== 0) {
    throw new Error(
      `${playing.length} competitors left after ${byes} byes, which cannot be paired`,
    );
  }

  const half = playing.length / 2;
  const matches: RoundThreeMatch[] = Array.from({ length: half }, (_, i) => ({
    number: i + 1,
    top: playing[i]!,
    bottom: playing[playing.length - 1 - i]!,
  }));

  return { seeds, byes: seeds.slice(0, byes), matches };
}
