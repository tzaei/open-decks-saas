import { BRAND } from "./brand.ts";
/**
 * The letters a competitor gets when a knockout night is published.
 *
 * Four different pieces of news go out of the same night, and they are not
 * variations on one letter. Somebody who won wants to know when they play
 * again; somebody who lost wants their score and a clean ending; somebody who
 * never turned up needs telling what happened without being lectured about it;
 * and the saved ones are being handed something back after being told, on the
 * night, that it was over.
 *
 * So the outcome is decided once, from the row, and each outcome writes its
 * own letter. A single template with four conditional sentences in it is how
 * you end up congratulating somebody who did not show up.
 *
 * None of them carries a scoreline. A head to head is decided by who the room
 * and the panel put through, not by a margin, and printing four judge marks
 * under "your run ends here" invites an argument about arithmetic instead of
 * saying the thing the letter is for. The totals are on the bracket for anyone
 * who wants them.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type KnockoutOutcome = "through" | "saved" | "out" | "no_show";

export type KnockoutScore = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  judge1: number | null;
  judge2: number | null;
  judge3: number | null;
  /** The judges' mark for working the room. Counted once. */
  crowd: number | null;
  /** True through, false out, null if the match was never called. */
  advanced: boolean | null;
  /** They were saved by the panel and advance despite losing. */
  saved: boolean;
  /** They checked in on the night. */
  arrived: boolean;
  /** Their opponent's name, for the letters that mention the match. */
  opponent: string | null;
  /** Their match number on the night. */
  matchNumber: number | null;
};

export type KnockoutLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  outcome: KnockoutOutcome;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
  /** For the admin list, so staff can scan the batch without opening each. */
  summary: string;
};

export type KnockoutNightCopy = {
  /** "Knockout Round One". */
  label: string;
  /** "Wednesday, September 16". */
  playedOn: string;
  /**
   * The other half of this same round, which the winners do not play.
   *
   * "Wednesday, September 23". The two knockout nights are one round split for
   * room capacity, so a competitor who won on the first night has no fixture
   * on the second and should not be sitting at home wondering if they missed
   * one.
   *
   * Null on the second night, where the other half has already been played and
   * the next Wednesday is simply the next round.
   */
  otherHalfOn: string | null;
  /** "Wednesday, September 30", the next night they are actually needed. */
  nextRoundOn: string;
};

const SITE = BRAND.site;

/** Their judged total for the night. */
export function totalFor(row: KnockoutScore): number {
  return (row.judge1 ?? 0) + (row.judge2 ?? 0) + (row.judge3 ?? 0) + (row.crowd ?? 0);
}

/**
 * Which of the four letters this row gets.
 *
 * A save beats the match result, because that is exactly what a save is. A
 * competitor who never checked in and scored nothing is a no-show rather than
 * somebody who played badly, and the difference matters: one of those letters
 * quotes a score back at them and the other must not.
 */
export function outcomeFor(row: KnockoutScore): KnockoutOutcome {
  if (row.saved) return "saved";
  if (row.advanced === true) return "through";
  if (!row.arrived && totalFor(row) === 0) return "no_show";
  return "out";
}

/**
 * What the next three Wednesdays are, for anybody still in.
 *
 * Both letters that carry it say the same thing in the same words on purpose.
 * A DJ who won and a DJ who was saved will compare notes, and two versions of
 * "do I need to be there next week" is how somebody misses a night.
 */
function whatIsNext(night: KnockoutNightCopy): string[] {
  const skip = night.otherHalfOn
    ? [
        `## Next Wednesday is not yours`,
        `**${night.otherHalfOn}** is the second half of this same round. It is the other half of the draw playing their matches, not a round you have to get through, so **you are not required** and you have nothing to prepare. Come down if you want to watch the rest of the bracket take shape. Nobody is counting who does.`,
      ]
    : [];
  return [
    ...skip,
    `## You are required on ${night.nextRoundOn}`,
    `That is the next night you play. Same as this one: ten minutes, head to head, and the room. Keep it clear in your diary now.`,
    night.otherHalfOn
      ? `~ Who you are up against depends on what happens on ${night.otherHalfOn}. You will get an email with your match once the draw is set.`
      : `~ More details for next Wednesday will be coming out shortly.`,
  ];
}

