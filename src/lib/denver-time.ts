/**
 * Denver wall clock <-> instants, for `datetime-local` inputs.
 *
 * A datetime-local value carries no timezone, so staff type Denver wall-clock
 * time and the server has to decide which offset that meant. Denver is UTC-7
 * (MST) from early November to early March and UTC-6 (MDT) the rest of the
 * year, so the offset is worked out per date through Intl rather than
 * hard-coded. Pure and dependency-free so it runs under `node --test`.
 *
 * DST edge cases, decided once here:
 * - A wall time that happens twice (the fall-back hour, 1:00–1:59 AM on the
 *   first Sunday of November) resolves to the first one, in MDT.
 * - A wall time that never happens (the spring-forward hour, 2:00–2:59 AM on
 *   the second Sunday of March) is moved forward an hour, into MDT.
 */

const TZ = "America/Denver";

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

const offsetFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  timeZoneName: "longOffset",
});

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Denver's offset from UTC at an instant, in minutes (-420 or -360). */
export function denverOffsetMinutes(at: Date | number): number {
  const raw =
    offsetFormatter
      .formatToParts(typeof at === "number" ? new Date(at) : at)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT-07:00";
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(raw);
  if (!match) return -420;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
}

function wallClock(ms: number) {
  const parts = partsFormatter.formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    seconds: get("second"),
  };
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** An instant as Denver ISO with its real offset: "2026-11-07T12:00:00-07:00". */
export function toDenverOffsetISO(at: Date | number): string {
  const ms = typeof at === "number" ? at : at.getTime();
  const { date, time, seconds } = wallClock(ms);
  return `${date}T${time}:${seconds}${formatOffset(denverOffsetMinutes(ms))}`;
}

/**
 * A Denver wall-clock time ("2026-11-07T12:00") to the instant it names, in ms.
 * Null when the string is not a datetime-local value or not a real date.
 */
export function denverLocalToMs(local: string): number | null {
  const m = LOCAL_RE.exec(local.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const asUtc = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, s ? +s : 0);
  // Reject rollovers like Feb 30 or 25:00.
  const check = new Date(asUtc);
  if (
    check.getUTCFullYear() !== +y! ||
    check.getUTCMonth() !== +mo! - 1 ||
    check.getUTCDate() !== +d! ||
    check.getUTCHours() !== +h! ||
    check.getUTCMinutes() !== +mi!
  ) {
    return null;
  }

  const DAY = 86_400_000;
  // The offsets in play either side of this date: equal except near a change.
  const before = denverOffsetMinutes(asUtc - DAY);
  const after = denverOffsetMinutes(asUtc + DAY);
  const valid = [...new Set([before, after])]
    .map((off) => asUtc - off * 60_000)
    .filter((ms) => denverOffsetMinutes(ms) * 60_000 === asUtc - ms);
  if (valid.length) return Math.min(...valid);
  // The spring-forward gap: read it with the offset in force before the jump,
  // which lands one hour later on the new clock.
  return asUtc - before * 60_000;
}

/** A datetime-local value to Denver ISO with the right offset, or null. */
export function denverLocalToISO(local: string): string | null {
  const ms = denverLocalToMs(local);
  return ms === null ? null : toDenverOffsetISO(ms);
}

/** Any parseable instant to a datetime-local value in Denver ("2026-11-07T12:00"). */
export function isoToDenverLocal(iso: string | Date | number): string | null {
  const ms =
    typeof iso === "number" ? iso : iso instanceof Date ? iso.getTime() : Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const { date, time } = wallClock(ms);
  return `${date}T${time}`;
}

/** "Fri Nov 7, 12:00 PM", in Denver. */
export function formatDenver(at: string | Date | number): string {
  return new Date(at).toLocaleString("en-US", {
    timeZone: TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Whole or fractional hours between two instants, rounded to a quarter hour. */
export function hoursBetween(opens: string | number, closes: string | number): number {
  const a = typeof opens === "number" ? opens : Date.parse(opens);
  const b = typeof closes === "number" ? closes : Date.parse(closes);
  return Math.round(((b - a) / 3_600_000) * 4) / 4;
}
