/**
 * The Semi-Final letter, one per competitor still in.
 *
 * The night is a new shape, so the letter leads with the one rule that ends
 * a run before a note is played, then explains the two sets plainly enough
 * that nobody turns up with ten minutes and gets asked for twenty. Their
 * pairing comes last, because on this night it is the running order and not
 * the result.
 *
 * No scores and no seeds, the same as every knockout letter.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type SemiFixtureRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  opponent: string;
  pairing: number;
};

export type SemiFixtureNight = {
  /** "Wednesday, October 7". */
  on: string;
  /** "6:30 PM", when to be checked in by. Earlier is better. */
  checkIn: string;
  /** "7:00 PM", when the first set starts. */
  start: string;
  /** "8:00 PM", last call: not checked in by then, no set. */
  lastCall: string;
  /** "Wednesday, October 14". */
  finalOn: string;
};

export type SemiFixtureLetter = {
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

export function semiFixtureLetters(
  rows: SemiFixtureRow[],
  night: SemiFixtureNight,
): SemiFixtureLetter[] {
  const day = night.on.split(",")[0]!;
  const short = night.on.replace(/^\w+, /, "");
  const checkInShort = night.checkIn.replace(/ PM$/, "");
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, ${day}: you're paired with ${row.opponent}`,
    preheader: `Semi-Final, ${night.on}. Check in by ${night.checkIn}, the earlier the better.`,
    paragraphs: [
      // Who they are up against, first and biggest.
      `# You vs ${row.opponent}`,
      `${row.stageName}, you're in the **Knockout Semi-Final** this **${night.on}**, in **pairing ${row.pairing}** with **${row.opponent}**.`,
      [
        `- Check in by: ${night.checkIn}`,
        `- First set starts: ${night.start}`,
        `- Last call: ${night.lastCall}`,
        `- Your set: 10 minutes. Make the top 12 and you play a second set.`,
        `- Where: The Warehouse, 2301 Blake St #200`,
      ].join("\n"),
      `---`,
      `## Get there early`,
      `Come as early as you can and check in with a member of staff. Aim for **${night.checkIn}**.`,
      `**${night.lastCall} is last call.** Anyone not checked in by then won't be able to play.`,
      `## How the night works`,
      [
        `- First set: All 24 DJs play 10 minutes each`,
        `- Announced live: The 12 highest scores`,
        `- Second set: Those 12 play another 10 minutes`,
        `- The Final: The top 6, on ${night.finalOn}`,
      ].join("\n"),
      `## Be ready to play twice`,
      `Bring enough for two 10 minute sets. If you make the top 12, you play again that night.`,
      `## Bring your people`,
      `The energy in the room counts toward your score. A crowd that is there for you makes a difference, so bring your friends and anyone who wants to back you.`,
      `~ Your pairing sets the running order. It's your own score that counts, not who you're paired with.`,
    ],
    cta: { label: "See the draw", url: `${SITE}/#knockouts` },
    banner: {
      kicker: "Knockout Semi-Final",
      title: `You're up ${day}`,
      note: `${short.toUpperCase()} · CHECK IN ${checkInShort}`,
    },
    photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
  }));
}
