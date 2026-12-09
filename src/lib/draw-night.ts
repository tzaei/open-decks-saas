/**
 * Which calendar night a draw belongs to, and the voting window that night owns.
 *
 * Every name pulled out of the hat belongs to a draw night on the calendar:
 * tonight's (Denver night, with the 4 AM rollover, so a name drawn at 1 AM is
 * still Wednesday's). If nobody put tonight on the calendar, the draw makes it
 * ("Night 3", say, after two earlier draw nights) so the season never depends
 * on someone remembering to. The night owns its voting window: the Friday at
 * noon after the night, for the season's hours (72 unless changed), set the
 * first time anyone is drawn on it. Everyone drawn that night gets that same
 * window, so a draw is never refused because a date somewhere else went stale.
 * The one refusal: tonight is already another kind of night on the calendar
 * (a judged round, the final), where nobody is drawn (drawRefusal).
 *
 * Pure: the draw (admin/signups/actions.ts) uses it and draw-night.test.ts
 * tests it.
 */

import { denverNightOf } from "./dates.ts";
import { denverLocalToMs } from "./denver-time.ts";

/** A night on the calendar, as much as the draw needs. */
export type CalendarNight = {
  id: string;
  label: string;
  kind: string;
  starts_at: string;
  status?: string | null;
  round_id?: string | null;
  vote_opens_at?: string | null;
  vote_closes_at?: string | null;
};

/** Doors and start for a draw night the draw has to make itself. */
export const DRAW_DOORS = "19:30";
export const DRAW_STARTS = "20:00";
/** Voting runs this long unless Admin → Content says otherwise (s2.vote_hours). */
export const DEFAULT_VOTE_HOURS = 72;

/**
 * A draw night: on a draw round, or a "Draw night" type night with no round.
 * Cancelled nights don't count.
 */
export function isDrawNight(e: CalendarNight, drawRoundIds: ReadonlySet<string>): boolean {
  if (e.status === "cancelled") return false;
  return e.round_id ? drawRoundIds.has(e.round_id) : e.kind === "lottery";
}

/** Tonight's draw night, if it's on the calendar. `night` is "YYYY-MM-DD" (denverNightOf). */
export function findDrawNight(
  nights: CalendarNight[],
  night: string,
  drawRoundIds: ReadonlySet<string>,
): CalendarNight | null {
  return (
    nights
      .filter((e) => isDrawNight(e, drawRoundIds) && denverNightOf(e.starts_at) === night)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null
  );
}

/**
 * Why there can't be a draw tonight, or null when there can.
 *
 * Draws only happen on draw nights (Open Decks nights). When tonight has no
 * draw night on the calendar but does have another of the season's nights (a
 * scored round, the final, a special night), that night is what tonight is:
 * the draw is refused, and no "Night N" is ever made on its date. With
 * nothing on the calendar tonight the draw goes ahead and makes its night.
 * `nights` are the season's nights; cancelled ones don't count.
 */
export function drawRefusal(
  nights: CalendarNight[],
  night: string,
  drawRoundIds: ReadonlySet<string>,
): string | null {
  if (findDrawNight(nights, night, drawRoundIds)) return null;
  const other = nights
    .filter((e) => e.status !== "cancelled" && !isDrawNight(e, drawRoundIds) && denverNightOf(e.starts_at) === night)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  if (!other) return null;
  return `Tonight is ${other.label.trim() || "another night"}, not a draw night. Draws only happen on Open Decks nights.`;
}

/** The name for a draw night the draw makes: "Night N", N = earlier draw nights + 1. */
export function drawNightLabel(nights: CalendarNight[], night: string, drawRoundIds: ReadonlySet<string>): string {
  const earlier = nights.filter((e) => isDrawNight(e, drawRoundIds) && denverNightOf(e.starts_at) < night).length;
  return `Night ${earlier + 1}`;
}

