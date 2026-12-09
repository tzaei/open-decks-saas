import { Fragment } from "react";

import { NeonCountdown } from "@/components/NeonCountdown";
import { NightTabs } from "@/components/NightTabs";
import { NightPills } from "@/components/NightPills";
import { SeasonChallengers } from "@/components/SeasonChallengers";
import { SeasonBoard } from "@/components/SeasonBoard";
import { DjProfileProvider } from "@/components/DjProfileModal";
import { SeasonHero, type NextNightTicket, type UpNextItem } from "@/components/SeasonHero";
import { VoteProvider } from "@/components/VoteProvider";
import { SiteFooter } from "@/components/SiteChrome";
import { Sponsors } from "@/components/Sponsors";
import { getCopy } from "@/lib/copy";
import { nightTypeNamesFrom, nightTypePublicLabelFor } from "@/lib/night-types";
import { loadPublicChallengers } from "@/lib/s2-challengers-data";
import { getAllDjMedia, getDjs, getSettings, getStandings, getUpcomingEvents } from "@/lib/data";
import { challengerLine } from "@/lib/s2-challengers";
import { currentNightOf, dayLabel, defaultNight, denverDay, pickNight, type Night } from "@/lib/nights";
import { loadSeasonNights, type NightMember } from "@/lib/nights-data";
import { requestNow } from "@/lib/request-now";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import type { PublicDj, Settings, Standing } from "@/lib/types";
import { unstable_cache } from "next/cache";

import { finalRemix } from "@/lib/later-rounds-data";
import { closedWords, signupsStatus } from "@/lib/signups-state";

