import { nextVotingOpen, votingIsLive } from "@/lib/voting-live";
import { requestNow } from "@/lib/request-now";
import { activeBonus } from "@/lib/week-config";
import type { Metadata } from "next";
import Link from "next/link";

import { DjWeeks, type Week } from "@/components/DjWeeks";
import { DjProfileProvider } from "@/components/DjProfileModal";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { NextNightBar } from "@/components/NextNightBar";
import { VoteProvider } from "@/components/VoteProvider";
import {
  getAllDjMedia,
  getDjs,
  getEvents,
  getSettings,
  getStandings,
} from "@/lib/data";
import { denverNightOf } from "@/lib/dates";

export const metadata: Metadata = {
  title: "The line-up",
  description:
    "Every DJ competing for Best DJ in Denver at OPEN DECKS. Read their profiles and vote once a day.",
};

/**
 * The full field. The front page carries the running order; this is where the
 * whole line-up lives, so neither page has to be both.
 */
export default async function DjsPage() {
  const now = await requestNow();
  const [djs, standings, settings, media, events] = await Promise.all([
    getDjs(1),
    getStandings(1),
    getSettings(),
    getAllDjMedia(),
    getEvents(),
  ]);

  // Which week carries a bonus, and who holds it. See `activeBonus`.
  const { state: bonus } = await activeBonus(standings);

  /**
   * Competitors grouped by the night they played.
   *
   * The night comes from `voting_opens_at` — stamped when their name left the
   * hat — rather than from anything staff have to keep in sync by hand. Nights
   * are numbered by the order they actually happened, so week two is week two
   * whether or not anything was canceled along the way.
   */
  const eventName = new Map(
    events.map((e) => [denverNightOf(e.starts_at), e.label] as const),
  );

  // Grouped by the deadline they share, not by when each window opened.
  //
  // A week is a cohort: one clock, one board, one bonus. Opening time is a
  // record of when a particular name left the hat, and it is wrong to group on
  // — DJ Hayze was entered at 1:46pm the day after opening night, so grouping
  // by his opening time filed him under a week of his own while he was
  // competing against, and finishing alongside, the other fourteen.
  //
  // The close time is the thing the cohort actually holds in common, and
  // `alignWindowToCohort` keeps it that way for anyone added late.
  /*
   * The night comes from when they were drawn, not from when voting opens.
   *
   * A week's window now opens on the Friday for everyone in it, so taking the
   * earliest opening gave every week the same date as its Friday — the line-up
   * chip read "Week 2 · Aug 14" for nights played on the 12th and 13th. See
   * `playedNight`.
   */
  const drawnById = new Map(djs.map((d) => [d.id, d.entered_at]));
  const byClose = new Map<string, { ids: string[]; earliest: string }>();
  for (const standing of standings) {
    const closes = standing.voting_closes_at;
    const drawn = drawnById.get(standing.id) ?? standing.voting_opens_at;
    if (!closes || !drawn) continue;
    const group = byClose.get(closes);
    if (group) {
      group.ids.push(standing.id);
      if (drawn < group.earliest) group.earliest = drawn;
    } else {
      byClose.set(closes, { ids: [standing.id], earliest: drawn });
    }
  }

  const weeks: Week[] = [...byClose.values()]
    // The night is the earliest opening in the group — whoever was drawn
    // first, which is the night the whole cohort belongs to.
    .map((group) => ({ night: denverNightOf(group.earliest), ids: group.ids }))
    .sort((a, b) => a.night.localeCompare(b.night))
    .map(({ night, ids }, i) => ({
      night,
      number: i + 1,
      label: eventName.get(night) ?? null,
      date: new Date(`${night}T12:00:00Z`).toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
      }),
      djIds: ids,
    }));

  return (
    <VoteProvider
      votingOpen={votingIsLive(settings, standings)}
      votingOpensAt={nextVotingOpen(standings)}
      turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    >
      <DjProfileProvider
        djs={djs}
        media={media}
        closedIds={standings
          .filter(
            (s) =>
              s.voting_closes_at &&
              new Date(s.voting_closes_at).getTime() <= now,
          )
          .map((s) => s.id)}
      >
        <NextNightBar
          event={
            /* The next night on the calendar, so the board carries the same
               answer the home page does. Compared against request time rather
               than `Date.now()`, which is impure during render. */
            events
              .filter((e) => new Date(e.starts_at).getTime() > now)
              .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null
          }
        />
        <SiteHeader />

        <main id="main" className="flex-1">
          <div className="mx-auto w-full max-w-6xl px-5 py-12">
            <p className="label-mono text-gold">The line-up</p>
            <h1 className="mt-2 text-[length:var(--text-display)]">
              Everyone in it
            </h1>
            {/* "0 DJs on the board so far" is a worse sentence than saying
                nothing about the count at all, and before the first night that
                is exactly what this would read. */}
            <p className="mt-4 max-w-prose leading-relaxed text-bone-dim">
              {djs.length === 0 ? (
                <>
                  Nobody is on the board yet, the first names go up after the
                  opening draw. Walk into The Warehouse on a Wednesday and you
                  could be one of them.
                </>
              ) : (
                <>
                  {weeks.length > 1
                    ? `Every competitor so far, a week at a time, ${weeks.length} nights and counting. `
                    : `${djs.length} ${djs.length === 1 ? "DJ" : "DJs"} on the board so far. `}
                  More get added every week, walk into The Warehouse and
                  you could be on this page by morning. Tap anyone to read their
                  profile; you get one vote a day.
                </>
              )}
            </p>

            <div className="mt-10">
              <DjWeeks
                djs={djs}
                standings={standings}
                now={now}
                bonus={bonus}
                settings={settings}
                weeks={weeks}
              />
            </div>

            <div className="mt-10 flex justify-center">
              <Link
                href="/#vote"
                className="rounded-full border border-bone/25 px-7 py-3.5 font-mono text-[0.7rem] font-bold uppercase tracking-[0.18em] text-bone transition-colors hover:border-gold hover:text-gold"
              >
                ← Back to the running order
              </Link>
            </div>
          </div>

          <SiteFooter />
        </main>
      </DjProfileProvider>
    </VoteProvider>
  );
}
