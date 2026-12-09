/**
 * Which competition week a thing happened in.
 *
 * Staff think in weeks — "what did we send before night two?" — but the mail
 * log only knows timestamps. A week runs from one lottery night to the next,
 * so the boundaries come from the events calendar rather than from a stored
 * column that would have to be kept in sync by hand.
 *
 * Anything before the first night is its own bucket: the pre-season sends
 * (the announcement, the first turn-up email) are real and belong somewhere,
 * and filing them under "Week 1" would claim they happened after a night that
 * had not run yet.
 */

export type WeekBucket = {
  /** `pre`, or `w1`, `w2`… — stable enough to sit in a URL. */
  key: string;
  label: string;
  /** Inclusive. */
  start: string | null;
  /** Exclusive. Null on the newest week, which is still running. */
  end: string | null;
};

/**
 * Builds the buckets from lottery-night start times, newest first.
 *
 * Newest first because the answer to "what went out lately" is the common
 * question, and a filter list that grows downward keeps the useful end still.
 */
export function weekBuckets(lotteryStarts: string[]): WeekBucket[] {
  const nights = [...lotteryStarts].sort();
  if (nights.length === 0) return [];

  const weeks: WeekBucket[] = nights.map((start, i) => ({
    key: `w${i + 1}`,
    label: `Week ${i + 1}`,
    start,
    end: nights[i + 1] ?? null,
  }));

  return [
    ...weeks.reverse(),
    { key: "pre", label: "Before night one", start: null, end: nights[0]! },
  ];
}

/** The bucket an instant belongs to, or null when the list is empty. */
export function bucketFor(iso: string | null, buckets: WeekBucket[]): WeekBucket | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return (
    buckets.find((b) => {
      const afterStart = b.start === null || t >= new Date(b.start).getTime();
      const beforeEnd = b.end === null || t < new Date(b.end).getTime();
      return afterStart && beforeEnd;
    }) ?? null
  );
}

/** Keeps only the rows inside a bucket. `all` passes everything through. */
export function filterToWeek<T>(
  rows: T[],
  weekKey: string,
  buckets: WeekBucket[],
  timeOf: (row: T) => string | null,
): T[] {
  if (weekKey === "all") return rows;
  const bucket = buckets.find((b) => b.key === weekKey);
  if (!bucket) return rows;
  return rows.filter((row) => bucketFor(timeOf(row), buckets)?.key === bucket.key);
}