const addDays = (ymd: string, days: number) => {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const weekday = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** Doors and start on a Denver date, as ISO instants. */
export function drawNightTimes(night: string): { startsAt: string; doorsAt: string } {
  return {
    startsAt: new Date(denverLocalToMs(`${night}T${DRAW_STARTS}`)!).toISOString(),
    doorsAt: new Date(denverLocalToMs(`${night}T${DRAW_DOORS}`)!).toISOString(),
  };
}

/**
 * A draw night's voting window: opens the first Friday after the night at
 * 12:00 Denver, and runs `hours`. Whole days are counted on the wall clock,
 * so 72 hours is always Friday noon to Monday noon, whichever side of a clock
 * change; any odd hours on top are added as real time.
 */
export function drawNightWindow(night: string, hours: number = DEFAULT_VOTE_HOURS): { opensAt: string; closesAt: string } {
  const h = Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_VOTE_HOURS;
  let friday = addDays(night, 1);
  while (weekday(friday) !== 5) friday = addDays(friday, 1);
  const opens = denverLocalToMs(`${friday}T12:00`)!;
  const closes =
    denverLocalToMs(`${addDays(friday, Math.floor(h / 24))}T12:00`)! + Math.round((h % 24) * 3_600_000);
  return { opensAt: new Date(opens).toISOString(), closesAt: new Date(closes).toISOString() };
}

/**
 * Which night a check-in or draw today belongs to.
 *
 *   tonight  today is an Open Decks night on the calendar: that one.
 *   late     today isn't, but this week's Open Decks night was within the last
 *            `lateDays` days and its voting hasn't closed: a last-minute add to
 *            that night. Staff are asked to confirm it, and the draw goes on
 *            that night's board and voting window.
 *   new      neither: a draw makes a new night for today, as it always has
 *            (for a night nobody put on the calendar). Staff confirm that too.
 *
 * Without `late`, a draw the day after a night quietly made a second "Night N"
 * on today's date, with its own voting week, apart from the real night's board.
 */
export type DrawTarget =
  | { kind: "tonight"; night: CalendarNight; date: string }
  | { kind: "late"; night: CalendarNight; date: string }
  | { kind: "new"; date: string };

export function drawTarget(
  nights: CalendarNight[],
  tonight: string,
  drawRoundIds: ReadonlySet<string>,
  nowMs: number,
  lateDays = 6,
): DrawTarget {
  const today = findDrawNight(nights.filter((e) => e.status !== "cancelled"), tonight, drawRoundIds);
  if (today) return { kind: "tonight", night: today, date: tonight };
  const earliest = addDays(tonight, -lateDays);
  const recent = nights
    .filter((e) => e.status !== "cancelled" && isDrawNight(e, drawRoundIds))
    .map((e) => ({ e, date: denverNightOf(e.starts_at) }))
    .filter(({ e, date }) => date < tonight && date >= earliest && !(e.vote_closes_at && Date.parse(e.vote_closes_at) <= nowMs))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (recent) return { kind: "late", night: recent.e, date: recent.date };
  return { kind: "new", date: tonight };
}

/*
 * Moving a drawn DJ to another Open Decks night (see move-night.ts): which
 * nights can take them.
 */
/** A night a DJ can be moved to. */
export type MoveNight = { id: string; label: string; startsAt: string; opensAt: string | null; closesAt: string | null };

export type MovableEvent = {
  id: string;
  label: string;
  kind: string;
  starts_at: string;
  status: string | null;
  hidden?: boolean | null;
  vote_opens_at: string | null;
  vote_closes_at: string | null;
};

/** Open Decks nights a DJ could be moved to: not cancelled, voting not yet closed, soonest first. Pure. */
export function movableNights(events: MovableEvent[], nowMs: number, exceptId?: string | null): MoveNight[] {
  return events
    .filter((e) => e.kind === "lottery" && e.status !== "cancelled" && e.id !== exceptId)
    .filter((e) => (e.vote_closes_at ? Date.parse(e.vote_closes_at) > nowMs : Date.parse(e.starts_at) > nowMs - 6 * 3_600_000))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .map((e) => ({ id: e.id, label: e.label.trim() || "Open Decks night", startsAt: e.starts_at, opensAt: e.vote_opens_at, closesAt: e.vote_closes_at }));
}
