/**
 * The letter to everyone still in the hat, before the final draw night.
 *
 * These are the people the competition is hardest on: they entered, they may
 * have come down week after week, and their name has never come out. Nothing
 * the site sends is addressed to them — the drawn notice, the voting letters
 * and the results all go to competitors who made the board. This is the one
 * message that is theirs, and it lands on the only week where turning up still
 * changes anything.
 *
 * It states the deadline as a fact rather than a threat. After the last
 * OPEN DECKS night the draw is finished for the season: the challenger rounds
 * are contested between competitors already on the board, so there is no later
 * route in and no waiting list. Somebody who reads this and stays home should
 * at least have been told plainly.
 *
 * Pure functions on plain rows, so every claim in it is pinned by a test.
 */

export type HatRow = {
  stageName: string;
  email: string | null;
  /** Their sign-up photograph, or null. Must be a raster image on a public URL. */
  photoUrl: string | null;
};

export type HatLetter = {
  to: string | null;
  stageName: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = "https://opendecks.taverndenver.com";

/** "Wednesday, August 26" — venue time, always. */
export function nightLong(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** "Wed Aug 26" — the form that fits across the artwork. */
export function nightShort(iso: string): string {
  return new Date(iso)
    .toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
    })
    .replace(",", "");
}

export function clockAt(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });
}

export type LastNight = {
  /** When the final lottery night starts, ISO. */
  startsAt: string;
  /** When the doors open, ISO. Falls back to the start time. */
  doorsAt: string;
  /** The night's own label, for the artwork. */
  weekLabel: string;
  /** The date of the final, so the letter can name what it leads to. */
  finalOn: string | null;
  /** The grand prize, in dollars, from the site's own copy. */
  grandPrize: string;
};

export function hatLetter(row: HatRow, night: LastNight): HatLetter {
  const when = nightLong(night.startsAt);
  const doors = clockAt(night.doorsAt);

  return {
    to: row.email,
    stageName: row.stageName,
    subject: `${row.stageName}, Wednesday is the last OPEN DECKS night`,
    preheader: `The final draw of the season. Doors ${doors}, and you have to be in the room.`,
    paragraphs: [
      `# Wednesday is the last one`,
      `${row.stageName}, you are still in the hat. **${when}** is the final OPEN DECKS night of the season, and the last time any name comes out of it.`,
      [
        `- The night: ${when}`,
        `- Doors: ${doors}`,
        `- Where: The Warehouse, 2301 Blake St #200, Denver`,
        `- To be drawn: you have to be in the room`,
      ].join("\n"),
      `---`,
      `## What making the board is worth`,
      /*
       * Named in order, because "the challenger rounds" means nothing to
       * somebody who has never been on the board. The dates are the point: it
       * is six more Wednesdays, not a vague idea of a future.
       */
      `Everyone who makes the board goes into what comes next: two **Challenger Nights**, three **knockout rounds**, a **semi-final**${
        night.finalOn ? `, and the final on **${night.finalOn}**` : ""
      }.`,
      `- Grand prize: ${night.grandPrize}, a booked gig at $1,000 a month for a year`,
      // Quieter, and deliberately without a number. The pool figure and the
      // grand prize overlap, so any second number printed beside the first
      // invites adding them; what is true and worth saying is simply that more
      // goes out than the headline.
      `~ Gear, cash, merch and other prizes go out across the season too, announced night to night.`,
      /*
       * The part that is worth more than the prize to most of this list.
       *
       * Sixty-six people here will never win the competition, and they know
       * it. What being on the board actually gets them is being known to the
       * people who book the room.
       *
       * Hedged on purpose, twice: "may", and then said outright that it is
       * neither part of the prize nor promised. A booking nobody guaranteed is
       * a good surprise; a booking somebody read as guaranteed and never got is
       * a competitor who believes they were lied to, and they would be right to.
       */
      `## It is not only the competition`,
      `Making the board puts you in front of the people who book this room. Competitors may get **paid gigs at The Warehouse and the Tavern** outside OPEN DECKS, on nights that have nothing to do with the contest. It is not part of the prize and it is not promised to anyone, but it happens.`,
      `## Names only come out of the room`,
      `The draw is made from the people who are there on the night. If your name comes out and you are not in the room, it goes to somebody else. There is no list and no running order, and after Wednesday there is no other way onto the board.`,
      `You are already entered and your agreement is signed. All that is left is to turn up.`,
      `Good luck.`,
    ],
    cta: { label: "See what you're playing for", url: SITE },
    banner: {
      kicker: `${row.stageName}, you're still in the hat`,
      /*
       * "The last night" was wrong, and wrong in the direction that costs
       * somebody a season: there are seven more Wednesdays after this one, so
       * a competitor reading it as "the last night of OPEN DECKS" is reading
       * it as an ending they are not part of. It is the last night a *name is
       * drawn*, which is the only fact that matters to a person still in the
       * hat.
       */
      title: "The last draw night",
      note: `${nightShort(night.startsAt)} · Doors ${doors}`,
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName}` }
      : null,
  };
}