/**
 * The front page: the intro, the last champion, the sponsors.
 *
 * Kept short on purpose. The season's detail lives on /rules and the whole of
 * Season 1 on /season-one; this page is OPEN DECKS, what this season is worth,
 * and the button to enter.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [t, entries, championName, everyone, standings, settings, media, now, upcoming, bracket] = await Promise.all([
    getCopy(),
    signupsStatus(),
    seasonOneChampion(),
    // Out DJs too: a judged night's tab still shows them, marked Out.
    getDjs(CURRENT_SEASON, { withEliminated: true }),
    getStandings(CURRENT_SEASON),
    getSettings(),
    getAllDjMedia(),
    requestNow(),
    getUpcomingEvents().catch(() => []),
    loadPublicChallengers(CURRENT_SEASON),
  ]);
  const params = await searchParams;
  // Still in the competition: the board, the draw nights, the loose DJs.
  const djs = everyone.filter((d) => d.status === "active");
  // Hidden nights (a holiday placeholder, say) never show on the public page.
  const nextNight = upcoming.find((e) => !(e as { hidden?: boolean }).hidden);
  /*
   * Each night on the calendar with DJs on it is its own contest: one window,
   * ranked only against itself. A new night gets a tab by itself as soon as
   * anyone is drawn on it (or put on its line-up). See `loadSeasonNights`.
   * Only DJs still on the board are shown; a night with none left is left out.
   * A judged night (a round after the draws, or the final) also keeps the
   * DJs it put out, so its published results read whole: Through and Out.
   */
  const drawnAt = new Map(djs.map((d) => [d.id, d.entered_at ?? null]));
  const onBoard = new Set(djs.map((d) => d.id));
  const listed = new Set(everyone.map((d) => d.id));
  const nights = (
    await loadSeasonNights(CURRENT_SEASON, now, {
      standings: standings.map((s) => ({ ...s, entered_at: drawnAt.get(s.id) ?? null })),
    })
  ).nights
    .map((n) => ({ ...n, djs: n.djs.filter((d) => (n.judged ? listed : onBoard).has(d.id)) }))
    .filter((n) => n.djs.length > 0)
    .map((n, i) => ({ ...n, number: i + 1 }));
  const shown = pickNight(nights, params.night) ?? defaultNight(nights);
  // Fans vote only for draw nights: judged nights never open or count votes.
  const voteNights = nights.filter((n) => !n.judged);
  const voting = voteNights.filter((n) => n.state === "voting").at(-1) ?? null;
  /*
   * The Knockouts are the tab after the nights: the four stages
   * explained until the battles are locked, then the battles. It opens first
   * once they're locked and no night is voting, or from a link
   * (?night=bracket or ?night=challengers, or its number).
   */
  const bracketTab = nights.length + 1;
  // Locked, and no Open Decks night voting now or still to vote: the Knockouts are on.
  const knockoutsOn = Boolean(bracket) && !voting && !voteNights.some((n) => n.state === "upcoming");
  const nightParam = Array.isArray(params.night) ? params.night[0] : params.night;
  const openOnBracket =
    nightParam === "bracket" ||
    nightParam === "challengers" ||
    nightParam === String(bracketTab) ||
    (!pickNight(nights, params.night) && Boolean(bracket) && !voting);
  const nextUp = voteNights.find((n) => n.state === "upcoming") ?? null;
  // A night drawn but not voting yet (draw night, before its window opens): the board leads with its line-up.
  const drawnNext = !voting && nextUp && nextUp.djs.length > 0 ? nextUp : null;
  // The most recent Open Decks night whose voting is over: the board leads with its results between votes.
  const lastClosed = voteNights.filter((n) => n.state === "closed").at(-1) ?? null;
  // Open Decks nights still to come on the calendar: greyed out in their tab, so fans see how many there are.
  const heldEvents = new Set(nights.map((n) => n.eventId).filter(Boolean));
  const futureOpenDecks = upcoming
    .filter((e) => e.kind === "lottery" && !(e as { hidden?: boolean }).hidden && !heldEvents.has(e.id))
    .map((e) => ({ id: e.id, date: dayLabel(denverDay(e.starts_at)) }));
  // Each later stage's nights on the calendar, shown in its tab and panel.
  const timeOf = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" }).replace(":00", "");
  const stageNights = (kind: string): StageNight[] =>
    upcoming
      .filter(
        (e) =>
          e.kind === kind &&
          !(e as { hidden?: boolean }).hidden &&
          ((e as { season?: number | null }).season ?? CURRENT_SEASON) === CURRENT_SEASON,
      )
      .map((e) => ({
        id: e.id,
        label: e.label,
        day: denverDay(e.starts_at),
        doors: e.doors_at ? `Doors ${timeOf(e.doors_at)}` : timeOf(e.starts_at),
      }));
  const challengerNights = stageNights("challenger");
  const knockoutNights = stageNights("showdown");
  const finalNights = stageNights("special");
  // Which stage tab opens: ?stage=…, an old ?night=bracket link, or the Knockouts once they're on.
  const stageParam = Array.isArray(params.stage) ? params.stage[0] : params.stage;
  const stageTab =
    stageParam === "final" ? 4 : stageParam === "knockouts" ? 3 : stageParam === "challengers" || openOnBracket ? 2 : 1;

  // DJs whose latest night is judged: their profile has no vote, just the result once published.
  const judgedById = Object.fromEntries(
    everyone.flatMap((d) => {
      const n = currentNightOf(nights, d.id);
      return n?.judged ? [[d.id, { night: n.label, result: n.results.get(d.id) ?? null }] as const] : [];
    }),
  );
  const many = nights.length > 1;
  const tabbed = nights.length > 0;
  // Seeded DJs: their seed and battle, in place of a vote on their profile.
  const knockoutById = bracket
    ? Object.fromEntries(
        everyone.flatMap((d) => {
          const k = challengerLine(bracket, d.id, (iso) => dayLabel(denverDay(iso)));
          return k ? [[d.id, k] as const] : [];
        }),
      )
    : {};
  // DJs drawn with no window yet: shown below the nights, no countdown.
  const inANight = new Set(nights.flatMap((n) => n.djs.map((d) => d.id)));
  const loose = djs.filter((d) => !inANight.has(d.id));
  // "Up next" across the top of the hero: the vote first, then the next night.
  const upNext: UpNextItem[] = [];
  if (voting?.closesAt) {
    upNext.push({
      text: `${many ? `${voting.label} voting` : "Voting"} is open · closes ${denverShortWhen(voting.closesAt, now)}`,
      cta: "Vote now",
      href: "#vote",
      live: true,
    });
  } else if (nextUp?.opensAt) {
    upNext.push({
      text: `${many ? `${nextUp.label} voting` : "Voting"} opens ${denverShortWhen(nextUp.opensAt, now)}`,
      cta: "See the DJs",
      href: "#vote",
    });
  }
  // The next night on the calendar, as the ticket under the strip.
  const nextTicket: NextNightTicket | null = (() => {
    if (!nextNight) return null;
    const at = nextNight.doors_at ?? nextNight.starts_at;
    const part = (o: Intl.DateTimeFormatOptions) =>
      new Date(nextNight.starts_at).toLocaleString("en-US", { timeZone: "America/Denver", ...o });
    const dayGap = Math.round(
      (Date.parse(`${denverDay(nextNight.starts_at)}T12:00:00Z`) - Date.parse(`${denverDay(new Date(now).toISOString())}T12:00:00Z`)) /
        86_400_000,
    );
    const kind = (nextNight as { kind?: string }).kind ?? "";
    return {
      label: nextNight.label,
      kind: nightTypePublicLabelFor(kind, CURRENT_SEASON, nightTypeNamesFrom((key) => t(key))),
      weekday: part({ weekday: "short" }),
      month: part({ month: "short" }),
      day: part({ day: "numeric" }),
      doors: new Date(at)
        .toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" })
        .replace(":00", ""),
      when: dayGap <= 0 ? "Tonight" : dayGap === 1 ? "Tomorrow" : `In ${dayGap} days`,
      note: kind === "lottery" ? "Signed up? Check in at the door to be drawn." : undefined,
    };
  })();

  return (
    <>
      <VoteProvider
        votingOpen={settings.voting_open}
        votingOpensAt={voting ? null : (nextUp?.opensAt ?? null)}
        turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
      >
      <DjProfileProvider
        djs={everyone}
        media={media}
        judgedById={judgedById}
        knockoutById={knockoutById}
        closedIds={standings
          .filter((s) => s.voting_closes_at && Date.parse(s.voting_closes_at) <= now)
          .map((s) => s.id)}
        opensAtById={Object.fromEntries(
          standings
            .filter((s) => s.voting_opens_at && Date.parse(s.voting_opens_at) > now)
            .map((s) => [s.id, s.voting_opens_at as string]),
        )}
      >
      <main id="main" className="relative flex-1">
        <SeasonHero t={t} open={entries.open} closedNote={closedWords(entries).short} upNext={upNext} champion={championName} next={nextTicket} />

        {/* Season 2's lineup: one tab per draw night, each with its own
            72-hour window and its own ranking. */}
        {djs.length > 0 && (
          <section id="vote" className="s2 relative mx-auto w-full max-w-6xl scroll-mt-6 px-5 pb-16 pt-6 sm:px-8">
            <div className="flex flex-col items-center text-center">
              <p className="label-mono text-haze">Season {CURRENT_SEASON} · on the board</p>
              <h2 className="neon-amber mt-3 font-neon text-[clamp(2.6rem,8vw,4.25rem)] font-normal leading-[0.95] tracking-[0.02em] [font-stretch:normal]">
                {knockoutsOn
                  ? "Knockouts"
                  : voting
                    ? "Vote for your DJ"
                    : drawnNext
                      ? drawnNext.label
                      : lastClosed
                      ? `${lastClosed.label} results`
                      : voteNights.length > 0
                        ? "Vote for your DJ"
                        : "The line-up"}
              </h2>
              <p className="mt-4 max-w-md text-xs leading-relaxed text-bone-dim">
                {knockoutsOn
                  ? "Voting is over and the battles are set: every DJ still in plays one. From here on it's judges only. Tap a DJ to see their profile."
                  : drawnNext
                  ? `Here's who's been drawn.${
                      drawnNext.opensAt ? ` Voting opens ${denverShortWhen(drawnNext.opensAt, now)}:` : " Voting opens soon:"
                    } one vote per person, per day. Votes set each DJ's seed for the Knockouts. Tap a DJ to see their profile.`
                  : !voting && lastClosed
                  ? `Voting's closed: here's how everyone finished. Their places set the seeds for the Knockouts.${
                      futureOpenDecks.length ? ` Next Open Decks night: ${futureOpenDecks[0]!.date}.` : ""
                    } Tap a DJ to see their profile.`
                  : voteNights.length === 0
                  ? "From here on it's judges only. Tap a DJ to see their profile."
                  : many
                    ? `Each night's DJs are ranked against each other. One vote per person, per day. Votes set each DJ's seed for the Knockouts.${
                        nights.some((n) => n.judged) ? " Nights after the Open Decks nights are judges only." : ""
                      } Tap a DJ to see their profile.`
                    : "One vote per person, per day. Votes set each DJ's seed for the Knockouts. Tap a DJ to see their profile."}
              </p>
            </div>

            <div className="mt-8">
              {tabbed && shown ? (
                <NightTabs
                  connected
                  param="stage"
                  values={["open-decks", "challengers", "knockouts", "final"]}
                  tabs={[
                    {
                      number: 1,
                      label: "Open Decks nights",
                      short: "Open Decks",
                      type: null,
                      date: "Fans vote",
                      state: voting ? ("voting" as const) : ("closed" as const),
                      note: voting ? undefined : futureOpenDecks.length ? `Next: ${futureOpenDecks[0]!.date}` : "Votes are in",
                    },
                    {
                      number: 2,
                      label: "Knockouts",
                      short: "Knockouts",
                      type: null,
                      date: "One battle each",
                      state: "upcoming" as const,
                      note: bracket ? (bracket.confirmed ? "Nights set" : "Seeded") : datesNote(challengerNights) ?? "After all Open Decks nights",
                    },
                    {
                      number: 3,
                      label: "Quarter & Semi Finals",
                      short: "Quarter & Semis",
                      type: null,
                      date: "Judges' points",
                      state: "upcoming" as const,
                      note: datesNote(knockoutNights) ?? "After the Knockouts",
                    },
                    {
                      number: 4,
                      label: "The Final Remix",
                      short: "Final Remix",
                      type: null,
                      date: "The last few DJs",
                      state: "upcoming" as const,
                      note: datesNote(finalNights) ?? "A winner is crowned",
                    },
                  ]}
                  initial={stageTab}
                  panels={[
                    <NightPills
                      key="open-decks"
                      initial={shown.number}
                      pills={[
                        ...nights.map((n) => ({
                          number: n.number,
                          date: n.dateLabel,
                          open: true,
                          status: n.judged
                            ? ("judged" as const)
                            : n.state === "voting"
                              ? ("voting" as const)
                              : n.state === "upcoming"
                                ? ("soon" as const)
                                : ("closed" as const),
                          // Not open yet: say when it opens, not "votes open".
                          ...(!n.judged && n.state === "upcoming"
                            ? {
                                note: n.opensAt
                                  ? `Voting opens ${new Date(n.opensAt).toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Denver" })}`
                                  : "Voting soon",
                              }
                            : {}),
                        })),
                        ...futureOpenDecks.map((f, i) => ({ number: nights.length + i + 1, date: f.date, open: false, status: "future" as const })),
                      ]}
                      panels={nights.map((n) => (
                        <NightPanel key={n.key} night={n} djs={everyone} standings={standings} settings={settings} now={now} />
                      ))}
                    />,
                    // Once the battles are seeded, the battles themselves;
                    // until then, what the stage is, like the stages after it.
                    bracket ? (
                      <SeasonChallengers
                        key="bracket"
                        data={bracket}
                        now={now}
                        initialNight={Number(Array.isArray(params.ko) ? params.ko[0] : params.ko) || undefined}
                      />
                    ) : (
                      <StageExplainer
                        key="bracket"
                        title="Knockouts"
                        nights={challengerNights}
                        when="After all Open Decks nights"
                        lines={[
                          "Every DJ drawn on the Open Decks nights plays one battle, head to head.",
                          "Your votes set the seeds: the top seed plays the bottom seed, and so on to the middle. With an odd number, the three lowest seeds play one three-way battle.",
                          "The judges pick each winner. Winners go on to the Quarter Finals.",
                        ]}
                      />
                    ),
                    <StageExplainer
                      key="knockouts"
                      title="Quarter & Semi Finals"
                      nights={knockoutNights}
                      when="After the Knockouts"
                      lines={[
                        "Everyone who wins their Knockout battle plays the Quarter Finals.",
                        "No fan votes from here: the judges score every set, and only the top scores go through each night.",
                        "Night by night it narrows down to the last few DJs for The Final Remix.",
                      ]}
                    />,
                    <StageExplainer
                      key="final"
                      title="The Final Remix"
                      nights={finalNights}
                      when="After the Semi Finals"
                      lines={[
                        "The last few DJs standing play one more time.",
                        `The judges crown the Season ${CURRENT_SEASON} winner, who takes the ${t("s2.hero_prize")}: ${t("s2.hero_prize_terms")}.`,
                      ]}
                    />,
                  ]}
                />
              ) : shown ? (
                <NightPanel night={shown} djs={everyone} standings={standings} settings={settings} now={now} />
              ) : null}

              {loose.length > 0 && (
                <div className={shown ? "mt-12" : ""}>
                  <SeasonBoard djs={loose} night={null} standings={standings} settings={settings} now={now} />
                </div>
              )}
            </div>
          </section>
        )}


        <div className="pb-16 sm:pb-20">
          <Sponsors t={t} />
        </div>
      </main>
      </DjProfileProvider>
      </VoteProvider>
      <SiteFooter />
    </>
  );
}

