import { denverNightOf, toDenverISO } from "./dates.ts";

/**
 * When entries close.
 *
 * Nothing ever closed them before, because for ten weeks there was always
 * another night to be drawn on. There isn't now: after the last OPEN DECKS
 * night the hat is finished, and a form that keeps taking entries is taking
 * signatures on a competition nobody can enter. Somebody would sign the
 * agreement, get a receipt describing a draw, and never hear another word.
 *
 * The cutoff is 4 AM the morning after the final lottery night — the same 4 AM
 * boundary the rest of the site uses to decide which night a set belongs to.
 * Practically it means the form is open for the whole of the last night and
 * the hours after it, and shut by the time anybody is awake the next day.
 *
 * Derived from the calendar rather than written down. Add a night in the
 * events panel and entries open again on their own; that is the correct
 * behaviour for a second season and it means there is no date in the code to
 * remember to change.
 */

/** The 4 AM boundary the venue's day already turns on. */
export const ENTRIES_CLOSE_HOUR = 4;

/** YYYY-MM-DD, n days on. */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const at = new Date(Date.UTC(y!, m! - 1, d!));
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

/**
 * The moment entries close, or null while more nights are still to come.
 *
 * `lotteryNights` is every lottery night on the calendar, in any order. Only
 * the last one matters, and a season with none scheduled at all is treated as
 * closed rather than open forever: no nights means no draw to enter.
 */
export function entriesCloseAt(lotteryNights: string[]): string | null {
  if (lotteryNights.length === 0) return null;
  const last = lotteryNights
    .map((n) => denverNightOf(n))
    .sort()
    .at(-1)!;
  // The morning after that night, at 4 AM venue time.
  return toDenverISO(
    `${addDays(last, 1)}T${String(ENTRIES_CLOSE_HOUR).padStart(2, "0")}:00`,
  );
}

/**
 * Whether the form should still take an entry.
 *
 * Closed when the cutoff has passed, and closed when there is no lottery night
 * on the calendar at all. Open is the answer only while there is genuinely a
 * night left to be drawn on.
 */
export function entriesOpen(lotteryNights: string[], now: number = Date.now()): boolean {
  const closesAt = entriesCloseAt(lotteryNights);
  if (!closesAt) return false;
  return now < new Date(closesAt).getTime();
}
