import { BRAND } from "./brand.ts";
/**
 * The letters after the Knockout Quarter-Final, October 21.
 *
 * Two pieces of news: through to the Final Remix, or out. All thirteen were
 * ranked on one points night and the top six went through. These go out a few
 * days late, so both close by owning that. No scores and no judges, the same as
 * every knockout letter.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type QuarterFinalOutcome = "final" | "out";

export type QuarterFinalRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  outcome: QuarterFinalOutcome;
};

export type QuarterFinalLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  outcome: QuarterFinalOutcome;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;
const KICKER = "Knockout Quarter-Final";

/** The same apology in both letters: the delay is the same for everybody. */
const SORRY =
  "Sorry this email is late. We had some technical issues with the site code, but those are fixed now.";

/** "A, B and C". */
function listNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function quarterFinalResultLetters(rows: QuarterFinalRow[]): QuarterFinalLetter[] {
  const finalists = rows
    .filter((r) => r.outcome === "final")
    .map((r) => r.stageName)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

  return rows.map((row) => {
    const base = {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      outcome: row.outcome,
      photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
    };

    if (row.outcome === "final") {
      const others = finalists.filter((n) => n !== row.stageName);
      return {
        ...base,
        subject: `${row.stageName}, you're in the Final Remix`,
        preheader: `Top six on October 21. The Final Remix is Wednesday, October 28.`,
        paragraphs: [
          `${row.stageName}, you finished in the **top six** on **Wednesday, October 21**. You are through to **the Final Remix**.`,
          `~ You play it with ${listNames(others)}.`,
          `## The Final Remix`,
          [
            `- Date: Wednesday, October 28`,
            `- Check in: 9:00 to 9:30 PM`,
            `- Show: 10 PM to 2 AM`,
            `- Your set: 30 minutes`,
            `- Where: The Warehouse`,
          ].join("\n"),
          `By the end of the night, one of you will be **Best DJ in Denver**.`,
          `~ The energy in the room counts, so bring your people.`,
          `---`,
          SORRY,
        ],
        cta: { label: "See the Final Six", url: `${SITE}/#knockouts` },
        banner: { kicker: KICKER, title: "Final Remix", note: "TOP SIX" },
      };
    }

    return {
      ...base,
      subject: `${row.stageName}, thank you for playing OPEN DECKS`,
      preheader: `Your run ends here. Thank you for everything you brought to it.`,
      paragraphs: [
        `${row.stageName}, you played the points night on **Wednesday, October 21**. You did not finish in the top six, which means your run in the competition ends here.`,
        `## Thank you`,
        `Thank you for your time, your sets and everything you brought to The Warehouse. Making it this far took a lot, and we have loved having you in the competition.`,
        `Keep an eye out for future OPEN DECKS nights. We would love to see you behind the decks again.`,
        `~ The Final Remix is Wednesday, October 28. We would love to see you in the crowd.`,
        `---`,
        SORRY,
      ],
      cta: { label: "See every result", url: `${SITE}/#knockouts` },
      banner: { kicker: KICKER, title: "Thank you", note: "OCTOBER 21" },
    };
  });
}

/**
 * The morning-of reminder for the six, Wednesday, October 28.
 *
 * The same facts as the letter they already have, in the same card, so the
 * one they open on the day is the only one they need.
 */
export function finalRemixReminderLetters(rows: QuarterFinalRow[]): QuarterFinalLetter[] {
  const finalists = rows.filter((r) => r.outcome === "final");
  const names = finalists
    .map((r) => r.stageName)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

  return finalists.map((row) => ({
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    outcome: row.outcome,
    photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
    subject: `${row.stageName}, the Final Remix is tonight`,
    preheader: `Check in between 9 and 9:30 PM at The Warehouse.`,
    paragraphs: [
      `${row.stageName}, it's here. The **Final Remix** is **tonight**.`,
      `~ You play it with ${listNames(names.filter((n) => n !== row.stageName))}.`,
      `## Tonight`,
      [
        `- Date: Wednesday, October 28`,
        `- Check in: 9:00 to 9:30 PM`,
        `- Show: 10 PM to 2 AM`,
        `- Your set: 30 minutes`,
        `- Where: The Warehouse`,
      ].join("\n"),
      `By the end of the night, one of you will be **Best DJ in Denver**.`,
      `We look forward to seeing you tonight.`,
      `~ The energy in the room counts, so bring your people.`,
    ],
    cta: { label: "See the Final Six", url: `${SITE}/#knockouts` },
    banner: { kicker: "The Final Remix", title: "Tonight", note: "CHECK IN 9 PM" },
  }));
}

/**
 * After the Final Remix, October 28: a thank-you to the six.
 *
 * The winner's letter congratulates them and says the grand prize is booked
 * with them next. The other five are thanked as finalists, told who won, and
 * told the bookings ahead are open to them. No scores, the same as every
 * knockout letter; they are on the site for anyone who wants them.
 */
export function finalRemixThankYouLetters(
  rows: QuarterFinalRow[],
  winnerName: string,
): QuarterFinalLetter[] {
  return rows.map((row) => {
    const won = row.stageName === winnerName;
    const base = {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      outcome: row.outcome,
      photo: row.photoUrl ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` } : null,
    };
    if (won) {
      return {
        ...base,
        subject: `${row.stageName}, you're the Best DJ in Denver 🏆`,
        preheader: `You won the Final Remix. The whole season came down to one night, and it was yours.`,
        paragraphs: [
          `# You did it.`,
          `${row.stageName}, you won **the Final Remix**. Out of every DJ who put their name in the hat this season, it came down to six, and on **Wednesday, October 28** it was **you**. You are the **Best DJ in Denver**.`,
          `What a run. Week after week you showed up, brought the energy, brought your people and took over the room, and on the biggest night of the season you delivered the set of the night. Thank you for your time, your commitment and every minute you gave this competition. You earned this.`,
          `## Your prize`,
          `**$12,000**, as a booked gig at The Warehouse: **$1,000 a month for twelve months**. We'll be in touch very soon to lock in your dates.`,
          `~ From all of us at The Warehouse: congratulations, champ. Now go celebrate.`,
        ],
        cta: { label: "See the Final Remix", url: `${SITE}/#knockouts` },
        banner: { kicker: "The Final Remix", title: "Best DJ in Denver", note: "WINNER" },
      };
    }
    return {
      ...base,
      subject: `${row.stageName}, thank you for the Final Remix`,
      preheader: `One of the last six. Thank you for everything you brought to this season.`,
      paragraphs: [
        `${row.stageName}, you played **the Final Remix** on **Wednesday, October 28**, one of the **last six** out of everyone who entered this season.`,
        `Thank you for your time, your commitment and the energy you brought to The Warehouse every week you played. Making the final took real work, and it showed every time you stepped up.`,
        `${winnerName} took the title on the night. Congratulations to them, and to you for getting there.`,
        `## What's next`,
        `We're filling in the next three months of bookings at The Warehouse, and finalists like you have a real shot at landing one of those spots. Keep an eye out.`,
        `~ Thank you for being part of the first season of OPEN DECKS.`,
      ],
      cta: { label: "See the Final Remix", url: `${SITE}/#knockouts` },
      banner: { kicker: "The Final Remix", title: "Thank you", note: "THE LAST SIX" },
    };
  });
}