/** A stage still to come (Quarter & Semi Finals, The Final Remix): what happens, in a few lines. */
/** A later stage's night on the calendar, as its panel shows it. */
type StageNight = { id: string; label: string; day: string; doors: string };

/**
 * A stage's dates for its tab: "Dec 9, 16 & 17", "Jan 6 & 13", "Wed, Jan 20".
 * Null before any are on the calendar, so the tab keeps its "After…" words.
 */
function datesNote(nights: StageNight[]): string | null {
  if (!nights.length) return null;
  if (nights.length === 1) return dayLabel(nights[0]!.day);
  const parts = nights.map((n) => {
    const [, m, d] = n.day.split("-").map(Number);
    return { month: new Date(Date.UTC(2000, m! - 1, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }), d: d! };
  });
  const words = parts.map((p, i) => (i === 0 || p.month !== parts[i - 1]!.month ? `${p.month} ${p.d}` : String(p.d)));
  return words.length === 2 ? `${words[0]} & ${words[1]}` : `${words.slice(0, -1).join(", ")} & ${words.at(-1)}`;
}

function StageExplainer({ title, when, lines, nights = [] }: { title: string; when: string; lines: string[]; nights?: StageNight[] }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 text-center">
      <p className="label-mono text-haze">{when}</p>
      <h3 className="neon-amber font-neon text-[clamp(2rem,6vw,3rem)] font-normal leading-none tracking-[0.02em] [font-stretch:normal]">
        {title}
      </h3>
      <div className="flex flex-col gap-2.5">
        {lines.map((l) => (
          <p key={l} className="text-[0.9375rem] leading-relaxed text-bone">
            {l}
          </p>
        ))}
      </div>
      {/* The stage's nights, the way the Open Decks tab shows its nights. */}
      {nights.length > 0 && (
        <ul className="mt-1 flex flex-wrap justify-center gap-2.5 sm:gap-3">
          {nights.map((n) => {
            const [, m, d] = n.day.split("-").map(Number);
            const month = new Date(Date.UTC(2000, m! - 1, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
            const weekday = dayLabel(n.day).split(",")[0];
            return (
              <li
                key={n.id}
                className="flex w-[8.5rem] flex-col items-center rounded-[1.25rem] border border-bone/20 bg-black/30 px-2 py-3"
              >
                <span className="font-mono text-[0.56rem] uppercase leading-snug tracking-[0.14em] text-bone-dim">{n.label}</span>
                <span className="mt-1 font-neon text-[1.65rem] leading-none text-bone">
                  {month} {d}
                </span>
                <span className="mt-1.5 font-mono text-[0.56rem] font-bold uppercase tracking-[0.14em] text-bone-dim">
                  {weekday}
                </span>
                <span className="font-mono text-[0.56rem] uppercase tracking-[0.14em] text-bone-dim">{n.doors}</span>
              </li>
            );
          })}
        </ul>
      )}
      <a
        href="/shows"
        className="mt-2 inline-flex min-h-12 items-center justify-center rounded-full border border-bone/30 px-7 text-[0.8rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-white hover:text-white"
      >
        See the dates
      </a>
    </div>
  );
}

/**
 * One night: its countdown (opens in / closes in / closed), then its DJs in
 * their place on that night. A judged night has no countdown and no votes:
 * "Judged night", then its line-up, with each DJ's result once published.
 */
function NightPanel({
  night,
  djs,
  standings,
  settings,
  now,
}: {
  night: Night<NightMember>;
  djs: PublicDj[];
  standings: Standing[];
  settings: Settings;
  now: number;
}) {
  const count = `${night.djs.length} DJ${night.djs.length === 1 ? "" : "s"}`;
  return (
    <div>
      <div className="flex flex-col items-center text-center">
        <p className="font-mono text-[0.68rem] uppercase tracking-[0.16em] text-bone-dim">
          {[night.label, night.typeLabel, night.dateLabel, count]
            .filter(Boolean)
            .map((part, i) => (
              // The " · " sits between the pieces so a phone can wrap there.
              <Fragment key={i}>
                {i > 0 ? " · " : ""}
                <span className="whitespace-nowrap">{part}</span>
              </Fragment>
            ))}
        </p>
        {night.judged ? (
          <div className="mt-4 flex flex-col items-center gap-2">
            <p className="neon-pink font-neon text-[clamp(1.6rem,5vw,2.25rem)] leading-none tracking-[0.04em]">
              Judged night
            </p>
            <p className="max-w-md text-sm leading-relaxed text-bone">
              {night.resultsPublished
                ? "The judges have decided. Results below."
                : "Judges only, no online votes. Results after the night."}
            </p>
          </div>
        ) : !night.opensAt || !night.closesAt ? (
          <p className="mt-4 max-w-md text-sm leading-relaxed text-bone">Voting times for {night.label} are coming soon.</p>
        ) : night.state === "upcoming" ? (
          <div className="mt-4">
            <NeonCountdown
              target={night.opensAt}
              serverNow={now}
              label={`Voting opens ${denverWhen(night.opensAt)}`}
              doneLabel="Voting is open. Refresh to vote"
            />
          </div>
        ) : night.state === "voting" ? (
          <div className="mt-4">
            <NeonCountdown
              target={night.closesAt}
              serverNow={now}
              label="Voting is live · closes in"
              doneLabel="Voting has closed"
            />
          </div>
        ) : (
          <div className="mt-4 flex flex-col items-center gap-2">
            <p className="neon-pink font-neon text-[clamp(1.6rem,5vw,2.25rem)] leading-none tracking-[0.04em]">
              Voting closed
            </p>
            <p className="max-w-md text-sm leading-relaxed text-bone">
              Closed {denverWhen(night.closesAt)}.
              {night.ranked && settings.tally_visibility !== "hidden" ? " Final places below." : ""}
            </p>
          </div>
        )}
      </div>
      <div className="mt-8">
        <SeasonBoard djs={djs} night={night} standings={standings} settings={settings} now={now} />
      </div>
    </div>
  );
}

/** "Friday, Nov 6, 12 PM" in Denver. */
function denverWhen(iso: string): string {
  return new Date(iso)
    .toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "long",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(":00", "");
}

/** "Fri 12 PM" this week, "Wed, Nov 11, 8 PM" further out. */
function denverShortWhen(iso: string, now: number): string {
  const ms = Date.parse(iso);
  const soon = ms - now < 6 * 24 * 3600_000;
  return new Date(ms)
    .toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      ...(soon ? {} : { month: "short", day: "numeric" }),
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(":00", "")
    .replace(/^(\w{3}),? /, soon ? "$1 " : "$1, ");
}

/**
 * Season 1's winner, for the gold pill at the top. Season 1 is over, so the
 * answer is remembered for a day instead of re-running the whole Season 1
 * bracket (a dozen database reads) on every visit to the front page.
 */
const seasonOneChampion = unstable_cache(
  async (): Promise<string | null> => {
    const final = await finalRemix().catch(() => null);
    return final?.winnerId ? (final.field.find((f) => f.id === final.winnerId)?.stageName ?? null) : null;
  },
  ["season-one-champion"],
  { revalidate: 86_400 },
);
