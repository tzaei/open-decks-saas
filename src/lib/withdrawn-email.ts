import { BRAND } from "./brand.ts";
/**
 * The letter that goes to a competitor who did not turn up.
 *
 * The hardest one this site sends, and the one most easily got wrong in either
 * direction. Softened into vagueness it leaves somebody believing they are
 * still in and waiting for a bracket email that never comes. Written coldly it
 * reads as a punishment from a venue they played for.
 *
 * So it does one thing: says plainly that their run is over, says exactly why,
 * and does not dress it up as anything else. No scores — there are none, which
 * is the entire point. No ranking, no comparison to the people who did play.
 * No "better luck next time" attached to a season that has not been announced.
 *
 * It states the scale plainly — two hundred entered, sixty-six made the board,
 * twenty played a challenger night — and then stops. Where somebody finished
 * is a fact; how they should feel about it is not ours to write down.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type WithdrawnRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
};

export type WithdrawnNight = {
  /** "Challenger Week 2". */
  label: string;
  /** "Wednesday, September 9". */
  on: string;
};

export type WithdrawnLetter = {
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

export function withdrawnLetters(
  rows: WithdrawnRow[],
  night: WithdrawnNight,
): WithdrawnLetter[] {
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, your OPEN DECKS run has ended`,
    preheader: `${night.label} was scored on the night and you were not there.`,
    paragraphs: [
      `${row.stageName}, ${night.label} was played on **${night.on}** and you were not in the building. The round is scored on the night, from the room. Three judges watch each set, and the people each competitor brings through the door count on top of that. A set that is not played cannot be scored later.`,
      /* No hedging and no invitation to argue. A decision offered tentatively
         gets argued with, and then has to be defended twice. */
      /* Nothing about the board. An earlier draft told them their name stayed
         on it, which is a promise about a page that staff can change and that
         says "no show" beside them — an odd thing to offer as reassurance, and
         one more sentence for somebody to go and check. */
      `That means **your run in this competition has ended**. Your profile is still up and is marked accordingly.`,
      `---`,
      `## Where you got to`,
      /* The scale, stated and then left alone. An earlier draft followed it
         with a line about none of it being undone, which is the sound of a
         consolation prize being handed over — it tells somebody how to feel
         about their own season instead of telling them what happened. */
      /* "Played a challenger night" was wrong about the one person reading it:
         they were given the slot and did not take it. Earning it is the true
         part and the part worth saying. */
      /* Jamie's count, not the sign-up table's: entries were taken on paper at
         the venue as well as through the form, so the database undercounts.
         Numerals throughout, since the first figure is one. */
      `150 DJs signed up. 66 made the board. 40 earned a place on a challenger night, and you were one of them.`,
      `## The doors are not shut`,
      `This was a competition, not an audition, and the two are separate. **The Warehouse books DJs**, and being someone the room already knows counts for something. If you want to play here, reply to this email. That conversation has nothing to do with the bracket.`,
      /* Not "thanks for playing" — the whole letter exists because they did
         not. Thanking somebody for a thing they did not do is the one wrong
         note that would undo the rest of it. */
      `Thanks for being part of this.`,
    ],
    cta: { label: "See the board", url: `${SITE}/#challenger` },
    banner: {
      kicker: night.label,
      // Same reason the sign-off changed: the artwork cannot thank them for
      // playing a night they missed.
      title: "Thank you",
      note: night.on.toUpperCase(),
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null,
  }));
}
