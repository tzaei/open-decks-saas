import { denverNightOf, toDenverISO } from "./dates.ts";

/**
 * A competition week, once a week is two nights.
 *
 * Week one was one night with one clock: you played Wednesday and your 72
 * hours started when your name came out of the hat. That rule cannot survive a
 * second night in the same week. A Wednesday DJ would collect votes for a full
 * day before the Thursday field had played a note, and the two would be ranked
 * against each other on the same board — the exact unfairness the shared
 * deadline was introduced to prevent, reintroduced from the other end.
 *
 * So the week owns the clock, not the night. Both nights play, then voting
 * opens for everyone at once on Friday morning and runs 72 hours to Monday
 * morning. Whether you were drawn on Wednesday or Thursday, you get the same
 * window, the same weekend, and the same board.
 *
 * The cost is a gap: a Wednesday competitor plays and then waits until Friday
 * before anyone can vote for them. That is deliberate, and it is the price of
 * the two nights being one contest. It also has a use — it gives them a day to
 * tell people to be ready, which is the thing the profile pages are for.
 */

/** Voting opens Friday and closes Monday, both at this hour, venue time. */
export const WEEK_VOTING_HOUR = 9;

export type WeekWindow = {
  /** Friday 9am venue time, as UTC ISO. */
  opens: string;
  /** Monday 9am venue time, as UTC ISO. Exactly 72 hours later. */
  closes: string;
  /** The Wednesday that starts this week, YYYY-MM-DD venue time. */
  weekOf: string;
};

/** YYYY-MM-DD, n days after the given one. Calendar maths, no timezone. */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const at = new Date(Date.UTC(y!, m! - 1, d!));
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/** Day of week for a YYYY-MM-DD, 0 = Sunday. */
function weekdayOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

/**
 * The window for the week containing a given show.
 *
 * Takes the night the competitor actually played and walks back to that week's
 * Wednesday, so Wednesday and Thursday of the same week resolve to one
 * identical window — which is what makes them one cohort everywhere else in
 * the system, since a cohort is defined by its shared closing time.
 *
 * A show on any other weekday is treated as belonging to the week whose
 * Wednesday most recently passed. That is a safety net for a night that gets
 * moved, not an invitation to schedule one: it keeps a rescheduled show inside
 * a real week rather than inventing a private one for it.
 *
 * Times are built through `toDenverISO`, so the two DST changes in a season
 * land on the correct absolute instants rather than drifting an hour.
 */
export function weekWindowFor(playedAt: string | Date): WeekWindow {
  // The night, not the timestamp: a set that runs past midnight still belongs
  // to the night it started on. Same rule the door screen uses.
  const night = denverNightOf(playedAt);

  // Back up to Wednesday (3). Thursday returns 1, Wednesday returns 0.
  const back = (weekdayOf(night) - 3 + 7) % 7;
  const weekOf = addDays(night, -back);

  const friday = addDays(weekOf, 2);
  const monday = addDays(weekOf, 5);
  const hh = String(WEEK_VOTING_HOUR).padStart(2, "0");

  return {
    weekOf,
    opens: toDenverISO(`${friday}T${hh}:00`),
    closes: toDenverISO(`${monday}T${hh}:00`),
  };
}

/**
 * The nights that make up a week, for grouping the calendar.
 *
 * Returned as venue-time dates rather than events so the schedule can group
 * whatever it has — a week with only its Wednesday booked still groups.
 */
export function nightsOfWeek(weekOf: string): { wednesday: string; thursday: string } {
  return { wednesday: weekOf, thursday: addDays(weekOf, 1) };
}

/** Which week a night belongs to, for grouping. */
export function weekOfNight(playedAt: string | Date): string {
  return weekWindowFor(playedAt).weekOf;
}
