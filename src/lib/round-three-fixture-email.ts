/**
 * The Round Three fixture letter, one per competitor playing that night.
 *
 * Three things, in the order somebody needs them: who they are up against,
 * when to be in the building, and where to see the whole draw. Nothing about
 * seeding arithmetic or scores; the bracket carries that for anyone who wants
 * it, and a number in a letter invites comparisons nobody asked for.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type FixtureRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  opponent: string;
  matchNumber: number;
};

export type FixtureNight = {
  /** "Wednesday, September 30". */
  on: string;
  /** "8:00 PM". */
  doors: string;
  /** "7:30". */
  callTime: string;
  /** "8:00 PM", the check-in deadline. Not checked in by then is disqualified. */
  cutoff: string;
  /** "Wednesday, October 7", where a winner goes next. */
  nextOn: string;
  /** "SEP 30 · ARRIVE 7:30", for the artwork. */
  note: string;
};

export type FixtureLetter = {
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

const SITE = "https://opendecks.taverndenver.com";

export function roundThreeFixtureLetters(
  rows: FixtureRow[],
  night: FixtureNight,
  /**
   * The reminder a day or so before: the same information, opened as a
   * reminder. Says "this Wednesday" rather than "tomorrow" so it still reads
   * right if the send lands later than planned.
   */
  options: { reminder?: boolean } = {},
): FixtureLetter[] {
  const reminder = options.reminder === true;
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: reminder
      ? `${row.stageName}, this Wednesday: you're up against ${row.opponent}`
      : `${row.stageName}, Round Three: you're up against ${row.opponent}`,
    preheader: `${reminder ? "A reminder. " : ""}${night.on}. Be there by ${night.callTime}, and check in by ${night.cutoff} to keep your spot.`,
    paragraphs: [
      reminder
        ? `${row.stageName}, a reminder: **Knockout Round Three** is this **${night.on}**, and you are head to head against **${row.opponent}** in match ${row.matchNumber}. Ten minutes each, and one of you goes through.`
        : `${row.stageName}, you are in **Knockout Round Three** on **${night.on}**, head to head against **${row.opponent}** in match ${row.matchNumber}. Ten minutes each, and one of you goes through.`,
      /*
       * The one rule that ends a run before a note is played, so it is the
       * biggest thing in the letter and sits above everything practical.
       * Put as what to do rather than as a threat: the consequence is in the
       * body, stated plainly once.
       */
      `# Check in by ${night.cutoff} to keep your spot.`,
      [
        `- Night: ${night.on}`,
        `- Be there by: ${night.callTime}`,
        `- Doors: ${night.doors}`,
        `- Where: The Warehouse, 2301 Blake St #200`,
        `- Your set: ten minutes`,
      ].join("\n"),
      `---`,
      `## Be there by ${night.callTime}`,
      `It is a full night and we need to hit the ground running. Arrive by ${night.callTime}, find a member of staff and check in, and have your ten minutes ready to go. **We can't hold a spot past ${night.cutoff}**, so anyone who hasn't checked in by then won't be able to play.`,
      `## See the brackets`,
      `Every match for the night is on the front page, along with the three who have a bye into the next round.`,
      `~ Win and you are through to **${night.nextOn}**.`,
    ],
    cta: { label: "See the brackets", url: `${SITE}/#knockouts` },
    banner: {
      kicker: "Knockout Round Three",
      title: `You're up ${night.on.split(",")[0]}`,
      note: night.note,
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null,
  }));
}
