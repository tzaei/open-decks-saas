import type { Metadata } from "next";
import Link from "next/link";
import { djPhoto } from "@/lib/dj-photo";
import { DjPhotoGallery } from "@/components/DjPhotoGallery";
import { galleryFor } from "@/lib/dj-photos";
import { djStanding } from "@/lib/dj-standing";
import { fixtureFor } from "@/lib/knockout-data";
import { roundThree } from "@/lib/round-three-data";
import { semiFinal, semiStanding } from "@/lib/semi-final-data";
import { fiveJudgeNightsFor, SCORING_EXPLAINER, type FiveJudgeNight } from "@/lib/five-judge-scores";
import { finalRemix, laterStanding, quarterFinal, roundOf16 } from "@/lib/later-rounds-data";
import { notFound } from "next/navigation";

import { MediaEmbed } from "@/components/MediaEmbed";
import { SharePoster } from "@/components/SharePoster";
import { SeasonTwoProfile } from "@/components/SeasonTwoProfile";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { VoteProvider } from "@/components/VoteProvider";
import { VotingCountdown } from "@/components/VotingCountdown";
import { BonusBadge } from "@/components/BonusBadge";
import { activeBonus } from "@/lib/week-config";
import { nextVotingOpen, votingIsLive } from "@/lib/voting-live";
import { cohortPlaces } from "@/lib/cohort-rank";
import { challengerLine } from "@/lib/s2-challengers";
import { loadPublicChallengers } from "@/lib/s2-challengers-data";
import { dayLabel, denverDay, placeOnNight } from "@/lib/nights";
import { loadSeasonNights } from "@/lib/nights-data";
import { requestNow } from "@/lib/request-now";
import { scoreRows } from "@/lib/round-scores";
import { playedNight as playedNightOf } from "@/lib/played-night";
import {
  getDjBySlug,
  getDjMedia,
  getSettings,
  getStandings,
  getUpcomingEvents,
  getPublishedScore,
} from "@/lib/data";
import { denverNightOf, formatNightLong } from "@/lib/dates";
import { canonicalSocial, type SocialPlatform } from "@/lib/socials";

type Props = { params: Promise<{ slug: string }> };

// Deliberately NOT prerendered, and there is no `generateStaticParams` here.
//
// Competitors are drawn from the hat during the show, so a name that did not
// exist at build time is exactly the name someone shares five minutes later.
// Next then tried to statically generate that slug on first request, and every
// read on this page goes through the cookie-aware Supabase client — reading
// cookies while prerendering throws DYNAMIC_SERVER_USAGE, so the freshly drawn
// DJ's page 500'd for everyone while the older, build-time slugs kept working.
//
// Rendering per request is also just correct for what this page shows: live
// standings, a running 72-hour countdown, and whether you have already voted.
// None of that can be baked at build time.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const dj = await getDjBySlug(slug);
  if (!dj) return { title: "DJ not found" };

  const description =
    dj.bio_short ??
    `${dj.stage_name} is competing for Best DJ in Denver at OPEN DECKS. Vote once a day.`;

  return {
    title: dj.stage_name,
    description,
    openGraph: {
      title: `${dj.stage_name} · OPEN DECKS`,
      description,
      type: "profile",
    },
  };
}

