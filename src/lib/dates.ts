/**
 * Everything about competition time is Denver time. The vote day rolls over at
 * midnight America/Denver, which is not midnight UTC and is not the visitor's
 * midnight either. Doing this with Intl rather than a date library keeps the
 * DST transition (Nov 1, 2026) correct without a dependency.
 */

export const VENUE_TZ = "America/Denver";

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: VENUE_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Parse a datetime-local value ("2026-08-05T20:00") as Denver time and return
 * a UTC ISO-8601 string. Without this, `new Date()` treats the value as the
 * server's local time — UTC on Vercel — and every event entered by staff would
 * land 6 hours early.
 */
export function toDenverISO(datetimeLocal: string): string {
  const asUtc = new Date(datetimeLocal + "Z");
  const offset = venueOffsetMinutes(asUtc);
  return new Date(asUtc.getTime() - offset * 60_000).toISOString();
}

/** The current calendar day as YYYY-MM-DD in venue time. */
export function denverToday(now: Date = new Date()): string {
  return dayFormatter.format(now);
}

const hourFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: VENUE_TZ,
  hour: "2-digit",
  hourCycle: "h23",
});

/** Doors, and the hour a night stops counting — the show window. */
const DOORS_HOUR = 20;
const NIGHT_ENDS_HOUR = 4;
/** Competition nights are Wednesdays. 0 = Sunday. */
const SHOW_WEEKDAY = 3;

/** Shift a YYYY-MM-DD by whole days without touching timezones. */
function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Day of week for a YYYY-MM-DD, read as a plain date. 0 = Sunday. */
function weekdayOf(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

/**
 * The day a vote is charged to. **Not** the calendar day, and deliberately not
 * the same thing as `denverToday`.
 *
 * One vote per person per day, and the day is midnight to midnight — except
 * for votes cast at the show, which are charged to the following day.
 *
 * The reason is that a show night straddles midnight. Under a plain calendar
 * day, someone drawn at 9pm had a room that could vote during the set and
 * again ninety minutes later when the date flipped, while someone drawn at
 * 12:30am got one vote per person from that same room. Two votes versus one,
 * decided by nothing but the order names came out of the hat.
 *
 * Charging the whole show window forward means a vote at the show spends
 * tomorrow's vote: tap during Wednesday's set and the next vote is Friday at
 * midnight, whether the set was at 9pm or 1am.
 *
 * Kept separate from `denverToday` on purpose. Admin screens — the door list,
 * the night's counts — must keep saying the real date while the show is
 * running; only voting uses this.
 *
 * Must agree exactly with `public.denver_today()` in the database, which backs
 * the one-vote-per-person-per-day unique constraint.
 */
export function voteDay(now: Date = new Date()): string {
  const hour = Number(hourFormatter.format(now));
  const inShowWindow = hour >= DOORS_HOUR || hour < NIGHT_ENDS_HOUR;
  // Which night this instant belongs to — 1am Thursday is still Wednesday's.
  const night = denverNightOf(now);
  if (inShowWindow && weekdayOf(night) === SHOW_WEEKDAY) {
    return addDays(night, 1);
  }
  return dayFormatter.format(now);
}

/** Offset in minutes between UTC and venue time at a given instant. */
function venueOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: VENUE_TZ,
    timeZoneName: "longOffset",
  }).formatToParts(at);
  const raw = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+00:00";
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(raw);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
}

/**
 * The instant the next vote unlocks — the moment `voteDay` starts returning
 * something new.
 *
 * Found by walking forward rather than by arithmetic on a fixed hour. The vote
 * day is piecewise: normally midnight to midnight, but the show window is
 * charged to the following day, so the gap after a Wednesday set runs until
 * Friday morning while an ordinary Sunday rolls at midnight. Searching for the
 * change means one definition of the rule instead of two that can disagree,
 * and it stays correct across DST for free.
 *
 * Coarse half-hour sweep to bracket the change, then a minute-by-minute walk
 * back over that bracket to land on it exactly.
 */
export function nextVoteUnlock(now: Date = new Date()): Date {
  const current = voteDay(now);
  const HALF_HOUR = 30 * 60_000;
  const limit = now.getTime() + 4 * 24 * 3_600_000;

  let coarse = now.getTime();
  while (coarse < limit && voteDay(new Date(coarse)) === current) {
    coarse += HALF_HOUR;
  }

  let fine = coarse - HALF_HOUR;
  while (fine < coarse && voteDay(new Date(fine)) === current) {
    fine += 60_000;
  }
  return new Date(fine);
}

/** "4h 12m" — how long until the next vote, for the already-voted state. */
export function timeUntilUnlock(now: Date = new Date()): string {
  const ms = nextVoteUnlock(now).getTime() - now.getTime();
  if (ms <= 0) return "any moment";
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

const nightFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: VENUE_TZ,
  weekday: "short",
  month: "short",
  day: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: VENUE_TZ,
  hour: "numeric",
  minute: "2-digit",
});

/** "Wed Aug 5" */
export function formatNight(when: string | Date): string {
  return nightFormatter.format(new Date(when));
}

/** "9:00 PM" */
export function formatSetTime(when: string | Date): string {
  return timeFormatter.format(new Date(when));
}

/** "Wed Aug 5 · 9:00 PM MT" */
export function formatNightLong(when: string | Date): string {
  return `${formatNight(when)} · ${formatSetTime(when)} MT`;
}

/**
 * When a night is actually over.
 *
 * A Wednesday show does not stop being "tonight" at 9pm when it starts, or at
 * midnight when the date flips — it ends when the room empties. So a night
 * stays current until 2am the following morning, venue time, and only then
 * moves to the past. That is also the hour the site should start showing
 * people the next Wednesday instead of the one they just came home from.
 */
export const CLOSING_HOUR = 2;

export function nightClosesAt(startsAt: string | Date): Date {
  const day = dayFormatter.format(new Date(startsAt)); // YYYY-MM-DD, venue time
  const [y, m, d] = day.split("-").map(Number);

  // 2am the next calendar day, venue local, resolved to a UTC instant. The
  // offset is sampled at that moment so the DST changeover stays correct.
  const guessUtc = Date.UTC(y, m - 1, d + 1, CLOSING_HOUR, 0, 0);
  const offset = venueOffsetMinutes(new Date(guessUtc));
  return new Date(guessUtc - offset * 60_000);
}

/** Has this night finished? False right up until 2am the morning after. */
export function nightHasPassed(
  startsAt: string | Date,
  now: Date = new Date(),
): boolean {
  return now.getTime() >= nightClosesAt(startsAt).getTime();
}

/**
 * How far the season has run, 0..1. Before opening night it sits at zero;
 * after the finale it rests at one.
 */
export function seasonProgress(
  start: string,
  end: string,
  now: Date = new Date(),
): number {
  const a = new Date(`${start}T00:00:00-06:00`).getTime();
  const b = new Date(`${end}T23:59:59-06:00`).getTime();
  if (now.getTime() <= a) return 0;
  if (now.getTime() >= b) return 1;
  return (now.getTime() - a) / (b - a);
}

/**
 * Which *night* a moment belongs to, for door check-ins.
 *
 * The show runs 8 PM to 2 AM, so midnight is the middle of the night, not the
 * end of it — someone checked in at 1:30 AM is still "here tonight". The day
 * flips at 4 AM Denver instead: everything before 4 AM counts as the previous
 * calendar day's night.
 */
export function denverNightOf(when: string | Date): string {
  const t = new Date(when).getTime() - 4 * 3600_000;
  return new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}
