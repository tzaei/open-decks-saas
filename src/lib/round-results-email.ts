import { BRAND } from "./brand.ts";
/**
 * The results letters for a knockout night from October 14 on.
 *
 * Three pieces of news: through, saved, out. Short, because the details of
 * the next night follow separately. No scores and no judges, the same as
 * every knockout letter.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type RoundOutcome = "through" | "saved" | "out";

export type RoundResultRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  outcome: RoundOutcome;
  opponent: string;
};

export type RoundNight = {
  /** "Knockout Round of 16". */
  name: string;
  /** "Wednesday, October 14". */
  playedOn: string;
  /** "Wednesday, October 21". */
  nextOn: string;
  /** "last sixteen", how far an eliminated DJ got. */
  reached: string;
};

export type RoundResultLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  outcome: RoundOutcome;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;

export function roundResultLetters(rows: RoundResultRow[], night: RoundNight): RoundResultLetter[] {
  const nextShort = night.nextOn.replace(/^\w+, /, "");
  const playedShort = night.playedOn.replace(/^\w+, /, "");
  const whatsNext = [
    `## You are required on ${night.nextOn}`,
    `That is the next night you play, and the last one before the Final Remix. More information will go out in a few days.`,
    `~ The energy in the room counts toward your score, so keep bringing your people.`,
  ];

  return rows.map((row) => {
    const base = {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      outcome: row.outcome,
      photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
    };

    if (row.outcome === "through") {
      return {
        ...base,
        subject: `${row.stageName}, you're through to ${nextShort}`,
        preheader: `You won your match. More information in a few days.`,
        paragraphs: [
          `${row.stageName}, you won your match on **${night.playedOn}**. You are through to the next round.`,
          `~ You came through against ${row.opponent}.`,
          `---`,
          ...whatsNext,
        ],
        cta: { label: "See the results", url: `${SITE}/#knockouts` },
        banner: { kicker: night.name, title: "Through", note: playedShort.toUpperCase() },
      };
    }

    if (row.outcome === "saved") {
      return {
        ...base,
        subject: `${row.stageName}, you've been given a second chance`,
        preheader: `Saved. You're through to ${nextShort}.`,
        paragraphs: [
          `${row.stageName}, you lost your match on the night. You are still in.`,
          `You have been **saved**, and you are going through to **${night.nextOn}**. Your run continues.`,
          `~ The result of the match itself stands. ${row.opponent} won it, and that is not being taken off them. You are going through alongside.`,
          `---`,
          ...whatsNext,
        ],
        cta: { label: "See the results", url: `${SITE}/#knockouts` },
        banner: { kicker: night.name, title: "Saved", note: "STILL IN" },
      };
    }

    return {
      ...base,
      subject: `${row.stageName}, thank you for playing OPEN DECKS`,
      preheader: `Your run ends here. Thank you for playing it.`,
      paragraphs: [
        `${row.stageName}, you played your match on **${night.playedOn}**. ${row.opponent} took it, which means your run in the competition ends here.`,
        `---`,
        `## Thank you, genuinely`,
        `You came through the OPEN DECKS weeks and every knockout night to reach the ${night.reached}, then played 20 minutes head to head in a full room. That is a serious run.`,
        `We really appreciate you and the time you put into this, and we hope to see you back at The Warehouse.`,
        `~ The Final Remix is Wednesday, October 28. We would love to see you in the crowd.`,
      ],
      cta: { label: "See every result", url: `${SITE}/#knockouts` },
      banner: { kicker: night.name, title: "Thank you", note: playedShort.toUpperCase() },
    };
  });
}
