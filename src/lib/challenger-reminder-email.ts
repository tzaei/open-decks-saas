/**
 * The letter that goes out a few days before a challenger night.
 *
 * Its whole job is turnout. The round is scored on judges plus the people a
 * competitor brings, and the first night proved how much that second half
 * weighs: door points ran from 4 to 120, and the highest judged score of the
 * twenty finished fourth. A competitor who has not read the board does not
 * know that, and the ones who found out on the night found out too late.
 *
 * So it says the arithmetic out loud rather than wishing them luck. No
 * placings, no ranking, nothing about anyone else by name — the numbers it
 * quotes are the shape of the night, which is already published, and the
 * request it makes is the only thing they can still act on.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type ReminderRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
};

export type ReminderNight = {
  /** "Challenger Week 2". */
  label: string;
  /** "Wednesday, September 9". */
  on: string;
  /** "SEP 9 · DOORS 8 PM", for the artwork. */
  note: string;
  /** "8:00 PM". */
  doors: string;
  /** How many are playing that night. */
  field: number;
};

export type ReminderLetter = {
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

export function reminderLetters(
  rows: ReminderRow[],
  night: ReminderNight,
): ReminderLetter[] {
  return rows.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, Wednesday is yours — bring your people 🔊`,
    preheader: `${night.label} is ${night.on}. The room is half the score.`,
    paragraphs: [
      `${row.stageName}, you are on **${night.on}** for ${night.label}. ${night.field} DJs, ten minutes each, three judges and a full room.`,
      [
        `- Night: ${night.on}`,
        `- Doors: ${night.doors}`,
        `- Where: The Warehouse, 2301 Blake St #200`,
        `- Playing: ${night.field} competitors, ten minutes each`,
      ].join("\n"),
      `---`,
      `## What week one looked like`,
      /* The honest version of "the crowd made or broke people". No names: the
         board is public, but a letter that points at another competitor's bad
         night is a letter about them rather than about Wednesday. */
      `The first night was **loud** — a genuinely packed room, and twenty sets that earned it. It also settled something. Every competitor was scored by the judges *and* by the people who came down and gave their name at the door, and that second number is where the night was decided: it ranged from **4 points to 120**. The **highest judged score of the whole night finished fourth**.`,
      `## So bring your people`,
      `Every person who comes down for you and gives your name at the door is points on your total. Not a favor, not atmosphere — **points**. Post it, text it, call in the group chat you have been meaning to use. The room you bring on Wednesday is the half of this you can still change.`,
      `Doors at ${night.doors}. Come early, meet your people, and be ready when we call you up.`,
    ],
    cta: { label: "See the board", url: `${SITE}/#challenger` },
    /* The artwork announces the night; the ask lives in the body under its
       own heading. A poster that opens on "bring your people" reads as the
       venue asking for a favor before it has said what for. */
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
