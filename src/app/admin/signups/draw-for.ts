/**
 * Which night the page's check-ins and draws are for, as the rows need it
 * (see drawTarget in lib/draw-night.ts). "tonight" needs no questions; "late"
 * (this week's night, after the fact) and "new" (a night not on the calendar)
 * both ask staff to confirm.
 */
export type DrawFor = {
  kind: "tonight" | "late" | "new";
  /** The night's calendar id; null for a new night. */
  eventId: string | null;
  /** "Open Decks Night 2". */
  label: string;
  /** "Wed, Nov 11". */
  day: string;
  /** "Voting opens Fri, Nov 13, 12 PM and closes Mon, Nov 16, 12 PM." or null. */
  voting: string | null;
  /** Voting for that night is already open: a late add gets less time. */
  votingOpen: boolean;
};
