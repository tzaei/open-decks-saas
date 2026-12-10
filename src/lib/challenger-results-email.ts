import { BRAND } from "./brand.ts";
import { ordinal } from "./results-email.ts";
import { POINTS_PER_GUEST } from "./round-scores.ts";

/**
 * The letter a competitor gets when a challenger night is scored.
 *
 * Every number that decided their night, in the order it was worked out, and
 * nothing they have to take on trust. The whole round is judged rather than
 * voted, which means a competitor cannot watch their own total move — the
 * first they see of it is this, so it had better show the arithmetic.
 *
 * Deliberately not a ranking email. It leads with what they scored, not with
 * where they came: nineteen of the twenty did not win the night, and a letter
 * that opens on a position reads as a rejection notice to all of them.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type ChallengerScore = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  judge1: number | null;
  judge2: number | null;
  judge3: number | null;
  /** The judges' mark for working the room. Counted once. */
  crowd: number | null;
  /** Heads through the door. Worth two points each. */
  guests: number | null;
};

export type Ranked = ChallengerScore & {
  judged: number;
  doorPoints: number;
  total: number;
  place: number;
  tied: boolean;
};

export type ChallengerResultLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
  /** For the admin list, so staff can see the order without opening each one. */
  place: string;
};

const SITE = BRAND.site;

/**
 * The night in finishing order.
 *
 * Equal totals share a position and the next one skips, the same rule the
 * OPEN DECKS weeks used. Two competitors level on 102 are both ninth, and
 * nobody is tenth.
 */
export function rankNight(scores: ChallengerScore[]): Ranked[] {
  const withTotals = scores.map((s) => {
    const judged =
      (s.judge1 ?? 0) + (s.judge2 ?? 0) + (s.judge3 ?? 0) + (s.crowd ?? 0);
    const doorPoints = (s.guests ?? 0) * POINTS_PER_GUEST;
    return { ...s, judged, doorPoints, total: judged + doorPoints };
  });

  return withTotals
    .slice()
    .sort((a, b) => b.total - a.total || a.stageName.localeCompare(b.stageName))
    .map((row, _, all) => ({
      ...row,
      place: all.filter((o) => o.total > row.total).length + 1,
      tied: all.filter((o) => o.total === row.total).length > 1,
    }));
}

/** "3rd of 20", or "tied 9th of 20" when the total is shared. */
export function placeLabel(row: Ranked, field: number): string {
  return `${row.tied ? "tied " : ""}${ordinal(row.place)} of ${field}`;
}

/**
 * How far down the field a letter names a position.
 *
 * The top five are told where they came because finishing near the top is the
 * news. Below that it is not: sixteenth of twenty is a fact a competitor can
 * look up, and leading their own results email with it tells somebody still in
 * the competition that they are losing it. They get their score, which is the
 * thing they can actually read something into, and a link to the board where
 * every position is published anyway.
 */
export const RANK_SHOWN_TO = 5;

export function challengerResultLetters(
  scores: ChallengerScore[],
  night: {
    /** "Challenger Week 1". */
    label: string;
    /** When the second challenger night is, so the letter can say what follows. */
    secondNightOn: string;
    /** The night itself, for the artwork when no placing is shown. */
    playedOn?: string;
  },
): ChallengerResultLetter[] {
  const ranked = rankNight(scores);
  const field = ranked.length;

  return ranked.map((row) => {
    const place = placeLabel(row, field);
    const won = row.place === 1 && !row.tied;
    const showRank = row.place <= RANK_SHOWN_TO;

    return {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      place,
      subject: won
        ? `${row.stageName}, you won ${night.label}`
        : `${row.stageName}, here is your ${night.label} score`,
      preheader: showRank
        ? `${row.total} points, ${place}. Every number is in the email.`
        : `${row.total} points. Every number is in the email.`,
      paragraphs: [
        /* No headline here. The artwork above already carries the number in
           the display face, and printing it again two lines down in a second
           weight reads as a template rather than a result. */
        won
          ? `${row.stageName}, you finished top of ${night.label} on **${row.total} points**. Here is how it was counted.`
          : showRank
            ? `${row.stageName}, ${night.label} is scored and you finished **${place}** on **${row.total} points**. Here is how it was counted.`
            : `${row.stageName}, ${night.label} is scored. You finished on **${row.total} points**. Here is how it was counted.`,
        [
          `- Judge 1: ${show(row.judge1)}`,
          `- Judge 2: ${show(row.judge2)}`,
          `- Judge 3: ${show(row.judge3)}`,
          `- Crowd, judged (out of 10): ${show(row.crowd)}`,
          `- Judges total: ${row.judged}`,
        ].join("\n"),
        /* The door as one figure. See `round-scores`: the head counts staff
           entered were not consistent enough to publish, while the points
           themselves are right and are what the night was decided on. */
        [
          `- Total door points: ${row.doorPoints}`,
          `- Night total: ${row.total}`,
        ].join("\n"),
        `~ The crowd mark is what the judges gave you for working the room. Door points come from the people who came down and gave your name at the door.`,
        `---`,
        `## Everybody's scores`,
        `The full board for ${night.label} is up on the front page, every competitor and every number.`,
        `## What happens next`,
        `**${night.secondNightOn}** is the second Challenger Night, and the rest of the field plays it. Once that night is scored, the bracket is drawn from the standings — and **you will get an email with your place in it and the night you play**.`,
        `Nothing is decided until then. Watch this inbox.`,
      ],
      cta: { label: "See every score", url: `${SITE}/#challenger` },
      banner: {
        kicker: night.label,
        title: won ? "You won the night" : `${row.total} points`,
        // Below the top five the artwork carries the night instead of the
        // position, for the same reason the words do.
        note: showRank
          ? place.toUpperCase()
          : (night.playedOn ?? night.label).toUpperCase(),
      },
      photo: row.photoUrl
        ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
        : null,
    };
  });
}

/** A number that was entered, or a dash for one that never was. */
function show(value: number | null): string {
  return typeof value === "number" ? String(value) : "not scored";
}
