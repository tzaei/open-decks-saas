import { BRAND } from "./brand.ts";
import { ordinal, rankResults, type ResultRow } from "./results-email.ts";

/**
 * The last-call letter, sent when a week's voting is nearly out of time.
 *
 * The 72-hour window has a shape to it: a burst on the Friday when the
 * opening letter lands, a quiet weekend, and then it shuts on a Monday
 * morning when nobody is looking. The quiet middle is where a competitor
 * stops sharing, and the deadline arrives without them ever knowing they were
 * two places off something.
 *
 * So this one carries the only thing that makes a person pick the phone back
 * up: where they actually stand, right now, with hours left to change it.
 *
 * It states a position and never a number. Counts stay sealed until the window
 * shuts — that is what the board does, and the reason is that a competitor who
 * knows they are eleven votes behind can go and find eleven votes, which is
 * precisely the organized push the vote rules exist to stop. A placing tells
 * them whether to bother without telling anyone what it would take.
 *
 * Pure functions on plain rows, so the wording is pinned by tests.
 */

export type StandingRow = ResultRow & { slug: string; photoUrl: string | null };

export type FinalHoursLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
  /** For the admin preview, so staff can see the order without the numbers. */
  place: string;
};

const SITE = BRAND.site;

/** "Monday, August 24 at 9:00 AM" — venue time, always. */
export function denverLong(iso: string): string {
  const at = new Date(iso);
  return `${at.toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "long",
    day: "numeric",
  })} at ${at.toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/**
 * Hours left, counted at send time rather than written into the wording.
 *
 * The job is armed for twelve hours out, but a tick can land late and a
 * deadline can be moved in the Weeks panel after the job exists. An email that
 * says "12 hours" when the clock says nine is the one mistake this letter
 * cannot afford, because the whole message is the clock.
 */
export function hoursLeft(closesAt: string, now: number): number {
  return Math.max(0, Math.round((new Date(closesAt).getTime() - now) / 3_600_000));
}

/** "3rd of 17", or "tied 3rd of 17" when the count is shared. */
export function placeLabel(rank: number, field: number, tied: boolean): string {
  return `${tied ? "tied " : ""}${ordinal(rank)} of ${field}`;
}

export function finalHoursLetters(
  rows: StandingRow[],
  week: { label: string; closesAt: string },
  now: number,
): FinalHoursLetter[] {
  const hours = hoursLeft(week.closesAt, now);
  const closes = denverLong(week.closesAt);
  const field = rows.length;

  // The same ranking the results letters use, so the position somebody is told
  // tonight is the position the final board will have counted them from.
  const ranked = rankResults(rows) as (ReturnType<typeof rankResults>[number] & {
    slug: string;
    photoUrl: string | null;
  })[];

  return ranked.map((row) => {
    const place = placeLabel(row.rank, field, row.tied);
    const leading = row.rank === 1;
    const page = `${SITE}/djs/${row.slug}`;

    return {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      place,
      subject: `${hours} hours left, ${row.stageName}. You're ${place}.`,
      preheader: `Voting closes ${closes}. Final counts go out straight after.`,
      paragraphs: [
        `# ${hours} hours left`,
        `${row.stageName}, ${week.label} voting closes ${closes}. Here is where you stand with the clock running.`,
        [
          `- Right now you are: ${place}`,
          `- Voting closes: ${closes}`,
          `- Time left: ${hours} ${hours === 1 ? "hour" : "hours"}`,
        ].join("\n"),
        `---`,
        `## Nothing is settled`,
        leading
          ? `You are top of the week with hours to go, which is exactly when a lead gets taken off somebody. One more round of shares is the difference between holding it and reading about it on Monday.`
          : `Positions move right up to the deadline, and people who vote once often forget they can vote again the next day.`,
        `## About the numbers`,
        `We are not publishing vote counts while the window is open. A running total tells anyone who wants to organize a push exactly how big a push to organize, so the board stays sealed until it shuts. **Every competitor's final count goes out with the results**, as soon as voting closes.`,
        `Good luck.`,
      ],
      cta: { label: "Open your page", url: page },
      banner: {
        kicker: `${week.label} · You're ${place}`,
        title: `${hours} hours left`,
        note: `Closes ${closes}`,
      },
      photo: row.photoUrl
        ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
        : null,
    };
  });
}
