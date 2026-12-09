/**
 * The letter that goes out the morning of a knockout night.
 *
 * Different job from the challenger reminder, which was about turnout because
 * that round was scored on the room. A knockout is one match against one
 * person, so this is about being in the building: the first knockout night
 * lost six competitors who never checked in, and every one of those matches
 * was called without them.
 *
 * So it leads with their own fixture and the time they have to be there, and
 * says plainly what happens if they are not. The room still matters, and it is
 * asked for second, under its own heading, because a letter that opens on
 * "bring your people" reads as the venue asking a favour before it has said
 * what for.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type KnockoutReminderRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  /** Who they play. Null only if the bracket somehow has no pair. */
  opponent: string | null;
  matchNumber: number | null;
};

export type KnockoutReminderNight = {
  /** "Knockout Round Two". */
  label: string;
  /** "Wednesday, September 23". */
  on: string;
  /** "SEP 23 · ARRIVE 7:30", for the artwork. */
  note: string;
  /** "8:00 PM". */
  doors: string;
  /** "7:30", the time DJs are wanted by. */
  callTime: string;
  /** How many are playing that night. */
  field: number;
  /** "Wednesday, September 30", the night a winner plays next. */
  nextRoundOn: string;
};

export type KnockoutReminderLetter = {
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

export function knockoutReminderLetters(
  rows: KnockoutReminderRow[],
  night: KnockoutReminderNight,
): KnockoutReminderLetter[] {
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, you play tonight. Be there by ${night.callTime}.`,
    preheader: row.opponent
      ? `${night.label}, head to head against ${row.opponent}.`
      : `${night.label} is tonight.`,
    paragraphs: [
      row.opponent
        ? `${row.stageName}, you are on **${night.on}**, head to head against **${row.opponent}**${row.matchNumber ? ` in match ${row.matchNumber}` : ""}. Ten minutes each, and one of you goes through.`
        : `${row.stageName}, you are on **${night.on}** for ${night.label}. Ten minutes, head to head, and one of you goes through.`,
      [
        `- Night: ${night.on}`,
        `- Be there by: ${night.callTime}`,
        `- Doors: ${night.doors}`,
        `- Where: The Warehouse, 2301 Blake St #200`,
        `- Playing: ${night.field} competitors, ten minutes each`,
      ].join("\n"),
      `---`,
      `## Check in when you arrive`,
      /*
       * The one thing this letter exists for.
       *
       * Six competitors were marked absent on the first knockout night and
       * their matches were called without them. Saying so plainly is kinder
       * than the alternative, which is another six finding out afterwards.
       */
      `Find a member of staff and check in as soon as you get there. If you are not checked in when your match is called, we have to assume you are not in the room and the match goes ahead without you. That happened to six people on the first night and none of them meant it to.`,
      `## Be ready to go on`,
      `${night.field} DJs in one night is a tight running order, so we need to hit the ground running. Have ten minutes prepared, be ready to set up quickly, and get your levels sorted before you are called up.`,
      `## Bring your people`,
      `You are judged by the judges and by the energy in the room, so the people who show up for you count. Post it, text it, use the group chat. It is the half of tonight you can still change.`,
      `~ Win and you are through to **${night.nextRoundOn}**. Lose and your run ends tonight.`,
    ],
    cta: { label: "See the bracket", url: `${SITE}/#knockouts` },
    banner: {
      kicker: night.label,
      title: `You're up ${night.on.split(",")[0]}`,
      note: night.note,
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null,
  }));
}
