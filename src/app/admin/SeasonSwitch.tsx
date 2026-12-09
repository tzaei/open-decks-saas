import Link from "next/link";

import { CURRENT_SEASON } from "@/lib/signup-terms";
import { seasonFromParam, seasonLink } from "@/lib/seasons";

/**
 * Which season an admin page is showing, and the one way to change it.
 *
 * Every page that lists season data opens on the season being run and shows
 * this switch under its title: "Season 2 | Season 1" and the count for the
 * season shown. Same words, same place, on every page. One row (48px), so
 * it never pushes a page's own list below the fold on a phone.
 *
 * The choice lives in the URL (`?season=1`), so a view can be bookmarked or
 * sent to another admin. The current season is the bare path, so any link
 * that doesn't say otherwise opens on the season being run.
 */

/** Seasons, newest first: [2, 1]. */
export const SEASONS: number[] = Array.from({ length: CURRENT_SEASON }, (_, i) => CURRENT_SEASON - i);

type Params = { [key: string]: string | string[] | undefined };

/** The season a page is showing, from its search params. */
export function pickSeason(params: Params): number {
  return seasonFromParam(params.season, CURRENT_SEASON);
}

/**
 * A link to `path` showing `season`, keeping any other params given. The
 * current season is the bare path.
 */
export function seasonHref(
  path: string,
  season: number,
  keep: Record<string, string | null | undefined> = {},
): string {
  return seasonLink(path, season, CURRENT_SEASON, keep);
}

export function SeasonSwitch({
  path,
  season,
  counts,
  noun,
  note,
  keep,
}: {
  /** The page's own path, e.g. "/admin/photos". */
  path: string;
  /** The season being shown. */
  season: number;
  /** Optional: how many things each season has, shown on its button. */
  counts?: Partial<Record<number, number>>;
  /** What the counts are counting, e.g. "photos". Read out with the count. */
  noun?: string;
  /** A little more about the season shown, after its count (e.g. "8 live"). */
  note?: string;
  /** Other params the page wants kept when switching (a range, a filter). */
  keep?: Record<string, string | null | undefined>;
}) {
  const current = season === CURRENT_SEASON;
  const shownCount = counts?.[season];
  return (
    <section aria-label="Which season" className="flex flex-col gap-2">
      {/* One short row: the two seasons as a switch, then this season's count. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <nav aria-label="Switch season" className="inline-flex shrink-0 rounded-full border border-bone/15 bg-panel p-0.5">
          {SEASONS.map((s) => {
            const on = s === season;
            const count = counts?.[s];
            return (
              <Link
                key={s}
                href={seasonHref(path, s, keep)}
                aria-current={on ? "page" : undefined}
                aria-label={typeof count === "number" ? `Season ${s}, ${count.toLocaleString()} ${noun ?? ""}`.trimEnd() : undefined}
                className={`inline-flex h-11 items-center whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold transition-colors ${
                  on ? "bg-haze/[0.16] text-haze" : "text-bone-dim hover:text-bone"
                }`}
              >
                Season {s}
              </Link>
            );
          })}
        </nav>
        {typeof shownCount === "number" && (
          <p className="text-[0.9375rem] text-bone-dim">
            {`${shownCount.toLocaleString()} ${(shownCount === 1 ? noun?.replace(/s$/, "") : noun) ?? ""}`.trimEnd()}
            {note ? ` · ${note}` : ""}
            {current ? "" : " · finished"}
          </p>
        )}
      </div>

      {!current && (
        // The sentence and the way back on their own lines: a 44px link inside
        // the sentence pushed the text apart and broke it mid-thought.
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-gold/50 bg-gold/[0.08] px-4 py-2">
          <p className="min-w-0 flex-1 basis-56 text-[0.9375rem] leading-snug text-bone">
            Season {season} is over. This is its record, and nothing here affects Season {CURRENT_SEASON}.
          </p>
          <Link
            href={seasonHref(path, CURRENT_SEASON, keep)}
            className="inline-flex min-h-11 shrink-0 items-center font-semibold text-gold underline underline-offset-4"
          >
            ← Back to Season {CURRENT_SEASON}
          </Link>
        </div>
      )}
    </section>
  );
}
