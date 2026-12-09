/**
 * Which season an entry belongs to, from the agreement it signed.
 *
 * Season 1 entries signed versions up to 1.3; Season 2's agreement is 1.4. The
 * version is stored with every signature and never rewritten, so it is a
 * record of which season somebody entered that no admin edit can blur.
 */
export function seasonOfTerms(version: string | null | undefined): number {
  const [major, minor] = String(version ?? "0").split(".").map((n) => Number(n) || 0);
  return major! > 1 || (major === 1 && minor! >= 4) ? 2 : 1;
}

/**
 * The season an admin page is showing, from its `?season=` search param.
 *
 * Anything missing or not a real season (0, 7, "abc", a repeated param) is the
 * current one, so a bare link always opens on the season being run.
 */
export function seasonFromParam(
  raw: string | string[] | undefined,
  current: number,
): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) return current;
  const n = Number(value);
  return n >= 1 && n <= current ? n : current;
}

/**
 * The season of a row that records no season and links to nothing that does
 * (an audit entry, an unassigned photograph, a voter with no votes), from its
 * date.
 *
 * `since` is when the current season began (its first entry; see
 * `seasonStart()` in audiences.ts). On or after it is the current season,
 * before it the one before. Only the current season's start is known, so
 * everything earlier is counted as the previous season; with two seasons that
 * is exact. With no start yet (nobody has entered) everything is the current
 * season, which is how the sent-email list has always read it.
 */
export function seasonOfDate(
  iso: string | null | undefined,
  since: string | null | undefined,
  current: number,
): number {
  const start = since ? Date.parse(since) : Number.NaN;
  if (!Number.isFinite(start)) return current;
  const at = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(at)) return current;
  return at >= start ? current : Math.max(1, current - 1);
}

/**
 * The same cut as `seasonOfDate`, as bounds for a query on a timestamp
 * column: `from` is inclusive (gte), `before` exclusive (lt). `empty` means no
 * row can be in that season, so the query can be skipped.
 */
export function seasonDateBounds(
  season: number,
  since: string | null | undefined,
  current: number,
): { from?: string; before?: string; empty?: boolean } {
  const start = since && Number.isFinite(Date.parse(since)) ? since : null;
  if (season === current) return start ? { from: start } : {};
  if (season === current - 1) return start ? { before: start } : { empty: true };
  // Older seasons have no recorded start of their own.
  return { empty: true };
}

/**
 * A pool photograph's season. Assigned: the season of the DJ it is assigned
 * to (djs.season). Unassigned: the pool has no season column and no link yet,
 * so it is the season it was uploaded in, by date (`seasonOfDate`).
 */
export function photoSeason(
  photo: { assignedDjSeason: number | null | undefined; uploadedAt: string | null | undefined },
  since: string | null | undefined,
  current: number,
): number {
  return photo.assignedDjSeason ?? seasonOfDate(photo.uploadedAt, since, current);
}

/**
 * A night's season: the one recorded on it, else by date. Nights only carry a
 * season since the rounds migration (0037), so older ones fall back to the
 * date cut.
 */
export function nightSeason(
  night: { season?: number | null; starts_at: string },
  since: string | null | undefined,
  current: number,
): number {
  return night.season ?? seasonOfDate(night.starts_at, since, current);
}

export type SeasonActivity = { votes: number; last: string | null };

/**
 * What each voter did in each season.
 *
 * A vote belongs to the season of the DJ it was cast for (djs.season). A vote
 * whose DJ is unknown (deleted since) is left out rather than guessed.
 */
export function voterActivity(
  votes: { voter_id: string; dj_id: string; created_at: string }[],
  djSeason: Map<string, number>,
): Map<string, Map<number, SeasonActivity>> {
  const out = new Map<string, Map<number, SeasonActivity>>();
  for (const v of votes) {
    const season = djSeason.get(v.dj_id);
    if (season === undefined) continue;
    const bySeason = out.get(v.voter_id) ?? new Map<number, SeasonActivity>();
    const row = bySeason.get(season) ?? { votes: 0, last: null };
    row.votes += 1;
    if (!row.last || v.created_at > row.last) row.last = v.created_at;
    bySeason.set(season, row);
    out.set(v.voter_id, bySeason);
  }
  return out;
}

/**
 * Whether a voter belongs on a season's list: they voted in it, or they never
 * voted at all and made their account during it (by date, since an account
 * with no votes links to no DJ). Someone who voted in both seasons is on both
 * lists, with each season's own count.
 */
export function voterInSeason(
  voter: { id: string; created_at: string },
  activity: Map<string, Map<number, SeasonActivity>>,
  season: number,
  since: string | null | undefined,
  current: number,
): boolean {
  const mine = activity.get(voter.id);
  if (mine && mine.size > 0) return mine.has(season);
  return seasonOfDate(voter.created_at, since, current) === season;
}

/**
 * A link to an admin page showing `season`, keeping any other params given
 * (empty ones dropped). The current season is the bare path, so a link that
 * doesn't name a season always opens on the season being run.
 */
export function seasonLink(
  path: string,
  season: number,
  current: number,
  keep: Record<string, string | null | undefined> = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(keep)) {
    if (value) query.set(key, value);
  }
  if (season !== current) query.set("season", String(season));
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}
