import { BRAND } from "./brand.ts";
/**
 * The week-results emails, rendered at send time — not at schedule time.
 *
 * The job that sends these fires minutes after the windows shut, and the
 * whole point of scheduling is that nobody is awake to press the button. So
 * nothing is pre-rendered: the standings are read the moment the job runs,
 * because votes land right up to midnight and an email drafted at 9pm would
 * congratulate the wrong winner.
 *
 * Pure functions, so the ranking and both letters are pinned by tests without
 * a database.
 */

export type ResultRow = {
  stageName: string;
  email: string | null;
  votes: number;
  doorVotes: number;
  doorGuests: number;
};

export type RankedResult = ResultRow & {
  rank: number;
  tied: boolean;
};

/**
 * Competition ranking: equal counts share a position (1, 1, 3), and a shared
 * first place means there is no unique winner to congratulate.
 */
export function rankResults(rows: ResultRow[]): RankedResult[] {
  return rows
    .slice()
    .sort((a, b) => b.votes - a.votes || a.stageName.localeCompare(b.stageName))
    .map((row, _, all) => {
      const ahead = all.filter((o) => o.votes > row.votes).length;
      const level = all.filter((o) => o.votes === row.votes).length;
      return { ...row, rank: ahead + 1, tied: level > 1 };
    });
}

/** "1st", "2nd", "3rd", "4th"… — correct through the teens. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const suffix = ["th", "st", "nd", "rd"][n % 10 <= 3 ? n % 10 : 0];
  return `${n}${suffix}`;
}

export type ResultsEmail = {
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
};

const BOARD_CTA = {
  label: "See the final board",
  url: `${BRAND.site}/djs`,
};

/**
 * A letter as text with holes in it, rather than as code.
 *
 * The wording of these changes between one week and the next — a rule gets
 * clarified in the room, someone decides the bonus is worded wrong — and every
 * one of those changes used to be a deploy. Holding the copy as a template
 * means the person who knows what the rules are can fix the sentence at
 * eleven at night without going through me.
 *
 * The numbers stay out of the editor's hands. A placeholder is filled per
 * competitor at send time, so a template written once is still correct for the
 * DJ who came fourth with no door guests.
 */
export type LetterTemplate = {
  subject: string;
  preheader: string;
  /** The body. A blank line starts a new paragraph. */
  body: string;
};

/** What each placeholder is worth, and what it is for. */
export const LETTER_TOKENS: { token: string; means: string }[] = [
  { token: "{name}", means: "their stage name" },
  { token: "{votes}", means: "their final count, e.g. 1,204" },
  { token: "{place}", means: "where they finished, 1st, or tied for 3rd" },
  { token: "{field}", means: "how many competitors were in the week" },
  { token: "{week}", means: "the week's name, e.g. Week One" },
  {
    token: "{door}",
    means: "a sentence about their door guests, empty for anyone who brought none",
  },
  {
    token: "{drawn_again}",
    means:
      "what being finished with OPEN DECKS means, which changes once the last night has been drawn",
  },
  {
    token: "{door_timing}",
    means: "when the double-at-the-door rule starts mattering, with the next round's date when there is one",
  },
  {
    token: "{signoff}",
    means: "the closing promise about Challenger Nights, dated once they are scheduled",
  },
  {
    token: "{stats}",
    means:
      "the numbers as a facts card — count, placing, and door votes where there were any. Put it on a line of its own.",
  },
];

