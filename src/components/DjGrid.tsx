import { DjCard } from "./DjCard";
import { NO_BONUS, type BonusState } from "@/lib/week-bonus";
import { cohortPlaces } from "@/lib/cohort-rank";
import type { PublicDj, Settings, Standing } from "@/lib/types";

/**
 * The field. Ordered by standing when standings are on, otherwise by the
 * display order the admin sets — during the first weeks that ordering is the
 * entry order, since nobody has a meaningful rank yet.
 */
/**
 * A competitor's own window start, only while it is still ahead.
 *
 * Null once their week has closed, so a finished DJ shows "Voting closed"
 * rather than the next week's opening time.
 */
function windowClosed(
  s: { voting_closes_at?: string | null } | undefined,
  now: number,
): boolean {
  return Boolean(s?.voting_closes_at && new Date(s.voting_closes_at).getTime() <= now);
}

function pendingOpen(
  s: { voting_opens_at?: string | null; voting_closes_at?: string | null } | undefined,
  now: number,
): string | null {
  if (!s?.voting_opens_at || !s.voting_closes_at) return null;
  if (new Date(s.voting_closes_at).getTime() <= now) return null;
  return new Date(s.voting_opens_at).getTime() > now ? s.voting_opens_at : null;
}

export function DjGrid({
  djs,
  standings,
  settings,
  /**
   * A plain roster: no rank badge, no ordering by position, names A–Z.
   *
   * The competition views answer "who is winning"; this answers "who has
   * played". Ranking across weeks would be meaningless anyway — competitors
   * from different nights never shared a clock or a voting window, so a
   * combined position is a number with nothing behind it.
   */
  directory = false,
  bonus: bonusProp,
  now,
}: {
  djs: PublicDj[];
  standings: Standing[];
  settings: Settings;
  directory?: boolean;
  /* Which week carries a bonus, and who holds it, is a row in the database
     rather than a constant. Absent means no week has one switched on, which is
     the season's default. See `activeBonus`. */
  bonus?: BonusState;
  /** Request time, from the page. */
  now: number;
}) {
  // Who holds the week's bonus, if a week has one at all. Passed in from the
  // page so the board, the grid and the profile can never disagree about who
  // holds it or whether it is decided.
  const bonus = bonusProp ?? NO_BONUS;

  // Rank within their own night, never across nights. See `cohortPlaces`.
  const places = cohortPlaces(standings);
  const showRank = !directory && settings.tally_visibility !== "hidden";

  const ordered = directory
    ? [...djs].sort((a, b) =>
        a.stage_name.localeCompare(b.stage_name, "en", { sensitivity: "base" }),
      )
    : showRank
      ? [...djs].sort((a, b) => {
          const pa = places.get(a.id);
          const pb = places.get(b.id);
          // Newest night first, then position within it. Ordering by the
          // view's global rank interleaved competitors from different weeks.
          return (
            (pb?.week ?? 0) - (pa?.week ?? 0) ||
            (pa?.rank ?? 999) - (pb?.rank ?? 999)
          );
        })
      : djs;

  // Before the first night there is no field yet, and an empty grid reads as a
  // broken page rather than as a competition that hasn't started. This is the
  // one state the site will be in when most people first see it, so it is built
  // like a piece of the design rather than left as a gray apology.
  if (ordered.length === 0) {
    return (
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-smoke-2 bg-smoke px-6 py-16 text-center sm:py-20">
        <p className="label-mono text-acid">Wednesdays from Aug 5</p>
        <p className="max-w-[14ch] text-[length:var(--text-display)] leading-[0.88] text-bone sm:max-w-none">
          Line-up launching soon
        </p>
        <p className="max-w-prose leading-relaxed text-bone-dim">
          The field opens on the first night. Come to The Warehouse, put your
          name on a ball, and you&apos;ll be on this page by morning.
        </p>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
      {ordered.map((dj) => (
        <li key={dj.id} className="contents">
          <DjCard
            dj={dj}
            place={directory ? undefined : places.get(dj.id)}
            opensAt={pendingOpen(standings.find((s) => s.id === dj.id), now)}
            closed={windowClosed(standings.find((s) => s.id === dj.id), now)}
            showRank={showRank}
            bonus={bonus.active && bonus.holderId === dj.id ? bonus.settled : null}
          />
        </li>
      ))}
    </ul>
  );
}
