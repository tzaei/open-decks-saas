import { BRAND } from "./brand.ts";
/**
 * The letters after Knockout Round Four, October 7.
 *
 * Three pieces of news: through, saved, out. The two still in also get the
 * new end of the season laid out plainly, because it changed on the night and
 * this is the first time most of them will read it rather than hear it over a
 * PA. No scores and no judges, the same as every knockout letter.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type RoundFourOutcome = "through" | "saved" | "out";

export type RoundFourRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  outcome: RoundFourOutcome;
  opponent: string;
};

export type RoundFourLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  outcome: RoundFourOutcome;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;
const KICKER = "Knockout Round Four";

/** The new end of the season, in the same words for everybody still in. */
function schedule(): string[] {
  return [
    `## The rest of the season`,
    `The season has grown. A huge opportunity came up, and with this much talent in the competition we want you in front of the biggest crowds we can find.`,
    [
      `- Oct 14: Sixteen become eight`,
      `- Oct 21: Eight become four`,
      `- Oct 28: The Final Remix, 10 PM to 2 AM`,
    ].join("\n"),
    `The **Final Remix** is a full room of up to 1,000 people, and it is going out on the radio. Head to head every week until then, and the sets get longer as the field gets smaller.`,
    `## You are required on Wednesday, October 14`,
    `Same as before: check in as early as you can. More information, including who you are up against and your set length, will go out in a few days.`,
    `~ The energy in the room counts toward your score, so keep bringing your people.`,
  ];
}

export function roundFourResultLetters(rows: RoundFourRow[]): RoundFourLetter[] {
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
        subject: `${row.stageName}, you're in the last 16`,
        preheader: `You won your match. Next up: Wednesday, October 14.`,
        paragraphs: [
          `${row.stageName}, you won your match on **Wednesday, October 7**. You are in the **last 16**.`,
          `~ You came through against ${row.opponent}.`,
          `---`,
          ...schedule(),
        ],
        cta: { label: "See the results", url: `${SITE}/#knockouts` },
        banner: { kicker: KICKER, title: "Last 16", note: "THROUGH" },
      };
    }

    if (row.outcome === "saved") {
      return {
        ...base,
        subject: `${row.stageName}, you've been given a second chance`,
        preheader: `Saved. You're in the last 16.`,
        paragraphs: [
          `${row.stageName}, you lost your match on the night. You are still in.`,
          `You have been **saved**, and you are going through to the **last 16**. Your name is on the board and your run continues.`,
          `~ The result of the match itself stands. ${row.opponent} won it, and that is not being taken off them. You are going through alongside.`,
          `---`,
          ...schedule(),
        ],
        cta: { label: "See the results", url: `${SITE}/#knockouts` },
        banner: { kicker: KICKER, title: "Saved", note: "STILL IN" },
      };
    }

    return {
      ...base,
      subject: `${row.stageName}, thank you for playing OPEN DECKS`,
      preheader: `Your run ends here. Thank you for playing it.`,
      paragraphs: [
        `${row.stageName}, you played your knockout match on **Wednesday, October 7**. ${row.opponent} took the match, which means your run in the competition ends here.`,
        `---`,
        `## Thank you, genuinely`,
        `You came through the OPEN DECKS weeks and three rounds of knockouts to reach the last twenty-four, then played one more head to head in a full room. Most people who say they will never do it.`,
        `We really appreciate you and the time you put into this, and we hope to see you back at The Warehouse.`,
        `~ The Final Remix is Wednesday, October 28. We would love to see you in the crowd.`,
      ],
      cta: { label: "See every result", url: `${SITE}/#knockouts` },
      banner: { kicker: KICKER, title: "Thank you", note: "OCTOBER 7" },
    };
  });
}
