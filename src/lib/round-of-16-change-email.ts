/**
 * The letters for the October 14 change.
 *
 * Three kinds: a DJ whose opponent changed, Bender who was brought back, and
 * the three excused for prior bookings who play off next week. Each says the
 * one thing that changed for that person first, then the times.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type ChangeKind = "new_opponent" | "brought_back" | "excused";

export type ChangeRow = {
  kind: ChangeKind;
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  /** Tonight's opponent. Null for the excused. */
  opponent: string | null;
  /** Who they were drawn against before the change. */
  previousOpponent: string | null;
  matchNumber: number | null;
  /** For the excused: the other two in the play-off. */
  playoffWith: string[];
};

export type ChangeLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  kind: ChangeKind;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = "https://opendecks.taverndenver.com";

const tonightCard = [
  `- Be there by: 7:30 PM`,
  `- Starts: 8:00 PM`,
  `- Your set: 20 minutes`,
  `- Where: The Warehouse, 2301 Blake St #200`,
].join("\n");

const and = (names: string[]) => names.join(" and ");

export function roundOf16ChangeLetters(rows: ChangeRow[]): ChangeLetter[] {
  return rows.map((row) => {
    const base = {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      kind: row.kind,
      photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
    };

    if (row.kind === "new_opponent") {
      return {
        ...base,
        subject: `${row.stageName}, a change tonight: you vs ${row.opponent}`,
        preheader: `New opponent for the Round of 16 tonight. Be there by 7:30 PM.`,
        paragraphs: [
          `# You vs ${row.opponent}`,
          `${row.stageName}, a change to tonight's bracket. ${row.previousOpponent} is excused for a prior booking, so you are now up against **${row.opponent}**.`,
          tonightCard,
          `---`,
          `Everything else is the same: 20 minutes on the decks, and the winner of your match goes through to **Wednesday, October 21**.`,
          `~ The energy in the room counts toward your score, so bring your people.`,
        ],
        cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
        banner: { kicker: "Knockout Round of 16", title: "Bracket change", note: "TONIGHT · ARRIVE 7:30" },
      };
    }

    if (row.kind === "brought_back") {
      return {
        ...base,
        subject: `${row.stageName}, you're back in: tonight vs ${row.opponent}`,
        preheader: `You've been saved into the Round of 16 tonight. Be there by 7:30 PM.`,
        paragraphs: [
          `# You're back in`,
          `${row.stageName}, you have been **saved** into the Round of 16. You play **tonight, Wednesday, October 14**, against **${row.opponent}**.`,
          `We know it is short notice. We would love to have you back on the decks.`,
          tonightCard,
          `---`,
          `## 20 minutes on the decks`,
          `Sets are longer from here, so come ready to fill all of it. Win your match and you are through to **Wednesday, October 21**.`,
          `~ The energy in the room counts toward your score, so bring your people.`,
        ],
        cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
        banner: { kicker: "Knockout Round of 16", title: "You're back in", note: "TONIGHT · ARRIVE 7:30" },
      };
    }

    return {
      ...base,
      subject: `${row.stageName}, your play-off on October 21`,
      preheader: `You're excused tonight and still in. Next Wednesday opens with your play-off.`,
      paragraphs: [
        `# Your play-off is October 21`,
        `${row.stageName}, you are excused from tonight's Round of 16 for your prior booking, and you are **still in**.`,
        `Next **Wednesday, October 21** opens with a play-off between you, ${and(row.playoffWith)}, for the **last place in the final eight**. The winner goes straight into the quarter-final that same night.`,
        [
          `- Night: Wednesday, October 21`,
          `- Be there by: 7:30 PM`,
          `- Starts: 8:00 PM`,
          `- Where: The Warehouse, 2301 Blake St #200`,
        ].join("\n"),
        `---`,
        `## Be ready to play twice`,
        `If you win the play-off, you play again that night in the quarter-final. Set lengths for the night are coming shortly.`,
        `~ The energy in the room counts toward your score, so bring your people.`,
      ],
      cta: { label: "See next week", url: `${SITE}/#knockouts` },
      banner: { kicker: "Knockout Quarter-Final", title: "Play-off", note: "OCTOBER 21 · ARRIVE 7:30" },
    };
  });
}