export function knockoutResultLetters(
  scores: KnockoutScore[],
  night: KnockoutNightCopy,
): KnockoutLetter[] {
  return scores.map((row) => {
    const outcome = outcomeFor(row);
    const total = totalFor(row);
    const photo = row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null;
    const base = { to: row.email, stageName: row.stageName, slug: row.slug, photo };

    if (outcome === "through") {
      return {
        ...base,
        outcome,
        subject: `${row.stageName}, you're through to the next round`,
        preheader: `You won your match. Here is when you play again.`,
        paragraphs: [
          `${row.stageName}, you won your match on **${night.playedOn}**. You are through to the next round of the knockouts.`,
          ...(row.opponent
            ? [`~ You came through against ${row.opponent}.`]
            : []),
          `---`,
          ...whatIsNext(night),
          `## The bracket`,
          `Every result from ${night.playedOn} is on the front page, with the whole draw.`,
        ],
        cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
        banner: {
          kicker: night.label,
          title: "Through",
          note: night.playedOn.toUpperCase(),
        },
        summary: `Through · ${total}`,
      };
    }

    if (outcome === "saved") {
      return {
        ...base,
        outcome,
        subject: `${row.stageName}, you've been given a second chance`,
        preheader: `Saved. You're advancing after a survivor set.`,
        paragraphs: [
          `${row.stageName}, you lost your match on the night. You are still in.`,
          `You have been **saved**, and you are advancing after a survivor set. Your name is back on the bracket and your run continues.`,
          `~ The result of the match itself stands. ${
            row.opponent ? `${row.opponent} won it` : "Your opponent won it"
          }, and that is not being taken off them. You are going through alongside.`,
          `---`,
          ...whatIsNext(night),
          `## The bracket`,
          `You are listed under Survivor Sets on the front page, with every result from ${night.playedOn}.`,
        ],
        cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
        banner: {
          kicker: night.label,
          title: "Saved",
          note: "STILL IN",
        },
        summary: `Saved · ${total}`,
      };
    }

    if (outcome === "no_show") {
      return {
        ...base,
        outcome,
        subject: `${row.stageName}, your OPEN DECKS run has ended`,
        preheader: `You weren't in the room on ${night.playedOn}.`,
        paragraphs: [
          `${row.stageName}, you were drawn${
            row.matchNumber ? ` in match ${row.matchNumber}` : ""
          } on **${night.playedOn}**${
            row.opponent ? ` against ${row.opponent}` : ""
          }, and you did not check in on the night.`,
          `The match was called without you and ${
            row.opponent ? `${row.opponent} went through` : "your opponent went through"
          }. That means your run is unfortunately over, and you are out of the competition.`,
          `~ We know life happens, and there is no hard feeling here at all. It was a full room and a long night on a tight running order, so we had to keep it moving.`,
          `---`,
          `## Thank you for entering`,
          `You got through the OPEN DECKS weeks to reach a bracket of sixty-two, and that is not nothing.`,
          `We really appreciate you and the time you put into this, and we hope to see you back at The Warehouse.`,
        ],
        cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
        banner: {
          kicker: night.label,
          title: "Not in the room",
          note: night.playedOn.toUpperCase(),
        },
        summary: `No show`,
      };
    }

    return {
      ...base,
      outcome,
      subject: `${row.stageName}, thank you for playing OPEN DECKS`,
      preheader: `Your run ends here. Thank you for playing it.`,
      paragraphs: [
        `${row.stageName}, you played your knockout match on **${night.playedOn}**. ${
          row.opponent ? `${row.opponent} took the match` : "Your opponent took the match"
        }, which means your run in the competition ends here.`,
        `---`,
        `## Thank you, genuinely`,
        `You came through the OPEN DECKS weeks into a bracket of sixty-two and played a head to head in a full room, on ten minutes, in front of three judges. Most people who say they will never do it.`,
        `We really appreciate you and the time you put into this, and we hope to see you back at The Warehouse.`,
      ],
      cta: { label: "See every result", url: `${SITE}/#knockouts` },
      banner: {
        kicker: night.label,
        title: "Thank you",
        note: night.playedOn.toUpperCase(),
      },
      summary: `Out · ${total}`,
    };
  });
}
