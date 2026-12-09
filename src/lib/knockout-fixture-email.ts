/**
 * The fixture letter for a knockout night after October 7.
 *
 * Who they are up against first and biggest, then the times on one card,
 * then the set length, because it doubles from last week and nobody should
 * turn up with ten minutes. No scores and no judges.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type KnockoutFixtureRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  opponent: string;
  matchNumber: number;
};

export type KnockoutFixtureNight = {
  /** "Knockout Round of 16". */
  name: string;
  /** "Wednesday, October 14". */
  on: string;
  /** "7:30 PM". */
  arrive: string;
  /** "8:00 PM". */
  start: string;
  /** "20 minutes". */
  setLength: string;
  /** "last 8". */
  winnersBecome: string;
  /** "Wednesday, October 21". */
  nextOn: string;
};

export type KnockoutFixtureLetter = {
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

export function knockoutFixtureLetters(
  rows: KnockoutFixtureRow[],
  night: KnockoutFixtureNight,
): KnockoutFixtureLetter[] {
  const day = night.on.split(",")[0]!;
  const short = night.on.replace(/^\w+, /, "");
  const arriveShort = night.arrive.replace(/ PM$/, "");
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, ${day}: you vs ${row.opponent}`,
    preheader: `${night.name}, ${night.on}. Be there by ${night.arrive}. ${night.setLength} on the decks.`,
    paragraphs: [
      `# You vs ${row.opponent}`,
      `${row.stageName}, you're in the **${night.name}** this **${night.on}**, in **match ${row.matchNumber}** against **${row.opponent}**.`,
      [
        `- Be there by: ${night.arrive}`,
        `- Starts: ${night.start}`,
        `- Your set: ${night.setLength}`,
        `- Where: The Warehouse, 2301 Blake St #200`,
      ].join("\n"),
      `---`,
      `## ${night.setLength} on the decks`,
      `Sets are longer from here. You have **${night.setLength}** this week, so come ready to fill all of it.`,
      `## Be there by ${arriveShort}`,
      `The night starts at ${night.start}. Find a member of staff and check in as soon as you arrive.`,
      `## Win and you're in the ${night.winnersBecome}`,
      `The winner of each match goes through to **${night.nextOn}**.`,
      `## Bring your people`,
      `The energy in the room counts toward your score, so bring your friends and anyone who wants to back you.`,
    ],
    cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
    banner: {
      kicker: night.name,
      title: `You're up ${day}`,
      note: `${short.toUpperCase()} · ARRIVE ${arriveShort}`,
    },
    photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
  }));
}
