"use client";

import Link from "next/link";

import { useProfile } from "./DjProfileModal";
import { VoteButton } from "./VoteButton";
import { VotingCountdown } from "./VotingCountdown";
import { djPhoto } from "@/lib/dj-photo";
import { thumbUrl } from "@/lib/thumb";
import { BonusBadge } from "./BonusBadge";
import { NO_BONUS, type BonusState } from "@/lib/week-bonus";
import { cohortPlaces } from "@/lib/cohort-rank";
import type { PublicDj, Settings, Standing } from "@/lib/types";

/**
 * The order, as a scannable list.
 *
 * The card grid is good for browsing faces; this is for the other question —
 * "who's winning, and how do I do something about it?" One row per DJ, rank on
 * the left, and the two actions people actually want as pills on the right.
 */
/**
 * A trophy for the leader, a medal for the two chasing.
 *
 * Drawn rather than an emoji so it takes the brand's colors and glow, and so
 * it renders the same on every phone in the room.
 */
function Placing({ rank, className = "h-3.5 w-3.5" }: { rank: number; className?: string }) {
  const gold = rank === 1;
  const tone = gold ? "#e7b857" : "#b8f135";
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`${className} shrink-0`}
      style={{ filter: `drop-shadow(0 0 5px ${tone}66)` }}
    >
      {gold ? (
        <g fill="none" stroke={tone} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
          <path d="M7 5.5H4.5A2.5 2.5 0 0 0 7 9M17 5.5h2.5A2.5 2.5 0 0 1 17 9" />
          <path d="M12 14v3M9 20h6M10 17h4" />
        </g>
      ) : (
        <g fill="none" stroke={tone} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 3l2.5 6M16 3l-2.5 6" />
          <circle cx="12" cy="15" r="6" />
          <path d="M12 12.5v5" />
        </g>
      )}
    </svg>
  );
}

/**
 * A competitor's own window start, only while it is still ahead.
 *
 * Null once their week has closed, which is what keeps a finished competitor
 * showing "Voting closed" rather than borrowing the next week's opening time.
 * Week one's DJs were being told voting opened Friday because the button read
 * a single site-wide value instead of their own row.
 */
function windowClosed(
  s: { voting_closes_at?: string | null } | undefined,
  now: number,
): boolean {
  return Boolean(s?.voting_closes_at && new Date(s.voting_closes_at).getTime() <= now);
}

function pendingOpen(
  s: { voting_opens_at?: string | null; voting_closes_at?: string | null },
  now: number,
): string | null {
  if (!s.voting_opens_at || !s.voting_closes_at) return null;
  if (new Date(s.voting_closes_at).getTime() <= now) return null;
  return new Date(s.voting_opens_at).getTime() > now ? s.voting_opens_at : null;
}