export default async function DjProfilePage({ params }: Props) {
  const { slug } = await params;

  const [dj, settings, allStandings, upcoming] = await Promise.all([
    getDjBySlug(slug),
    getSettings(),
    getStandings(),
    // Deliberately unbounded here, then filtered below — the next three
    // events are all OPEN DECKS nights this DJ can no longer be drawn for,
    // and slicing first would leave nothing to show.
    getUpcomingEvents(),
  ]);

  if (!dj) notFound();

  // Season 2 and later: only what the new page shows, fetched at once. The
  // Season 1 bracket lookups below cost a database round trip each and a
  // Season 2 page never uses them.
  if ((dj.season ?? 1) >= 2) {
    const season = dj.season ?? 2;
    const [media, now, gallery, bracket] = await Promise.all([
      getDjMedia(dj.id),
      requestNow(),
      galleryFor(dj.id),
      loadPublicChallengers(season),
    ]);
    const seasonStandings = allStandings.filter((s) => ((s as { season?: number | null }).season ?? 1) === season);
    const { photos, posterPhotos } = photoSets(dj, gallery);
    // Their place is on their own (most recent) night, never across the season.
    const { nights } = await loadSeasonNights(season, now, { standings: seasonStandings, typeNames: null });
    const onNight = placeOnNight(nights, dj.id);
    return (
      <SeasonTwoProfile
        dj={dj}
        settings={settings}
        standing={seasonStandings.find((s) => s.id === dj.id)}
        place={
          onNight
            ? { rank: onNight.rank, of: onNight.of, night: onNight.night.label, nights: nights.length }
            : null
        }
        judged={
          onNight?.night.judged
            ? { night: onNight.night.label, result: onNight.night.results.get(dj.id) ?? null }
            : null
        }
        knockout={bracket ? challengerLine(bracket, dj.id, (iso) => dayLabel(denverDay(iso))) : null}
        media={media}
        photos={photos}
        posterPhotos={posterPhotos}
        now={now}
      />
    );
  }

  // Their own season's board only. Ranks, places, "voting is live" and the
  // weekly bonus are all per season (a vote belongs to its DJ's season), so a
  // Season 1 page must not read Season 2's windows, nor the other way round.
  const djSeason = dj.season ?? 1;
  const standings = allStandings.filter(
    (s) => ((s as { season?: number | null }).season ?? 1) === djSeason,
  );

  const media = await getDjMedia(dj.id);
  const now = await requestNow();
  // Their week is on the board but has not started collecting votes yet.
  const pending = Boolean(
    standings.find((s) => s.id === dj.id)?.voting_opens_at &&
      new Date(
        standings.find((s) => s.id === dj.id)!.voting_opens_at!,
      ).getTime() > now,
  );
  const standing = standings.find((s) => s.id === dj.id);
  const place = cohortPlaces(standings).get(dj.id);

  /*
   * Which challenger night is theirs.
   *
   * Top five of their own week play the first, sixth through tenth the second,
   * and everyone below that plays neither and is seeded straight into the
   * bracket. Derived from the placing already computed above, so the profile
   * and the emails cannot disagree about which Wednesday somebody is on.
   */
  const challengerGroup: 1 | 2 | null =
    place && place.closed
      ? place.rank <= 5
        ? 1
        : place.rank <= 10
          ? 2
          : null
      : null;

  /*
   * Their judged night, if they have one.
   *
   * Fetched even before the night happens so the table can be shown empty. A
   * competitor on a challenger night should be able to see what they are about
   * to be scored on; an absent table reads as an oversight, and a table full of
   * dashes reads as a night that has not been played yet, which is the truth.
   *
   * Published rows only — the view enforces that, so an unpublished score
   * cannot reach a profile even by accident.
   */
  const judged =
    challengerGroup === null
      ? null
      : await getPublishedScore(dj.id);

  /** 1 or 2 for the two challenger nights, null for anything else. */
  const challengerNight = (event: { label: string }): 1 | 2 | null => {
    const m = /^Challenger Week ([12])$/.exec(event.label.trim());
    return m ? (Number(m[1]) as 1 | 2) : null;
  };

  // The night they were actually drawn. See `playedNight` — it reads
  // `entered_at`, because `voting_opens_at` is now the week's Friday and
  // formatting it printed "played Friday 14 August" for a Wednesday set.
  const playedNight = playedNightOf(dj, standing);

  // Nights this competitor could still appear on.
  //
  // A name only comes out of the hat once. Once someone has had their OPEN
  // DECKS night, the remaining lottery nights are for people still in the hat
  // and listing them here promised something that cannot happen. What is
  // genuinely ahead of them is the rest of the season — challenger nights, the
  // knockouts, the final — which they reach on votes rather than on a draw.
  const nights = (playedNight
    ? upcoming.filter((event) => event.kind !== "lottery")
    : upcoming
  ).slice(0, 3);

  const { state: bonus } = await activeBonus(standings);

  // The night, not the minute.
  //
  // Formatting `voting_opens_at` printed "Thu, Aug 6 · 1:51 AM" for a
  // competitor drawn after midnight — technically the moment their name came
  // out, and a completely wrong answer to "which night did they play". The
  // night date is already the thing every other rule here runs on.
  //
  // Built at noon UTC and read back in UTC so the calendar date cannot slip a
  // day in either direction on the way through a timezone.
  const nightPlayed = playedNight
    ? new Date(`${playedNight}T12:00:00Z`).toLocaleDateString("en-US", {
        timeZone: "UTC",
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    : null;

  const socials = Object.entries(dj.socials ?? {});

  /*
   * Every photograph we hold of them, newest first, then their own upload.
   *
   * This used to be exactly two slots — the venue's shot and the DJ's own —
   * which was true when the venue took one picture of each competitor. It
   * shoots them again every round now, and a second portrait arriving used to
   * push the first one off the profile entirely: the picture changed, and the
   * night it came from was gone. The gallery is additive, so the profile
   * shows all of it and the newest one leads.
   */
  // Withdrawn, or on a bill they did not turn up for. Either draws the page
  // back rather than removing it.
  const outOfPlay = await djStanding(dj.id);

  // Their own knockout match, if they are still in it. Null once somebody is
  // out, and null for anybody the bracket never included.
  const [fixture, round3, semi, r16, qf, final] = await Promise.all([fixtureFor(dj.id), roundThree(), semiFinal(), roundOf16(), quarterFinal(), finalRemix()]);
  const r16Where = laterStanding(r16, dj.id);
  // October 21, from published results only: top six through, the rest out.
  const qfWhere: "final" | "out" | null = qf?.finalistIds.includes(dj.id)
    ? "final"
    : qf?.points?.results[dj.id]?.advanced === false
      ? "out"
      : null;
  // October 28, published only: the winner, or one of the six who played it.
  const finalWhere: "won" | "played" | null =
    final?.winnerId === dj.id ? "won" : final?.winnerId && final.results[dj.id] ? "played" : null;
  const r16Match = r16?.matches.find((m) => m.top.id === dj.id || m.bottom.id === dj.id);
  const r16Opponent = r16Match ? (r16Match.top.id === dj.id ? r16Match.bottom : r16Match.top) : null;
  const semiWhere = semiStanding(semi, dj.id);
  const fiveJudgeNights = await fiveJudgeNightsFor(dj.id);


  /*
   * Where Round Three puts them, off the same draw the front page shows.
   *
   * A bye skips the night entirely; everybody else has one named opponent.
   * Read from the draw rather than written here, so the profile and the
   * bracket cannot tell a competitor two different things.
   */
  const r3Bye = round3?.byes.some((b) => b.id === dj.id) ?? false;
  const r3Match = round3?.matches.find((m) => m.top.id === dj.id || m.bottom.id === dj.id);
  const r3Opponent = r3Match ? (r3Match.top.id === dj.id ? r3Match.bottom : r3Match.top) : null;
  // Their published Round Three result, once there is one. Gated on publish
  // like everything else, so the profile never gets ahead of the board.
  const r3Result = r3Match ? round3?.results[dj.id] : undefined;
  const r3Through = r3Result?.advanced === true || r3Result?.saved === true;
  const r3Out = r3Result?.advanced === false && !r3Result?.saved;

  /*
   * The two knockout nights are one round, not two.
   *
   * So the night a competitor is not on is the other half of their own round,
   * never something they could reach by winning. Labelling it "if they go
   * through" told everybody they were a round behind where they are.
   */
  const KNOCKOUT_NIGHTS = ["Knockout Round One", "Knockout Round Two"];

  const gallery = await galleryFor(dj.id);
  const { photos, posterPhotos } = photoSets(dj, gallery);

  // Season 2 and later: the new centered page. Season 1 keeps its archive.
  if ((dj.season ?? 1) >= 2) {
    const season = dj.season ?? 2;
    const { nights } = await loadSeasonNights(season, now, {
      standings: standings.filter((s) => (s as { season?: number }).season === season),
      typeNames: null,
    });
    const onNight = placeOnNight(nights, dj.id);
    return (
      <SeasonTwoProfile
        dj={dj}
        settings={settings}
        standing={standing}
        place={
          onNight
            ? { rank: onNight.rank, of: onNight.of, night: onNight.night.label, nights: nights.length }
            : null
        }
        judged={
          onNight?.night.judged
            ? { night: onNight.night.label, result: onNight.night.results.get(dj.id) ?? null }
            : null
        }
        media={media}
        photos={photos}
        posterPhotos={posterPhotos}
        now={now}
      />
    );
  }

  return (
    <VoteProvider
      votingOpen={votingIsLive(settings, standings)}
      votingOpensAt={nextVotingOpen(standings)}
      turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    >
      <SiteHeader />

      <main id="main" className="flex-1">
        <article className="mx-auto w-full max-w-6xl px-5 py-10 sm:py-14">
          {/* The line-up, not the running order. "All DJs" pointing at the
              home page's vote section sent people to a ranked list of whoever
              is currently live, which is a different thing from every
              competitor and reads as the link having missed. */}
          <Link
            href="/djs"
            className="font-mono text-[0.7rem] uppercase tracking-[0.18em] text-bone-dim transition-colors hover:text-gold"
          >
            ← All DJs
          </Link>

          {/*
            Said once, at the top, before anything else on the page.

            Everything below is a record of a competitor who was in this: their
            photographs, their set, their score. Without a line saying otherwise
            the page reads as current, and somebody arriving from a poster would
            turn up expecting to see them play. The page is drawn back rather
            than taken down — the work still happened.
          */}
          {outOfPlay.out && (
            <p className="mt-6 flex justify-center">
              <span className="inline-flex items-center gap-2.5 rounded-full border border-bone/25 bg-smoke px-5 py-2 font-mono text-[0.6rem] font-bold uppercase tracking-[0.16em] text-bone-dim">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-bone-dim"
                />
                {outOfPlay.note}
              </span>
            </p>
          )}

          {/* Two columns that both carry weight.
              The photo is 4:5 and 340px wide, so it runs about 425px tall. A
              competitor with no bio, no socials and no mixes — which is most of
              them on the night they are drawn — left the right-hand column
              ending at the vote button with a third of the screen empty beside
              a portrait. The facts panel fills it with the things the page was
              missing anyway: which night they played, how long is left, and
              where they stand. The photo sticks on desktop so it stays with you
              while the rest scrolls. */}
          {/* Desaturated and dimmed, not hidden. The whole page keeps working
              — links, mixes, their score — it simply stops looking live. */}
          <header
            className={`mt-8 grid gap-8 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-12 ${
              outOfPlay.out ? "opacity-70 grayscale" : ""
            }`}
          >
            <div className="group/photo lg:sticky lg:top-24">
              <DjPhotoGallery
                alt={`${dj.stage_name} playing at The Warehouse`}
                photos={photos}
              />
            </div>

            <div className="flex flex-col">
              {/* Their place on their own night, in the right tense.
                  This read "Currently #1" against a global rank: wrong on both
                  counts once a night has ended. "Currently" is a claim about
                  a contest still running, and the global rank ranked them
                  against competitors from other weeks who never shared a clock
                  with them. See `cohortPlaces`. */}
              {place && settings.tally_visibility !== "hidden" && (
                <p className={`label-mono ${place.closed ? "text-gold" : "text-acid"}`}>
                  {place.closed
                    ? `Week ${place.week} final · #${place.rank} of ${place.field}`
                    : `Currently #${place.rank} of ${place.field}`}
                  {(place.closed ||
                    settings.tally_visibility === "public" ||
                    settings.tally_visibility === "final") &&
                    place.votes !== null &&
                    ` · ${place.votes.toLocaleString()} votes`}
                </p>
              )}

              {/* Name and bonus on one line — the badge is a fact about this
                  competitor, not an announcement that needs its own row. It
                  wraps underneath on a narrow screen rather than squeezing. */}
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-3">
                <h1 className="text-[length:var(--text-display)] text-haze glow-haze">
                  {dj.stage_name}
                </h1>
                {bonus.active && bonus.holderId === dj.id && (
                  <BonusBadge
                    amount={bonus.amount}
                    label={bonus.label}
                    settled={bonus.settled}
                    size="md"
                  />
                )}
              </div>

              <p className="mt-3 font-mono text-[0.7rem] uppercase tracking-[0.18em] text-bone-dim">
                {dj.city}
                {dj.genres.length > 0 && ` · ${dj.genres.join(" / ")}`}
              </p>

              {/* Falls back, like the card and the modal already did.
                  Nobody has a `bio_long` — the sign-up form only ever asked for
                  the short one — so rendering that field alone meant every
                  profile on the site showed no bio at all, while the same text
                  sat visible on the card that linked to it. */}
              {(dj.bio_long ?? dj.bio_short) && (
                <p className="mt-6 max-w-prose text-base leading-relaxed text-bone-dim">
                  {dj.bio_long ?? dj.bio_short}
                </p>
              )}

              {/* The vote control is gone with the voting.
                  It rendered "Voting closed" on every profile in the
                  competition — a grey badge saying no to a question nobody is
                  asking any more. The result now lives in the strip below,
                  where it reads as a result rather than as a refusal. */}

              {socials.length > 0 && (
                <ul className="mt-6 flex flex-wrap gap-3">
                  {socials.map(([platform, handle]) => (
                    <li key={platform}>
                      <a
                        href={socialUrl(platform, handle)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block rounded-full border border-smoke-2 px-4 py-2 font-mono text-[0.65rem] uppercase tracking-[0.16em] text-bone-dim transition-colors hover:border-gold hover:text-gold"
                      >
                        {platform} ↗
                      </a>
                    </li>
                  ))}
                </ul>
              )}

              {/* The three facts a visitor is actually here for, and which the
                  page never showed: the countdown was on the board and nowhere
                  else, so anyone arriving on a shared link had no idea their
                  vote had a deadline. */}
              {standing && (
                <dl className="mt-8 grid gap-px overflow-hidden rounded-xl border border-smoke-2 bg-smoke-2 sm:grid-cols-3">
                  {nightPlayed && (
                    <div className="bg-smoke px-4 py-3.5">
                      <dt className="font-mono text-[0.55rem] uppercase tracking-[0.16em] text-bone-dim">
                        Played
                      </dt>
                      <dd className="mt-1 font-mono text-[0.72rem] uppercase tracking-[0.12em] text-gold">
                        {nightPlayed}
                      </dd>
                    </div>
                  )}
                  {/* "Voting closes" on a week that shut a fortnight ago read
                      as a live deadline. Once it is over the useful fact is
                      the result, which is what the strip now carries. */}
                  <div className="bg-smoke px-4 py-3.5">
                    <dt className="font-mono text-[0.55rem] uppercase tracking-[0.16em] text-bone-dim">
                      {place?.closed ? "Final count" : "Voting closes"}
                    </dt>
                    <dd className="mt-1 font-mono text-[0.72rem] uppercase tracking-[0.12em] text-bone">
                      {place?.closed
                        ? `${place.votes?.toLocaleString() ?? "—"} votes`
                        : standing.voting_closes_at
                          ? formatNightLong(standing.voting_closes_at)
                          : "Not set"}
                    </dd>
                  </div>
                  {/* Before the window opens this said "107h left", which is
                      a countdown on a vote nobody can cast yet, and after it
                      shuts it counted down to a moment in the past. It only
                      has something to say while the window is actually
                      running. */}
                  {!place?.closed && (
                    <div className="bg-smoke px-4 py-3.5">
                      <dt className="font-mono text-[0.55rem] uppercase tracking-[0.16em] text-bone-dim">
                        {pending ? "Voting opens" : "Time left"}
                      </dt>
                      <dd className="mt-1">
                        {pending ? (
                          <span className="font-mono text-[0.72rem] uppercase tracking-[0.12em] text-gold">
                            {formatNightLong(standing.voting_opens_at!)}
                          </span>
                        ) : (
                          <VotingCountdown
                            closesAt={standing.voting_closes_at ?? null}
                            compact
                          />
                        )}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          </header>

          {media.length > 0 && (
            <section className="mt-16">
              <h2 className="text-center text-[length:var(--text-title)]">Listen</h2>
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                {media.map((item) => (
                  <MediaEmbed key={item.id} item={item} />
                ))}
              </div>
            </section>
          )}

          {challengerGroup !== null && (
            <section className="mx-auto w-full max-w-3xl px-5 py-10">
              <p className="label-mono text-center text-gold">
                {judged ? judged.eventLabel : `Challenger Week ${challengerGroup}`}
              </p>
              <h2 className="mt-2 text-center text-[length:var(--text-title)]">
                Judges and crowd
              </h2>
              <p className="mx-auto mt-3 max-w-[60ch] text-center text-sm leading-relaxed text-bone-dim">
                {judged && !judged.eventLabel.startsWith("Challenger")
                  ? "Three judges and a crowd mark scored the set."
                  : judged
                  ? "Three judges scored the set, and every guest counted at the door is worth two points on top."
                  : "Nothing is scored until the night is played. Three judges score the set on performance, energy, creativity and putting on a show, and every guest who gives your name at the door is worth two points on top."}
              </p>

              <dl className="mx-auto mt-6 max-w-sm divide-y divide-smoke-2 overflow-hidden rounded-xl border border-smoke-2 bg-smoke">
                {scoreRows(judged)
                  // The door only ever counted on the challenger nights.
                  .filter((row) => judged?.eventLabel.startsWith("Challenger") || row.label !== "Total door points")
                  .map((row) => (
                  <div
                    key={row.label}
                    className="flex items-baseline justify-between gap-4 px-4 py-3"
                  >
                    <dt
                      className={`font-mono text-[0.6rem] uppercase tracking-[0.16em] ${
                        row.strong ? "text-gold" : "text-bone-dim"
                      }`}
                    >
                      {row.label}
                    </dt>
                    <dd
                      className={`font-mono tabular-nums ${
                        row.strong
                          ? "text-[1.05rem] font-bold text-gold"
                          : "text-sm text-bone"
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {fiveJudgeNights.length > 0 && (
            <section className="mx-auto w-full max-w-5xl px-5 py-10">
              <p className="label-mono text-center text-gold">The knockouts · from October 7</p>
              <h2 className="mt-2 text-center text-[length:var(--text-title)]">How they were scored</h2>
              <p className="mx-auto mt-3 max-w-[62ch] text-center text-sm leading-relaxed text-bone-dim">
                {SCORING_EXPLAINER}
              </p>
              {/* One card per night. Never one alone on a row: up to three sit
                  side by side, and four go two and two. */}
              <div
                className={`mx-auto mt-6 grid gap-4 ${
                  fiveJudgeNights.length === 1
                    ? "max-w-sm"
                    : fiveJudgeNights.length === 2 || fiveJudgeNights.length === 4
                      ? "max-w-2xl sm:grid-cols-2"
                      : "max-w-5xl sm:grid-cols-3"
                }`}
              >
                {fiveJudgeNights.map((n) => (
                  <NightCard key={n.label} night={n} />
                ))}
              </div>
            </section>
          )}

          {nights.length > 0 && (
            <section className="mt-16">
              <h2 className="text-center text-[length:var(--text-title)]">
                Coming up at The Warehouse
              </h2>
              {/* This is the venue's calendar, not this competitor's diary.
                  Sitting on a DJ's own page under a bare list of dates it read
                  as "here is where they are playing next", when the only night
                  they are on is the one they were already drawn for. Every
                  other line-up comes out of the hat on the night itself. */}
              {/* Their own fixture leads, because that is what somebody opens
                  this page to find out. The generic line about the hat is what
                  is left for a competitor with no match to name. */}
              <p className="mx-auto mt-3 max-w-[72ch] text-center text-sm leading-relaxed text-bone-dim">
                {/*
                  In the tense the bracket is in. Before their match this is a
                  fixture; after it, the same sentence in the future tense told
                  anybody opening the page that a match already played was still
                  to come. Read from the published result, so a profile never
                  announces a result before the board does.
                */}
                {fixture && fixture.status === "upcoming" ? (
                  <>
                    {dj.stage_name} plays{" "}
                    <span className="text-bone">{fixture.on}</span>, head to head
                    against{" "}
                    <Link
                      href={`/djs/${fixture.opponent.slug}`}
                      className="text-bone underline underline-offset-4 hover:text-gold"
                    >
                      {fixture.opponent.stageName}
                    </Link>
                    . Ten minutes each, and the winner goes through to the next
                    round.
                  </>
                ) : fixture && (fixture.status === "through" || fixture.status === "saved") ? (
                  <>
                    {fixture.status === "through" ? (
                      <>
                        {dj.stage_name} won their match on {fixture.on} and is
                        through to{" "}
                      </>
                    ) : (
                      <>
                        {dj.stage_name} was saved on {fixture.on} after a
                        survivor set, and is through to{" "}
                      </>
                    )}
                    {r3Bye ? (
                      <>
                        the next round with a <span className="text-bone">bye</span>.
                        They finished top three across the first two knockout
                        nights, so they skip{" "}
                        Knockout Round Three on {round3?.label ?? "September 30"}.{" "}
                        <SemiLine
                          r16={r16Where}
                          r16Opponent={r16Opponent?.stageName ?? null}
                          r16Next={r16?.nextOn ?? null}
                          qf={qfWhere}
                          final={finalWhere}
                          where={semiWhere}
                          on={round3?.nextOn ?? "the following Wednesday"}
                          finalOn={semi?.nextOn ?? "the next Wednesday"}
                        />
                      </>
                    ) : r3Opponent && r3Through ? (
                      <>
                        <span className="text-bone">Knockout Round Three</span>, then
                        {r3Result?.saved ? " was saved after a survivor set" : " won that too"}{" "}
                        against{" "}
                        <Link
                          href={`/djs/${r3Opponent.slug}`}
                          className="text-bone underline underline-offset-4 hover:text-gold"
                        >
                          {r3Opponent.stageName}
                        </Link>
                        .{" "}
                        <SemiLine
                          r16={r16Where}
                          r16Opponent={r16Opponent?.stageName ?? null}
                          r16Next={r16?.nextOn ?? null}
                          qf={qfWhere}
                          final={finalWhere}
                          where={semiWhere}
                          on={round3?.nextOn ?? "the following Wednesday"}
                          finalOn={semi?.nextOn ?? "the next Wednesday"}
                        />
                      </>
                    ) : r3Opponent && r3Out ? (
                      <>
                        <span className="text-bone">Knockout Round Three</span>, where
                        their run ended on {round3?.label}, against{" "}
                        <Link
                          href={`/djs/${r3Opponent.slug}`}
                          className="text-bone underline underline-offset-4 hover:text-gold"
                        >
                          {r3Opponent.stageName}
                        </Link>
                        .
                      </>
                    ) : r3Opponent ? (
                      <>
                        <span className="text-bone">Knockout Round Three</span> on{" "}
                        <span className="text-bone">{round3?.label}</span>, head to
                        head against{" "}
                        <Link
                          href={`/djs/${r3Opponent.slug}`}
                          className="text-bone underline underline-offset-4 hover:text-gold"
                        >
                          {r3Opponent.stageName}
                        </Link>
                        . DJs are asked to arrive by 7:30.
                      </>
                    ) : (
                      <>
                        <span className="text-bone">{fixture.next?.label ?? "the next round"}</span>
                        {fixture.next ? (
                          <>
                            {" "}on <span className="text-bone">{fixture.next.on}</span>.
                          </>
                        ) : (
                          "."
                        )}
                      </>
                    )}
                  </>
                ) : fixture && fixture.status === "out" ? (
                  <>
                    {dj.stage_name}&rsquo;s run ended in the knockouts on{" "}
                    {fixture.on}, against{" "}
                    <Link
                      href={`/djs/${fixture.opponent.slug}`}
                      className="text-bone underline underline-offset-4 hover:text-gold"
                    >
                      {fixture.opponent.stageName}
                    </Link>
                    . The rest of the season plays out at The Warehouse every
                    Wednesday.
                  </>
                ) : playedNight ? (
                  `${dj.stage_name} has had their OPEN DECKS night, so they can't be drawn again. What's ahead is the rest of the season, and who plays these is decided by the standings, not the hat.`
                ) : (
                  "Line-ups are drawn from the hat in the room on the night, so nobody is booked in advance."
                )}
              </p>
              <ul className="mt-6 divide-y divide-smoke-2 border-y border-smoke-2">
                {nights.map((event) => (
                  <li
                    key={event.id}
                    className="flex flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:justify-between"
                  >
                    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-bone">{event.label}</span>
                      {event.kind === "showdown" && qfWhere === "final" ? (
                        <span className="rounded-full border border-gold/60 bg-gold/[0.12] px-2 py-0.5 font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-gold">
                          {dj.stage_name} plays this night
                        </span>
                      ) : event.kind === "showdown" && (qf?.finalistIds.length ?? 0) > 0 ? (
                        <span className="rounded-full border border-bone/20 px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-bone-dim">
                          Not playing
                        </span>
                      ) : playedNight === denverNightOf(event.starts_at) ? (
                        <span className="rounded-full border border-gold/45 bg-gold/[0.08] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-gold">
                          {dj.stage_name} plays this night
                        </span>
                      ) : challengerGroup !== null &&
                        challengerNight(event) === challengerGroup ? (
                        <span className="rounded-full border border-haze/50 bg-haze/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-haze">
                          {dj.stage_name} plays this night
                        </span>
                      ) : r3Bye && event.label === "Knockout Round Three" ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          Bye · not playing
                        </span>
                      ) : r3Bye && event.label === "Knockout Round Four" ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} plays this night
                        </span>
                      ) : r16Opponent && r16Where === "playing" && event.label === "Knockout Round of 16" ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} vs {r16Opponent.stageName}
                        </span>
                      ) : (r16Where === "through" || r16Where === "deferred") && event.label === "Knockout Quarter-Final" ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} plays this night
                        </span>
                      ) : r16Where !== "out" && r16Where !== "deferred" && (semiWhere === "second" || semiWhere === "final") && semi?.nextOn && event.starts_at && new Date(event.starts_at).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "long", month: "long", day: "numeric" }) === semi.nextOn ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} plays this night
                        </span>
                      ) : r3Through && event.label === "Knockout Round Four" ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} plays this night
                        </span>
                      ) : r3Opponent && event.label === "Knockout Round Three" ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} vs {r3Opponent.stageName}
                        </span>
                      ) : fixture?.next && event.label === fixture.next.label ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} plays this night
                        </span>
                      ) : fixture && event.label === fixture.nightLabel ? (
                        <span className="rounded-full border border-acid/50 bg-acid/[0.10] px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-acid">
                          {dj.stage_name} vs {fixture.opponent.stageName}
                        </span>
                      ) : challengerNight(event) ? (
                        <span className="rounded-full border border-bone/20 px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-bone-dim">
                          Not this one
                        </span>
                      ) : (
                        <span className="rounded-full border border-bone/20 px-2 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.16em] text-bone-dim">
                          {!fixture
                            ? "Set by the bracket"
                            : fixture.status === "out"
                              ? "Not playing"
                              : KNOCKOUT_NIGHTS.includes(event.label)
                                ? "The other half of the round"
                                : "If they go through"}
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-xs uppercase tracking-[0.18em] text-bone-dim">
                      {formatNightLong(event.starts_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Last, not first.
              It used to sit directly under the header, back when the thing a
              visitor could do for a competitor was vote and the poster was how
              that spread. Voting is over, and what stands between the name at
              the top and the nights at the bottom should be the competition —
              the result, the score, the Wednesdays. The share tool is a tool
              for the DJ, so it comes after the facts anyone else came for. */}
          {/* The same photographs as the gallery above, in the same order,
              so "Photo 3" in the share panel is the third one they just
              scrolled past. */}
          <SharePoster
            slug={dj.slug}
            djName={dj.stage_name}
            photos={posterPhotos}
          />
        </article>

        <SiteFooter />
      </main>
    </VoteProvider>
  );
}

/**
 * A social handle turned into a link that resolves.
 *
 * The old version trusted anything beginning with "http" and handed it
 * straight to the browser, which is how `https://instagram.comevasive303/` —
 * a missing slash, so the handle became part of the hostname — sat live on a
 * competitor's page pointing at a domain that does not exist. Stored values
 * are now re-checked on the way out as well as on the way in, so a bad row
 * never renders a dead link even before anyone repairs it.
 */
function socialUrl(platform: string, handle: string): string {
  const known = ["instagram", "soundcloud", "youtube", "twitch", "tiktok", "spotify"];
  const key = platform.toLowerCase();
  const canonical = canonicalSocial(
    (known.includes(key) ? key : "website") as SocialPlatform,
    handle,
  );
  return canonical ?? handle;
}

/**
 * One sentence on where a competitor stands in the Semi-Final, from published
 * results only.
 */
function SemiLine({
  where,
  on,
  finalOn,
  r16,
  r16Opponent,
  r16Next,
  qf,
  final,
}: {
  where: "playing" | "second" | "final" | "out" | null;
  on: string;
  /** The next night after October 7. */
  finalOn: string;
  r16: "playing" | "through" | "out" | "deferred" | null;
  r16Opponent: string | null;
  r16Next: string | null;
  qf?: "final" | "out" | null;
  final?: "won" | "played" | null;
}) {
  if (qf && (r16 === "through" || r16 === "deferred")) {
    const before =
      r16 === "deferred" ? (
        <>They came through on {on} and were excused for a prior booking on {finalOn}.</>
      ) : where === "out" ? (
        <>Their match on {on} did not go their way, but they were brought back on {finalOn} and won.</>
      ) : (
        <>They came through on {on}, then again on {finalOn}.</>
      );
    return qf === "final" && final === "won" ? (
      <>
        {before} They finished in the top six on {r16Next ?? "the points night"}, then{" "}
        <span className="text-bone">won the Final Remix on Wednesday, October 28</span>. Best
        DJ in Denver.
      </>
    ) : qf === "final" && final === "played" ? (
      <>
        {before} They finished in the top six on {r16Next ?? "the points night"} and played{" "}
        <span className="text-bone">the Final Remix on Wednesday, October 28</span>, one of the
        last six.
      </>
    ) : qf === "final" ? (
      <>
        {before} They finished in the top six on {r16Next ?? "the points night"} and play{" "}
        <span className="text-bone">the Final Remix on Wednesday, October 28</span>.
      </>
    ) : (
      <>
        {before} Their run ended on the points night on {r16Next ?? "October 21"}.
      </>
    );
  }
  if (where === "out") return <>Their run ended in the knockouts on {on}.</>;
  if (where === "second" || where === "final") {
    if (r16 === "through") {
      return (
        <>
          They came through on {on}, then again on {finalOn}, and play next on{" "}
          <span className="text-bone">{r16Next ?? "the following Wednesday"}</span>.
        </>
      );
    }
    if (r16 === "deferred") {
      return (
        <>
          They came through on {on}. They were excused for a prior booking on{" "}
          {finalOn}, and play the points night on{" "}
          <span className="text-bone">{r16Next ?? "the following Wednesday"}</span> with
          everybody else.
        </>
      );
    }
    if (r16 === "out") {
      return <>They came through on {on}. Their run ended in the Round of 16 on {finalOn}.</>;
    }
    return (
      <>
        They came through on {on} and play the Round of 16 on{" "}
        <span className="text-bone">{finalOn}</span>
        {r16Opponent ? <>, head to head against <span className="text-bone">{r16Opponent}</span></> : null}.
        DJs are asked to arrive by 7:30.
      </>
    );
  }
  return (
    <>
      Next up is <span className="text-bone">the knockout on {on}</span>.
    </>
  );
}

/** One five-judge night: each judge out of 30, and the total. */
function NightCard({ night }: { night: FiveJudgeNight }) {
  const rows = [
    ...night.judges
      .map((j, i) => ({ label: `Judge ${i + 1}`, value: j }))
      .filter((r) => r.value !== null)
      .map((r) => ({ label: r.label, value: `${r.value} / 30`, strong: false })),
    { label: "Total", value: `${night.total} / ${night.outOf}`, strong: true },
  ];
  // October 21 was ranked on points, not won or lost against somebody.
  const points = night.label === "Knockout Quarter-Final";
  // One winner out of six, and the other five are finalists, not losers.
  const isFinal = night.label === "The Final Remix";
  const outcome =
    isFinal
      ? night.advanced === true ? "winner · Best DJ in Denver" : night.advanced === false ? "finalist" : ""
      : night.advanced === true
      ? points ? "top six · through" : "won"
      : night.saved
        ? "saved"
        : night.advanced === false
          ? points ? "out" : "lost"
          : "";
  return (
    <div className="w-full">
      <p className="mb-2 text-center font-mono text-[0.6rem] uppercase tracking-[0.16em] text-bone-dim">
        {night.date}
        {outcome ? ` · ${outcome}` : ""}
      </p>
      <dl className="divide-y divide-smoke-2 overflow-hidden rounded-xl border border-smoke-2 bg-smoke">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 px-4 py-3">
            <dt className={`font-mono text-[0.6rem] uppercase tracking-[0.16em] ${row.strong ? "text-gold" : "text-bone-dim"}`}>
              {row.label}
            </dt>
            <dd className={`font-mono tabular-nums ${row.strong ? "text-[1.05rem] font-bold text-gold" : "text-sm text-bone"}`}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The profile's photos (chosen lead first) and the share panel's choices. */
function photoSets(dj: NonNullable<Awaited<ReturnType<typeof getDjBySlug>>>, gallery: Awaited<ReturnType<typeof galleryFor>>) {
  // Whichever one staff chose leads, then the rest newest first. `photos` is
  // already in date order, so this only lifts the chosen one out of it.
  const ordered = [
    ...gallery.photos.filter((p) => p.id === gallery.leadId),
    ...gallery.photos.filter((p) => p.id !== gallery.leadId),
  ];
  const photos = ordered.map((p) => ({
    src: `/djs/${dj.slug}/photo/p${p.id}`,
    label: p.source === "own" ? "Their own photo" : "Shot at The Warehouse",
  }));
  // Their own upload is a row in the gallery like any other, so it must not be
  // appended a second time from `photo_url` — that printed the same picture
  // twice on every profile that had one.
  if (photos.length === 0 && dj.photo_url) {
    photos.push({ src: dj.photo_url, label: "Their own photo" });
  }

  // The share panel addresses each photograph by its gallery id, so a poster
  // stays on the shot somebody picked even after a newer one takes the lead.
  const posterPhotos = ordered.length
    ? ordered.map((p) => ({
        key: `p${p.id}`,
        label: p.source === "own" ? "Their own photo" : "Shot at The Warehouse",
      }))
    : dj.photo_url
      ? [{ key: "own", label: "Their own photo" }]
      : [];
  // A competitor with neither falls back to the generated portrait, which is a
  // gallery of one and renders without controls.
  if (photos.length === 0) photos.push({ src: djPhoto(dj), label: "Portrait" });
  return { photos, posterPhotos };
}
