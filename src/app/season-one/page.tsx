import Link from "next/link";

import { ChallengerBoard } from "@/components/ChallengerBoard";
import { KnockoutBracket } from "@/components/KnockoutBracket";
import { PastRounds } from "@/components/PastRounds";
import { challengerBoard } from "@/lib/challenger-data";
import { knockoutBracket } from "@/lib/knockout-data";
import { roundThree } from "@/lib/round-three-data";
import { RoundThreeBracket } from "@/components/RoundThreeBracket";
import { SemiFinalBracket } from "@/components/SemiFinalBracket";
import { semiFinal } from "@/lib/semi-final-data";
import { LaterRoundBracket } from "@/components/LaterRoundBracket";
import { PointsNight } from "@/components/PointsNight";
import { FinalRemix } from "@/components/FinalRemix";
import { finalRemix, quarterFinal, roundOf16 } from "@/lib/later-rounds-data";


import { Hero } from "@/components/Hero";
import { DjProfileProvider } from "@/components/DjProfileModal";
import { SideDecks } from "@/components/SideDecks";
import { ScheduleTimeline } from "@/components/ScheduleTimeline";
import { SectionDivider } from "@/components/SectionDivider";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { Sponsors } from "@/components/Sponsors";
import { NextNightBar } from "@/components/NextNightBar";
import { VoteProvider } from "@/components/VoteProvider";
import {
  getAllDjMedia,
  getDjs,
  getEvents,
  getSettings,
  getStandings,
  getUpcomingEvents,
} from "@/lib/data";
import { getCopy } from "@/lib/copy";

export const metadata = {
  title: "Season One",
  description:
    "The whole first season of OPEN DECKS at The Warehouse: the sign-up weeks, the challenger nights, every knockout round and the Final Remix.",
};

/**
 * Season one, in full.
 *
 * This was the front page for the whole season. Once the Final Remix was won
 * the front page became the winner and the six; everything that told the
 * story of how they got there moved here, unchanged.
 */
