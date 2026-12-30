import { BRAND } from "./brand.ts";
/**
 * The letter for the three who skip Knockout Round Three.
 *
 * Good news that has to answer one practical question before it does anything
 * else: do I need to be there on Wednesday? The answer is no, and it comes
 * first, then the invitation to come down anyway, then the night they are
 * actually needed.
 *
 * No placing and no score in it, the same as every knockout letter: "top
 * three" says what they need to know, and a number invites a comparison with
 * whoever finished fourth.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type ByeRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
};

export type ByeNight = {
  /** "Wednesday, September 30", the night they skip. */
  skipOn: string;
  /** "Wednesday, October 7", the night they play. */
  nextOn: string;
  /** How many are playing the night they skip, e.g. 34. */
  playing: number;
};

export type ByeLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;

export function byeLetters(rows: ByeRow[], night: ByeNight): ByeLetter[] {
  const nextShort = night.nextOn.replace(/^\w+, /, "");
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, you've earned a bye to ${nextShort}`,
    preheader: `You finished top three in the knockouts. ${night.skipOn} is not yours.`,
    paragraphs: [
      `${row.stageName}, you finished in the **top three** across both knockout nights, and that has earned you a **bye**.`,
      `You go straight through to the next round without playing Knockout Round Three.`,
      `---`,
      `## You are not required on ${night.skipOn}`,
      `Knockout Round Three goes ahead without you in the bracket. You will not be playing that night and there is nothing to prepare for it.`,
      `## We would love you there anyway`,
      `${night.playing} DJs are playing for their places that night, and it would mean a lot to have you in the room backing them. Come down, bring your people, and watch the bracket take shape.`,
      `## You are required on ${night.nextOn}`,
      `That is your next set. More details will be coming out shortly.`,
    ],
    cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
    banner: {
      kicker: "Knockout Round Three",
      title: "You've got a bye",
      note: `STRAIGHT TO ${nextShort.toUpperCase()}`,
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null,
  }));
}