/** Fills the holes for one competitor. Unknown placeholders are left alone. */
export function fillLetter(
  template: LetterTemplate,
  row: RankedResult,
  field: number,
  weekLabel: string,
  /**
   * Facts about the week that the letter must not assume.
   *
   * Both templates used to say "the clocks stopped at midnight", true of week
   * one and wrong from week two onward, where voting closes Monday at 9am. And
   * the winner's letter promised "$250" outright, which is a payment being
   * announced by a template rather than by the venue. Neither belongs in prose
   * a developer writes once.
   */
  week: {
    closesAt?: string | null;
    bonus?: number | null;
    /**
     * Whether any OPEN DECKS night is still to come after this week.
     *
     * False for the last week of the season, and the letter reads completely
     * differently for it: there is no "next out of the hat" to come and watch,
     * and the door rule stops being a thing to think about later.
     */
    moreLottery?: boolean;
    /** The next competition night after this week, when there is one. */
    nextRound?: { label: string; on: string } | null;
  } = {},
): ResultsEmail {
  const closedWhen = week.closesAt
    ? `${new Date(week.closesAt).toLocaleDateString("en-US", {
        timeZone: "America/Denver",
        weekday: "long",
      })} at ${new Date(week.closesAt).toLocaleTimeString("en-US", {
        timeZone: "America/Denver",
        hour: "numeric",
        minute: "2-digit",
      })} Denver time`
    : "when the window closed";

  const more = week.moreLottery !== false;
  const next = week.nextRound ?? null;

  const vars: Record<string, string> = {
    name: row.stageName,
    votes: row.votes.toLocaleString(),
    place: row.tied ? `tied for ${ordinal(row.rank)}` : ordinal(row.rank),
    field: String(field),
    week: weekLabel,
    // Written as a whole sentence rather than a bare number: a template can't
    // say "that includes the 0 your guests added" gracefully, so the empty
    // case has to disappear entirely rather than resolve to a zero.
    door:
      row.doorVotes > 0
        ? ` That includes the ${row.doorVotes} your guests added at the door.`
        : "",
    /*
     * The same three numbers, as rows in a card rather than as a sentence.
     *
     * A placing buried in the middle of a paragraph is read once and
     * forgotten; it is also the only part of this letter anybody screenshots.
     * Assembled here rather than left to the editor because these are facts
     * about the count, and the count is not something a wording change should
     * be able to alter.
     */
    stats: [
      `- Final count: ${row.votes.toLocaleString()} votes`,
      `- Where you finished: ${row.tied ? `tied ${ordinal(row.rank)}` : ordinal(row.rank)} of ${field}`,
      ...(row.doorVotes > 0
        ? [`- From the door: ${row.doorVotes} of those, from guests who gave your name`]
        : []),
    ].join("\n"),
    // "voting closed Monday at 9:00 AM", from the week's own row.
    closed: closedWhen,
    /*
     * What being finished with OPEN DECKS actually means, which depends on
     * whether OPEN DECKS is finished.
     *
     * The shipped sentence told everyone they could not be drawn again "on the
     * remaining lottery nights" and invited them back to watch "whoever's next
     * out of the hat". After the last week there are no remaining nights and
     * nobody is next: it points people at a night that does not exist.
     */
    drawn_again: more
      ? "Two things follow from that: you **can't be drawn again** on the remaining lottery nights, and you're **not required to be there**. We'd love to see you anyway, come through and support whoever's next out of the hat."
      // Not "two things follow" — only one does, and the sentence that
      // introduced a pair has to go with the pair.
      : "The OPEN DECKS draws are finished for the season. Every name that was coming out of the hat has come out, and the board is set.",
    /*
     * When the door starts counting double.
     *
     * "Nothing to organize yet" is right in the middle of the season and
     * actively costly at the end of it — the first Challenger Night can be
     * days away, and a competitor told to sit on their hands is a competitor
     * who does not fill the room on the night it finally counts.
     */
    door_timing: next
      ? `The next one is **${next.label} on ${next.on}**, so it is worth thinking about now rather than later.`
      : more
        ? "It doesn't apply to the OPEN DECKS nights in between, so there's nothing to organize yet."
        : "It starts from your next night on, so it is worth thinking about now.",
    /** The sign-off, which is a different promise once the rounds are close. */
    signoff: next
      ? `**${next.label}s start ${next.on}.** The full rules land before the first one, watch this inbox.`
      : "More on Challenger Nights as we close out the last OPEN DECKS weeks, watch this inbox.",
    // A whole paragraph, or nothing at all. A week with no bonus must not
    // leave a sentence behind explaining that there isn't one.
    bonus:
      week.bonus && week.bonus > 0
        ? `That makes the **$${week.bonus} ${weekLabel} bonus** yours. One of our staff will contact you in the next couple of days to sort it out, nothing you need to do.`
        : "",
  };
  const fill = (text: string) =>
    text.replace(/\{(\w+)\}/g, (whole, key: string) =>
      key in vars ? vars[key]! : whole,
    );

  return {
    subject: fill(template.subject),
    preheader: fill(template.preheader),
    paragraphs: fill(template.body)
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean),
    cta: BOARD_CTA,
  };
}