export function StandingsChart({
  djs,
  standings,
  settings,
  nights = {},
  votingOpensAt = null,
  now,
  bonus: bonusProp,
}: {
  djs: PublicDj[];
  standings: Standing[];
  settings: Settings;
  /** DJ id → the night they played, e.g. "Night One · August 5". */
  nights?: Record<string, string>;
  /** ISO start of the week's window, while it is still ahead. */
  votingOpensAt?: string | null;
  /** Request time, from the page. Never read from a clock in here. */
  now: number;
  /* Passed in rather than computed here: which week carries a bonus, and how
     much, is a row in the database now. See `activeBonus`. */
  bonus?: BonusState;
}) {
  const { openProfile } = useProfile();
  const byId = new Map(djs.map((dj) => [dj.id, dj]));
  const bonus = bonusProp ?? NO_BONUS;


  // Hidden is a decision; empty is a stage of the competition. Returning null
  // for both left the front page with a heading and a hole under it on the one
  // day the site matters most — the day before the first night.
  if (settings.tally_visibility === "hidden") return null;

  if (standings.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-smoke-2 bg-smoke px-6 py-14 text-center">
        <p className="label-mono text-acid">OPEN DECKS · The Warehouse, Denver</p>
        <p className="text-[length:var(--text-title)] leading-[0.9] text-bone">
          Line-up launching soon
        </p>
        <p className="max-w-prose text-sm leading-relaxed text-bone-dim">
          Names are drawn in the room on the night. Whoever plays goes up here
          the same evening, and voting on their set opens immediately and runs
          for <span className="text-bone">one weekend</span>, every competitor
          gets the same window, whichever night they were drawn.
        </p>
      </div>
    );
  }

  // The result, rather than a scoreboard that is still moving. Same numbers as
  // `public`, said differently: the winner is named, the next two are placed,
  // and every count is on the record.
  // Whether the week's window is still ahead. Non-null only in that state,
  // decided by the page from request time.
  const opensSoon = votingOpensAt ? new Date(votingOpensAt) : null;

  /* The week the live board belongs to, taken from the competitors on it
     rather than from the calendar: once both of this week's nights have
     played, the next event on the calendar is next week's, and heading this
     list with that number would be wrong for the three days that matter. */
  const liveWeekPlaces = cohortPlaces(standings);

  const isFinal = settings.tally_visibility === "final";
  const showCounts = isFinal || settings.tally_visibility === "public";

  // The list is sorted by votes, but a column of numbers doesn't say so — the
  // top three are named out loud instead. "Currently" is doing real work here:
  // it is a position on a night that is still moving, not a result.
  const placing = (
    rank: number,
    pool: "live" | "board" = "board",
    tied = false,
  ) => {
    if (rank > 3) return null;
    // No positions before there are votes. Everyone sits on zero between the
    // draw and the Friday, so every competitor comes back rank 1 and the board
    // told three different people they were tied for the lead in a week where
    // nobody had been voted for yet.
    if (opensSoon) return null;
    // Level pegging is its own fact, and a more interesting one than the
    // position. Two names on the same number shown as "1st" and "2nd" reads as
    // someone being ahead, which is exactly what hasn't happened yet.
    if (tied) {
      return ["Tied for the lead", "Tied for 2nd", "Tied for 3rd"][rank - 1]!;
    }
    if (isFinal) return ["Winner", "Runner-up", "Third"][rank - 1]!;
    if (pool === "live") {
      return ["Leading this week", "2nd this week", "3rd this week"][rank - 1]!;
    }
    return ["Currently in first", "Currently second", "Currently third"][rank - 1]!;
  };

  /**
   * What a row is ranked on.
   *
   * A closed window is judged on the number it finished with; anything still
   * running is judged on `score`, which is votes plus door points and stays
   * readable under `rank_only`, unlike `total_votes`.
   */
  const valueOf = (s: Standing, done: boolean) =>
    done ? (s.final_votes ?? 0) : (s.score ?? s.total_votes ?? 0);

  /**
   * Competition ranking, so tied names share a position.
   *
   * The database ranks with `stage_name` as a tiebreaker, which means two
   * competitors on identical numbers still come back as 1 and 2 — alphabetical
   * order dressed up as a result. Counting only those strictly ahead gives
   * 1, 1, 3 instead, and tells us whether to say so.
   */
  const standingAt = (poolRows: Standing[], row: Standing, done: boolean) => {
    const mine = valueOf(row, done);
    const ahead = poolRows.filter((o) => valueOf(o, done) > mine).length;
    const level = poolRows.filter((o) => valueOf(o, done) === mine).length;
    return { rank: ahead + 1, tied: level > 1 };
  };

  // During the OPEN DECKS rounds the board splits: competitors whose own 72
  // hours have run are finished, and their number is a result the public can
  // see, while anyone mid-window stays a live scoreboard and keeps its rules.
  // `final_votes` comes from the standings view and is only ever non-null in
  // rounds 1–4 — the moment staff advance the round, the sections collapse
  // back into one ranked list with the counts hidden, with nothing to flip.
  // Two pools, and each is ranked among itself. The view's `vote_rank` is
  // global across everyone active, which ranks a competitor three hours into
  // their window against one who has had the full 72 — the number would say
  // "you're 8th" to someone whose voting had barely started. Nobody is ever
  // compared to someone on a different clock.
  const closed = isFinal
    ? []
    : standings
        .filter((s) => s.final_votes != null)
        // The combined leaderboard: everyone whose window has run, from every
        // night so far, ordered by the votes they finished with.
        .slice()
        .sort((a, b) => (b.final_votes ?? 0) - (a.final_votes ?? 0));

  // Still collecting. Left in the view's order (current votes) so position is
  // shown without counts, exactly as the rank-only promise says.
  const live = isFinal ? standings : standings.filter((s) => s.final_votes == null);

  // Every competitor on the live board shares a week, so the first one names
  // it. Null when there is nobody on it, or at the end of the season when the
  // board is the whole field rather than one week.
  const liveWeek =
    !isFinal && live.length > 0
      ? (liveWeekPlaces.get(live[0]!.id)?.week ?? null)
      : null;
  const split = closed.length > 0;

  const renderRow = (
    standing: Standing,
    done: boolean,
    poolRows: Standing[],
  ) => {
        const pool = done ? "board" : "live";
        const poolSize = poolRows.length;
        const dj = byId.get(standing.id);
        if (!dj) return null;

        const { rank, tied } = standingAt(poolRows, standing, done);

        // Nobody leads a field of one. On the first night there is a single
        // name on the board, and "Leading this week" next to it is both noise
        // and a slightly absurd claim — it needs someone to be ahead OF. The
        // rosette hangs off the same condition, so the row loses two competing
        // ornaments at once and the countdown becomes the thing you look at.
        const place = poolSize >= 2 ? placing(rank, pool, tied) : null;

        return (
          <li
            key={standing.id}
            className={`relative flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border p-3 transition-colors sm:flex-nowrap sm:p-4 ${
              rank === 1 && !tied
                ? "border-gold/50 bg-gold/[0.06]"
                : "border-smoke-2 bg-smoke hover:border-haze/30"
            }`}
          >
            {/* On a wide screen the mark hangs off the edge of the card, where
                there is margin to spare and it reads as a rosette pinned to the
                row. A phone has no such margin — it would sit under the thumb
                or off the screen — so there it stays inline in the pill. */}
            {place && (
              <span
                aria-hidden="true"
                className={`absolute -left-4 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border bg-basement sm:flex ${
                  rank === 1 ? "border-gold/55" : "border-acid/45"
                }`}
              >
                <Placing rank={rank} className="h-4 w-4" />
              </span>
            )}

            {/* No number before there are votes.
                Everyone is on zero until the Friday, so the ranking is
                alphabetical and printing "1" beside the first three names
                claims an order that does not exist yet. A dash holds the
                column so the rows stay aligned. */}
            <span
              className={`w-8 shrink-0 text-center font-display text-2xl font-extrabold leading-none ${
                opensSoon
                  ? "text-bone-dim/40"
                  : rank === 1
                    ? "text-gold"
                    : rank <= 3
                      ? "text-acid"
                      : "text-bone-dim"
              }`}
            >
              {opensSoon ? "·" : rank}
            </span>

            <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-basement">
              {/*
                See `thumb`: our own renderer sizes it, so the optimizer is a
                second resizer that can fail and does. A plain img rather than
                `Image`, because that appends a `?dpl=` deploy stamp which
                changes every deploy and re-downloads every face with it.

                Biased up rather than centered: a 48px disc cut from a tall
                booth photo takes a circle through somebody's chest, and the
                face is in the upper third of nearly all of them.
              */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl(djPhoto(dj))!}
                alt=""
                width={48}
                height={48}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover object-[50%_28%]"
              />
            </span>

            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="truncate font-display text-[1.15rem] font-bold uppercase tracking-[0.02em] text-bone">
                  {dj.stage_name}
                </span>
                {place && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[0.54rem] uppercase tracking-[0.16em] ${
                      rank === 1
                        ? "border-gold/45 bg-gold/[0.08] text-gold"
                        : "border-acid/35 bg-acid/[0.06] text-acid"
                    }`}
                  >
                    <Placing rank={rank} className="h-3.5 w-3.5 sm:hidden" />
                    {place}
                  </span>
                )}
                {bonus.active && bonus.holderId === standing.id && (
                  <BonusBadge
                    amount={bonus.amount}
                    label={bonus.label}
                    settled={bonus.settled}
                    size="sm"
                  />
                )}
                {/* Their week's deadline, not the competition's. Every name
                    on this list belongs to one OPEN DECKS week, and different
                    weeks close at different times — which one you are looking
                    at changes whether voting later is still an option. */}
                {!isFinal && !done && (
                  <VotingCountdown
                    closesAt={standing.voting_closes_at ?? null}
                    pending={Boolean(opensSoon)}
                  />
                )}
              </span>
              {/* The night, the city and the genres are all the same kind of
                  fact — quiet context you read after the name. The night used
                  to be a bordered pill on its own row, which gave a detail
                  nobody is deciding anything on the same weight as the vote
                  clock. It keeps its gold, and gives up the border and the
                  extra line. */}
              <span className="mt-1 block truncate font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
                {nights[standing.id] && (
                  <>
                    <span className="text-gold">{nights[standing.id]}</span>
                    {" · "}
                  </>
                )}
                {dj.city}
                {dj.genres.length > 0 && ` · ${dj.genres.slice(0, 2).join(" / ")}`}
                {showCounts &&
                  !done &&
                  standing.total_votes !== null &&
                  ` · ${standing.total_votes.toLocaleString()} votes`}
              </span>
            </span>

            <span className="flex w-full shrink-0 gap-2 sm:w-auto">
              <button
                type="button"
                onClick={() => openProfile(dj.slug)}
                className="flex-1 whitespace-nowrap rounded-full border border-bone/25 px-4 py-2.5 font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-gold hover:text-gold sm:flex-none"
              >
                See DJ profile
              </button>
              {done ? (
                <span className="flex flex-1 items-center justify-center rounded-full border border-gold/45 bg-gold/[0.07] px-4 py-2.5 sm:w-[10.5rem] sm:flex-none">
                  <span className="font-mono text-[0.68rem] font-bold uppercase tracking-[0.16em] text-gold">
                    {(standing.final_votes ?? 0).toLocaleString()} votes
                  </span>
                </span>
              ) : (
                <span className="flex-1 sm:flex-none sm:w-[10.5rem]">
                  <VoteButton
                    djId={dj.id}
                    djName={dj.stage_name}
                    compactLabel="Vote for this DJ"
                    opensAt={pendingOpen(standing, now)}
                    closed={windowClosed(standing, now)}
                  />
                </span>
              )}
            </span>
          </li>
        );
  };

  // The rule, said once above the board rather than inferred from a row of
  // ticking pills. Only while windows are actually running: after round 4 the
  // format is continuous voting and this would be wrong.
  const openDecksRounds = !isFinal && settings.current_round <= 4;
  const anyLive = live.some((s) => s.voting_closes_at);

  // A panel rather than a paragraph. As body copy at `max-w-prose` this was the
  // same size and color as everything around it and broke off mid-column on a
  // wide screen, so the one rule that makes the format make sense read like a
  // footnote. It now spans the full width of the board it explains.
  /*
   * No banner on the board.
   *
   * The bonus belongs to one competitor, so it is announced on their card and
   * their profile. A full-width panel above the whole board announced it to
   * everyone, over the week they are actually being asked to vote in — a
   * settled prize from a finished week sitting on top of a live one.
   */

  /*
   * Drawn, not yet open.
   *
   * The night a week is drawn, every competitor on it is published with a
   * window that starts on the Friday. Without saying so the board reads as a
   * live vote that is refusing to take votes — so it says so, first, above
   * everything else.
   */
  const openingNote = opensSoon && (
    <div className="mb-4 rounded-xl border border-gold/40 border-l-2 border-l-gold bg-gold/[0.07] px-5 py-4">
      <p className="label-mono text-gold">Voting hasn&rsquo;t opened yet</p>
      <p className="mt-2 text-[0.95rem] leading-relaxed text-bone">
        These DJs are on the board. Voting for the week opens{" "}
        <strong className="font-bold text-gold">
          {opensSoon.toLocaleString("en-US", {
            timeZone: "America/Denver",
            weekday: "long",
            month: "long",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
        </strong>{" "}
        and runs 72 hours. Both nights play first, then the room votes, so
        nobody starts collecting while someone else is still waiting to play.
      </p>
    </div>
  );

  const rule = openDecksRounds && anyLive && !opensSoon && (
    <div className="mb-4 rounded-xl border border-acid/30 border-l-2 border-l-acid bg-acid/[0.04] px-5 py-4">
      <p className="label-mono text-acid">How voting works</p>
      {/* Written for the person looking at tonight's board, not for someone
          being briefed on the format.

          It also has to be careful about one thing: framing the window around
          each DJ then saying "vote once a day" reads as one vote per day
          *each*. It is one vote per day, full stop — `votes` is unique on
          (voter_id, vote_date) with no DJ in it. Someone who tries for a
          second and is refused should have been told here first. */}
      <p className="mt-2 text-[0.95rem] leading-relaxed text-bone">
        An OPEN DECKS week runs one or two nights, and voting for the whole
        week opens{" "}
        <strong className="font-bold text-acid">Friday at 9:00 AM</strong> and
        closes{" "}
        <strong className="font-bold text-acid">Monday at 9:00 AM</strong> — one
        clock, one board, whichever night you played. You get{" "}
        <strong className="font-bold text-bone">one vote a day</strong>, give it
        to whichever DJ you want, then come back tomorrow and vote again. Counts
        stay hidden while the clock is running;{" "}
        <strong className="font-bold text-gold">
          when the week closes, the final numbers publish
        </strong>{" "}
        and stand.
      </p>
      {/* Said before people hit it rather than in the error message after.
          The old note here explained that a vote cast at the show counted as
          the next day — a rule that existed because voting used to be open
          during the set. It no longer is: both nights play before the window
          opens, so there is nothing at the show to count. */}
      <p className="mt-3 border-t border-acid/20 pt-3 text-[0.95rem] leading-relaxed text-bone-dim">
        <strong className="font-bold text-bone">
          There is no voting on the night itself
        </strong>
        . Wednesday and Thursday both play first, and the room votes from Friday
        morning — so nobody starts collecting while someone else is still
        waiting to play.
      </p>
    </div>
  );

  if (!split) {
    return (
      <div>
        {openingNote}
        {rule}
        <ol className="flex flex-col gap-2">
          {live.map((s) => renderRow(s, false, live))}
        </ol>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {openingNote}
      {live.length > 0 && (
        <section className="flex flex-col gap-3">
          {/* Which week this is, said once and said loudly.
              The list underneath is every competitor in it, and without a
              heading the board reads as one continuous season rather than as
              this week's field. */}
          {liveWeek !== null && (
            <p className="week-rainbow font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
              Week {liveWeek}
            </p>
          )}
          <h3 className={`label-mono ${opensSoon ? "text-gold" : "text-acid"}`}>
            {/* The heading has to agree with the banner above it. Calling the
                section "voting open now" on the night of the draw would
                contradict the notice saying it opens Friday. */}
            {opensSoon
              ? "On the board, voting opens Friday"
              : "Voting open now, this week's DJs"}
          </h3>
          {rule}
          <ol className="flex flex-col gap-2">
            {live.map((s) => renderRow(s, false, live))}
          </ol>
        </section>
      )}

      {/* Finished weeks live on the line-up page, not here.
          The front page is about the week you can act on. Listing every
          completed night underneath it put a settled scoreboard — with final
          counts and a winner — directly below the week nobody can vote in yet,
          which reads as the competition already being over. One line and a
          link keeps them reachable without competing. */}
      {closed.length > 0 && (
        <Link
          href="/djs"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-smoke-2 bg-smoke/60 px-5 py-4 transition-colors hover:border-gold/40"
        >
          <span>
            <span className="block font-mono text-[0.62rem] uppercase tracking-[0.16em] text-gold">
              Previous weeks
            </span>
            <span className="mt-1 block text-sm text-bone-dim">
              {closed.length}{" "}
              {closed.length === 1 ? "competitor has" : "competitors have"}{" "}
              finished, with final counts published.
            </span>
          </span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone">
            See the full board <span aria-hidden="true">→</span>
          </span>
        </Link>
      )}
    </div>
  );
}
