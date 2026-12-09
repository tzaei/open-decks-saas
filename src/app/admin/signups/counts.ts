import { denverNightOf } from "@/lib/dates";

/**
 * The one way the panel counts a season's entries.
 *
 * Home, Check-in & draw and the filter chips all used to count the same group
 * differently ("On deck 25", "All 14", "0 of 22 entered"), so nobody could
 * say how many people were in. One definition, one set of words:
 *
 * - Entered: this season's entries, not counting declined or duplicate rows.
 * - Waiting (still in the hat): entered and not drawn yet.
 * - Drawn: entered and drawn (they're on the board).
 * - Here (tonight): entered and checked in tonight (the night flips at 4 AM).
 * - Not counted: declined and duplicate rows, shown separately.
 */
export type CountableEntry = {
  status: string;
  checked_in_at?: string | null;
};

/** Declined and duplicate rows are kept, but they are not entries. */
export const NOT_COUNTED = ["declined", "duplicate"];

export const isCounted = (e: CountableEntry) => !NOT_COUNTED.includes(e.status);

/** Checked in for the night running at `nightKey` (from denverNightOf). */
export const isHereOn = (e: CountableEntry, nightKey: string) =>
  Boolean(e.checked_in_at && denverNightOf(e.checked_in_at) === nightKey);

export function entryCounts(entries: CountableEntry[], nightKey: string) {
  const counted = entries.filter(isCounted);
  return {
    entered: counted.length,
    inHat: counted.filter((e) => e.status === "pending").length,
    drawn: counted.filter((e) => e.status === "drawn").length,
    here: counted.filter((e) => isHereOn(e, nightKey)).length,
    /** Here and still in the hat: who a name can be drawn from tonight. */
    drawPool: counted.filter((e) => e.status === "pending" && isHereOn(e, nightKey)).length,
    notCounted: entries.length - counted.length,
  };
}

export type EntryCounts = ReturnType<typeof entryCounts>;
