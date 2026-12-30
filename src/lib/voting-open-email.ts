import { BRAND } from "./brand.ts";
/**
 * The letter that goes out the moment a week's voting opens.
 *
 * Everyone drawn that week already has the you're-on-the-board email, sent on
 * the night. That one says *when* voting opens; this one says it *is* open,
 * which is a different message and lands at a different moment — the Friday
 * morning when the thing they were told to wait for actually starts.
 *
 * It exists because the gap between being drawn and being votable is now two
 * or three days. A competitor drawn on Wednesday reads "voting opens Friday",
 * puts the phone down, and there is nothing after that to tell them the window
 * has started. The share they would have posted at 9am on Friday is the single
 * most valuable thing they can do for their own count, and until now nothing
 * asked them for it at the hour it mattered.
 *
 * One letter per competitor: their name, their photograph, their page. Nobody
 * gets a link to the roster and has to go and find themselves in it.
 *
 * Pure functions on plain rows, so every word can be pinned by a test without
 * a database or a send.
 */

export type OpenRow = {
  stageName: string;
  slug: string;
  email: string | null;
  /**
   * A raster image on a public URL, or null.
   *
   * The generated stand-in portrait is an SVG, which mail clients will not
   * render — a competitor with no photograph gets the letter without one
   * rather than a broken image where their face should be.
   */
  photoUrl: string | null;
};

export type OpenLetter = {
  to: string | null;
  stageName: string;
  /** Their slug, so a list of these has a stable key and a linkable page. */
  slug: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;

/** "Monday, August 24 at 9:00 AM" — venue time, always. */
export function denverLong(iso: string): string {
  const at = new Date(iso);
  const day = at.toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const time = at.toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${day} at ${time}`;
}

/**
 * "Mon Aug 24, 9:00 AM" — the form that fits across the artwork.
 *
 * The comma the formatter puts after the weekday is dropped: the note it sits
 * in already uses a middot to separate its two halves, and "72 hours · closes
 * Mon, Aug 24 · 9:00 AM" is three separators in six words.
 */
export function denverShort(iso: string): string {
  const at = new Date(iso);
  const day = at
    .toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
    })
    .replace(",", "");
  return `${day}, ${at.toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/**
 * How long the window runs, in whole hours.
 *
 * Counted rather than asserted. "72 hours" is true of every week so far and
 * would quietly become a lie the first time staff move a deadline in the Weeks
 * panel — which is exactly the sort of edit this email must survive, because
 * it is the number a competitor plans their weekend around.
 */
export function windowHours(opensAt: string, closesAt: string): number {
  return Math.round(
    (new Date(closesAt).getTime() - new Date(opensAt).getTime()) / 3_600_000,
  );
}

export function openLetter(
  row: OpenRow,
  week: { label: string; opensAt: string; closesAt: string },
): OpenLetter {
  const page = `${SITE}/djs/${row.slug}`;
  const hours = windowHours(week.opensAt, week.closesAt);
  const closes = denverLong(week.closesAt);

  return {
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: `${row.stageName}, voting is open. You have ${hours} hours.`,
    preheader: `Your page is live and the count starts now. Closes ${closes}.`,
    // Written in the composer's own shorthand, so this letter is built from
    // the same blocks as everything else rather than from its own markup.
    paragraphs: [
      `# Voting is open`,
      `${row.stageName}, the board is live. From now until the window shuts, anyone can vote for you once a day.`,
      [
        `- Voting closes: ${closes}`,
        `- You have: ${hours} hours`,
        `- How often: once per person, per day`,
      ].join("\n"),
      `---`,
      `## The one thing that matters today`,
      `Share your page. It is the only link that votes for you, and the people who see it in the first few hours are the ones who remember to come back tomorrow and vote again.`,
      /*
       * Not "bring people to the door".
       *
       * This letter arrives two days after they played, and the door only
       * counts on the night of their own set. Telling somebody mid-window to
       * bring guests down is asking them to organize a night out that earns
       * them nothing, and the first person who tries it and sees their number
       * not move has been misled by us. Said the other way round instead, so
       * the rule is clear rather than merely absent.
       */
      `The door only counts on the night you played. Nothing at the door adds to your score now, so from here it is the votes and nothing else.`,
      `Good luck.`,
    ],
    // Named for where it goes, not for what we want them to do with it.
    // The paragraph above already says "share your page"; a button that says
    // "share" and opens a web page instead of a share sheet is a small lie.
    cta: { label: "Open your page", url: page },
    banner: {
      kicker: `${week.label} · Voting is open`,
      title: row.stageName,
      note: `${hours} hours · closes ${denverShort(week.closesAt)}`,
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null,
  };
}

/**
 * A photograph a mail client can actually render, or nothing.
 *
 * `djPhoto` falls back to a generated SVG portrait, which is right on the web
 * and useless in an inbox: Gmail, Outlook and Apple Mail all refuse SVG, so a
 * competitor with no picture would get an empty box with a red cross in it
 * where their face is meant to be. Better no photograph than that.
 */
export function mailablePhoto(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.endsWith(".svg") || path.startsWith("/dj-placeholder/")) return null;
  if (path.startsWith("http")) return path;
  /*
   * Ask the watermarker for a small plate.
   *
   * The default render is a thousand pixels wide and lands around two
   * megabytes. It is shown here at 168 across on a phone, so the full version
   * is a two-megabyte download for a picture the size of a thumbnail — paid
   * for by the recipient, on whatever connection they happen to be on. 360 is
   * a little over 2x the display size, which is what a retina screen wants
   * and nothing more.
   */
  const sized = /\/photo\/press(-v\d+)?$/.test(path) ? `${path}@360` : path;
  return `${SITE}${sized}`;
}