/** The letter to the unique winner of the week, as shipped. */
export const DEFAULT_WINNER: LetterTemplate = {
  subject: "{week} is yours, you finished #1 at OPEN DECKS",
  preheader: "{votes} votes, first of {field}. You finished top of the week.",
  body: `# You won {week}

{name}, voting closed {closed}. The count is final.

{stats}

{bonus}

---

## What your number is worth now

Your total doesn't retire with the week, it becomes your **position in the standings**, and that position is what everything after the OPEN DECKS weeks is built on. On **Challenger Nights**, who you can face depends on where you sit. In the **knockout rounds**, seeding comes from vote totals, the way sports brackets work. Every vote you banked keeps working for you.

## When your next night comes

**The room counts.** From your Challenger Night onward, and in every knockout round after it, each person you bring through the door is worth **two votes** on top of whatever they cast on their phones. {door_timing} Who you can get through the door is the fastest way to move your number.

{signoff}

Voting on your set is closed and the number stands. Your profile and your posters stay live, keep sharing them.`,
};

/** The letter to everyone else on the night, as shipped. */
export const DEFAULT_STANDARD: LetterTemplate = {
  subject: "Your {week} result is final, and it carries forward",
  preheader: "{votes} votes, {place} of {field}. Here's what that's worth next.",
  body: `# {week} is final

{name}, voting closed {closed}. Here is where you landed.

{stats}

---

## Your OPEN DECKS night is done

{drawn_again}

## Nothing resets

Your {week} total is your **position in the standings**, and that position decides what comes next. On **Challenger Nights**, who you can challenge depends on where you sit. In the **knockouts**, seeding comes from vote totals, the way sports brackets work. The higher you finish, the better your road.

## When your next night comes

**The room counts.** From your Challenger Night onward, and in every knockout round after it, each person you bring through the door is worth **two votes** on top of whatever they cast on their phones. {door_timing} Who you can get through the door is the fastest way to move your number.

{signoff}`,
};

/** The winner's letter, from the default template. */
export function winnerEmail(
  row: RankedResult,
  field: number,
  weekLabel: string,
  week: {
    closesAt?: string | null;
    bonus?: number | null;
    /**
     * Whether any OPEN DECKS night is still to come after this week.
     *
     * False for the last week of the season, and the letter reads completely
     * differently for it: there is no "next out of the hat" to come and watch,
     * and the door rule stops being a thing to think about later.
     */
    moreLottery?: boolean;
    /** The next competition night after this week, when there is one. */
    nextRound?: { label: string; on: string } | null;
  } = {},
): ResultsEmail {
  return fillLetter(DEFAULT_WINNER, row, field, weekLabel, week);
}

/** Everyone else's letter, from the default template. */
export function resultEmail(
  row: RankedResult,
  field: number,
  weekLabel: string,
  week: {
    closesAt?: string | null;
    bonus?: number | null;
    /**
     * Whether any OPEN DECKS night is still to come after this week.
     *
     * False for the last week of the season, and the letter reads completely
     * differently for it: there is no "next out of the hat" to come and watch,
     * and the door rule stops being a thing to think about later.
     */
    moreLottery?: boolean;
    /** The next competition night after this week, when there is one. */
    nextRound?: { label: string; on: string } | null;
  } = {},
): ResultsEmail {
  return fillLetter(DEFAULT_STANDARD, row, field, weekLabel, week);
}