export default async function SeasonOnePage() {
  const [night1, night2, knockouts, round3, semi, r16, qf, final] = await Promise.all([
    challengerBoard(1),
    challengerBoard(2),
    knockoutBracket(),
    roundThree(),
    semiFinal(),
    roundOf16(),
    quarterFinal(),
    finalRemix(),
  ]);

  const [settings, djs, standings, upcoming, media, t, allEvents] =
    await Promise.all([
      getSettings(),
      getDjs(1),
      getStandings(1),
      getUpcomingEvents(),
      getAllDjMedia(),
      getCopy(),
      getEvents(),
    ]);

  /**
   * Which night each competitor was drawn on.
   *
   * Derived from when their window opened rather than stored: the night is
   * simply the most recent event that had already started. That keeps the
   * label right even if a DJ is published hours after they played, and needs
   * no extra column.
   */
  const nights: Record<string, string> = {};
  const byStart = [...allEvents].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  for (const s of standings) {
    if (!s.voting_opens_at) continue;
    const played = [...byStart].reverse().find((e) => e.starts_at <= s.voting_opens_at!);
    if (!played) continue;
    const label = played.label.split("—")[0]!.trim();
    const date = new Date(played.starts_at).toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      month: "long",
      day: "numeric",
    });
    nights[s.id] = `${label} · ${date}`;
  }

  /* The intermission banner, the live-window count, the bonus and the
     just-finished-week card were all read by the voting section and went with
     it. Nothing left on this page reads the clock during render. */

  return (
    <VoteProvider
      votingOpen={settings.voting_open}
      turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    >
      <DjProfileProvider djs={djs} media={media}>
        {/* The vote clock rides along at the top of every screen. */}
        <NextNightBar
          event={upcoming[0] ?? null}
          banner={settings.announcement_banner}
        />

        {/* This page is a step off the front page, so the way back is the
            first thing on it: the usual header, and a plain link to the winner. */}
        <SiteHeader />
        <div className="mx-auto w-full max-w-6xl px-5 pt-4">
          <Link
            href="/"
            className="-mx-1 inline-flex min-h-11 items-center gap-2 px-1 font-mono text-[0.68rem] uppercase tracking-[0.18em] text-gold transition-colors hover:text-bone"
          >
            <span aria-hidden="true">&larr;</span> Back to the winner
          </Link>
        </div>

        <main id="main" className="relative flex-1">
          <Hero settings={settings} nextEvent={null} t={t} />

          {/* The people paying for the room, sitting in the hero's own foot.
              That margin was empty, and a sponsor reads better as the last
              thing in the hero than as a section of its own further down. */}
          <Sponsors t={t} />


          {/* Decks running down the page, cropped by the edges. Desktop only —
              they exist to fill margins that a phone doesn't have. */}
          <div className="relative">
            <SideDecks />

            {/* The voting section, hidden for the judged rounds.
                The challenger and knockout nights are scored by three judges
                and the room, with no online voting at all, so the board and
                the daily vote panel have nothing to offer — and a live vote
                button beside a judged round produces votes that count for
                nothing and a competitor who believes they were robbed.
                Kept rather than deleted: it is the whole voting apparatus and
                comes back next season. It is in git, and in
                /tmp/vote-section.bak on this machine.

                What could not go with it is the way to the board. Sixty-six
                finished competitors with published counts is the thing this
                page is now for, and the only link to it was inside the panel
                that just disappeared. */}
            <section className="relative mx-auto w-full max-w-3xl px-5 py-12 text-center sm:py-16">
              <p className="label-mono text-gold">The OPEN DECKS weeks</p>
              <h2 className="mt-2 text-[length:var(--text-title)]">
                {standings.length} competitors, counted and closed
              </h2>
              <p className="mx-auto mt-4 max-w-prose leading-relaxed text-bone-dim">
                Four weeks of sign-up nights are finished and every vote is
                published. Those totals are the record of how the field got
                here, and they stay up for the rest of the season.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2">
                <Link
                  href="/djs"
                  className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone underline underline-offset-4 hover:text-gold"
                >
                  See the full board
                </Link>
                <Link
                  href="/shows"
                  className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone underline underline-offset-4 hover:text-gold"
                >
                  What is coming
                </Link>
              </div>
            </section>

            <SectionDivider />

            {/* The live round leads. The challenger nights that seeded it are
                folded underneath, because they are settled and the bracket is
                what anybody is here for now. */}
            {/* The round being played leads. The two nights that produced it
                fold away underneath, the same treatment the challenger rounds
                got once the knockouts began. */}
            <FinalRemix
              qf={qf}
              final={final}
              event={allEvents.find((e) => e.kind === "showdown" && e.status !== "cancelled") ?? null}
            />

            <PastRounds
              title="Knockout Quarter-Final"
              hint="Every score from October 21. All thirteen played once and the top six went through to the Final Remix."
            >
              <PointsNight from={r16} qf={qf} id="knockout-quarter-final" />
            </PastRounds>

            <PastRounds
              title="Knockout Round of 16"
              hint="Every match from October 14, and the saves. This is how the field got to the points night."
            >
              <LaterRoundBracket round={r16} setLength="20 minutes" id="knockout-round-of-16" />
            </PastRounds>

            <PastRounds
              title="Knockout Round Four"
              hint="Every match from October 7, scored by five judges, and the saves. This is how the field got to the last sixteen."
            >
              <SemiFinalBracket semi={semi} id="knockout-round-four" />
            </PastRounds>

            <PastRounds
              title="Knockout Round Three"
              hint="Every match from September 30, the byes, and the survivor sets. This is how the field got to Round Four."
            >
              <RoundThreeBracket round={round3} id="knockout-round-three" past />
            </PastRounds>

            <PastRounds
              title="Knockout Rounds One and Two"
              hint="Both nights, every match, and the survivor sets. This is how the field got to Round Three."
            >
              <KnockoutBracket nights={knockouts.nights} />
            </PastRounds>

            {/*
              The three Wednesdays after this round are built and not shown.

              Thirty-one winners come out of this round, which is an odd number
              and does not divide cleanly into a semi-final of four. Until the
              venue decides how that narrows, a drawn road to the final would
              be promising a shape nobody has agreed. `RoadToFinal` and
              `laterRounds` are ready for the day it is settled; this is one
              line away from coming back.
            */}

            <PastRounds
              title="The Challenger rounds"
              hint="Both nights, every score. This is what the knockout seeding was built from."
            >
              <ChallengerBoard
                nights={[
                  {
                    key: "one",
                    title: "Challenger Week 1",
                    when: "Wednesday, September 2 · Doors 8 PM",
                    rows: night1.rows,
                    scored: night1.scored,
                    awaitingScores: night1.awaitingScores,
                  },
                  {
                    key: "two",
                    title: "Challenger Week 2",
                    when: "Wednesday, September 9 · Doors 8 PM",
                    rows: night2.rows,
                    scored: night2.scored,
                    awaitingScores: night2.awaitingScores,
                  },
                ]}
              />
            </PastRounds>

            <section className="relative bg-smoke/40">
              <div className="mx-auto w-full max-w-6xl px-5 py-12 sm:py-16">
                <p className="label-mono text-gold">{t("how.eyebrow")}</p>
                <h2 className="mt-2 text-[length:var(--text-title)]">
                  {t("how.title")}
                </h2>

                {/* Three cards, one shape.
                    Each is a short sequence — before/during/after for getting
                    on the board, the three places points come from, the three
                    phases of the season — so each is rows rather than prose.
                    The rail colors run gold, pink, acid in the same order in
                    every card, so position in a card means the same thing
                    wherever you look. */}
                <ol className="mt-8 grid gap-4 sm:grid-cols-3">
                  {[
                    { n: "01", title: t("how.step1_title"), prefix: "s1_r", note: null },
                    { n: "02", title: t("how.step2_title"), prefix: "s2_r", note: null },
                    {
                      n: "03",
                      title: t("how.step3_title"),
                      prefix: "phase",
                      note: t("how.step3_note"),
                    },
                  ].map((step) => (
                    <li
                      key={step.n}
                      className="flex flex-col rounded-xl border border-smoke-2 bg-basement p-6"
                    >
                      <p className="font-mono text-xs font-bold tracking-[0.24em] text-acid">
                        {step.n}
                      </p>
                      <h3 className="mt-3 text-[1.3rem] text-bone">{step.title}</h3>

                      <ol className="mt-4 flex-1 space-y-4">
                        {[
                          { i: 1, tone: "text-gold", rail: "bg-gold" },
                          { i: 2, tone: "text-haze", rail: "bg-haze" },
                          { i: 3, tone: "text-acid", rail: "bg-acid" },
                        ].map((row) => {
                          // Card 3 keys its rows by week range rather than by
                          // number, because that is what its labels are.
                          const key =
                            step.prefix === "phase"
                              ? `how.phase${row.i}`
                              : `how.${step.prefix}${row.i}`;
                          const label =
                            step.prefix === "phase"
                              ? t(`${key}_weeks`)
                              : t(`${key}_label`);
                          /* A phase whose label says it is done is struck
                             through and dimmed, so the season reads as
                             something that has moved rather than a plan still
                             listing a round nobody can enter. Driven off the
                             label: the person editing the copy is the person
                             who knows the round is over. */
                          const done = /\u00b7\s*done\b/i.test(label);
                          return (
                            <li
                              key={row.i}
                              className={`flex gap-3 ${done ? "opacity-55" : ""}`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-0.5 shrink-0 rounded-full ${row.rail}`}
                              />
                              <div className="min-w-0">
                                <p
                                  className={`font-mono text-[0.6rem] font-bold uppercase tracking-[0.18em] ${row.tone}`}
                                >
                                  {label}
                                </p>
                                <p
                                  className={`mt-1 text-[0.95rem] font-semibold leading-tight text-bone ${
                                    done ? "line-through decoration-bone-dim/70" : ""
                                  }`}
                                >
                                  {t(`${key}_title`)}
                                </p>
                                <p className="mt-1.5 text-sm leading-relaxed text-bone-dim">
                                  {t(`${key}_body`)}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>

                      {step.note && (
                        <p className="mt-5 border-t border-smoke-2 pt-3 font-mono text-[0.62rem] uppercase leading-relaxed tracking-[0.12em] text-bone-dim">
                          {step.note}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>

                <div className="mt-8 rounded-xl border border-gold/30 bg-basement p-6 sm:p-8">
                  <p className="label-mono text-gold/80">{t("hero.prize_label")}</p>
                  <p className="mt-1.5 font-display text-4xl font-extrabold leading-none tracking-[0.02em] text-gold">
                    {t("hero.prize")}
                  </p>
                  <p className="mt-2 font-mono text-[0.7rem] tracking-[0.12em] text-bone-dim">
                    {t("hero.prize_terms")}
                  </p>
                  {/* The whole pot, with the grand prize inside it rather than
                      beside it. Set on its own line so the two numbers are not
                      read as one, but they are not additive: $20,000 is the
                      total and the $12,000 is part of it. */}
                  <p className="mt-3 font-mono text-[0.82rem] font-bold tracking-[0.12em] text-gold">
                    {t("hero.prize_total")}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
                    <Link
                      href="/season-one/rules"
                      className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone underline underline-offset-4 hover:text-gold"
                    >
                      {t("how.rules_link")}
                    </Link>
                    <Link
                      href="/shows"
                      className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone underline underline-offset-4 hover:text-gold"
                    >
                      {t("how.calendar_link")}
                    </Link>
                  </div>
                </div>
              </div>
            </section>

            <SectionDivider />

            {/* The full run of nights, start to finale — not a teaser. */}
            <section className="relative mx-auto w-full max-w-6xl px-5 py-12 sm:py-16">
              <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="label-mono text-gold">{t("schedule.eyebrow")}</p>
                  <h2 className="mt-2 text-[length:var(--text-title)]">
                    {t("schedule.title")}
                  </h2>
                </div>
                <Link
                  href="/shows"
                  className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone-dim underline underline-offset-4 hover:text-gold"
                >
                  {t("schedule.link")}
                </Link>
              </header>

              <ScheduleTimeline events={upcoming} />
            </section>
          </div>

          <SiteFooter />
        </main>
      </DjProfileProvider>
    </VoteProvider>
  );
}

