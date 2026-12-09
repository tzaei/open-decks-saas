import Link from "next/link";

import { Crown } from "./Crown";

import { Lasers } from "./BrandChrome";
import { DjPhotoGallery } from "./DjPhotoGallery";
import { JudgedResult } from "./JudgedResult";
import { KnockoutResultCard } from "./KnockoutResultCard";
import { MediaEmbed } from "./MediaEmbed";
import { NeonCountdown } from "./NeonCountdown";
import { SharePoster } from "./SharePoster";
import { SiteFooter, SiteHeader } from "./SiteChrome";
import { VoteButton } from "./VoteButton";
import { VoteProvider } from "./VoteProvider";
import type { NightResult } from "@/lib/nights";
import type { KnockoutProfile } from "@/lib/s2-challengers";
import { canonicalSocial, type SocialPlatform } from "@/lib/socials";
import type { DjMedia, PublicDj, Settings, Standing } from "@/lib/types";

/**
 * A Season 2 DJ's page: one centered column, built like the sign.
 *
 * Their photo in the neon ring, the name in the tube face, where they stand on
 * their own draw night in pink script ("#3 of 11 · Night 1"), one line on the vote, one button. Then their sound, their
 * photos, and the share tool. Season 1 competitors keep the archive layout.
 *
 * When their latest night is judged (a round after the draws, or the final)
 * there is no vote: no countdown, no place, no button. It says which night
 * and that it's judged, and their result, Through or Out, once published.
 */
export function SeasonTwoProfile({
  dj,
  settings,
  standing,
  place = null,
  media,
  photos,
  posterPhotos,
  now,
  judged = null,
  knockout = null,
}: {
  dj: PublicDj;
  settings: Settings;
  standing: Standing | undefined;
  /**
   * Their place on their own night (see `placeOnNight`). `rank` is null while
   * places mean nothing yet: before voting, or everyone level, so nobody
   * reads "#1 of 8" on zero votes.
   */
  place?: { rank: number | null; of: number; night: string; nights: number } | null;
  media: DjMedia[];
  photos: { src: string; label: string }[];
  posterPhotos: { key: string; label: string }[];
  now: number;
  /** Their latest night is judged: its name, and their result once published. */
  judged?: { night: string; result: NightResult | null } | null;
  /**
   * Seeded into the Knockouts: their seed, and their battle (or
   * how far they got, with the result card once published). Voting is over
   * for them, so it replaces the vote.
   */
  knockout?: KnockoutProfile | null;
}) {
  const opens = standing?.voting_opens_at ? Date.parse(standing.voting_opens_at) : NaN;
  const closes = standing?.voting_closes_at ? Date.parse(standing.voting_closes_at) : NaN;
  const closed = Number.isFinite(closes) && closes <= now;
  const pending = !closed && Number.isFinite(opens) && opens > now;
  const live = !closed && !pending && Number.isFinite(opens);
  const showRank = !knockout && !judged && place?.rank != null && (live || closed) && settings.tally_visibility !== "hidden";
  // "Night 2" beside the clock once there is more than one night to tell apart.
  const nightWord = place && place.nights > 1 ? `${place.night} · ` : "";
  const status = closed ? `${place && place.nights > 1 ? `${place.night} · ` : ""}Voting closed` : null;

  const socials = Object.entries(dj.socials ?? {});
  const lead = photos[0]?.src;

  return (
    <VoteProvider votingOpen={settings.voting_open} turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}>
      <div className="s2 flex flex-1 flex-col">
        <SiteHeader />
        <main id="main" className="flex-1">
          <section className="relative isolate overflow-hidden px-6 pb-14 pt-8 text-center sm:px-12">
            <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
            <Lasers />

            <Link
              href="/#vote"
              className="inline-flex min-h-11 items-center font-mono text-[0.68rem] uppercase tracking-[0.18em] text-bone-dim transition-colors hover:text-white"
            >
              ← Season 2 lineup
            </Link>

            <div className="mt-6 flex justify-center">
              <div className="neon-ring relative aspect-square w-[min(68vw,18rem)] overflow-hidden rounded-full p-1.5">
                {lead && (
                  // A plain img: the gallery routes are already sized, and the
                  // ring crops it to a circle.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={lead} alt={`${dj.stage_name}`} className="h-full w-full rounded-full object-cover" />
                )}
              </div>
            </div>

            {knockout ? (
              <p className="neon-pink mt-6 -rotate-3 font-script text-[clamp(2rem,7vw,2.75rem)] leading-none">
                Seed #{knockout.seed} · Knockouts
              </p>
            ) : showRank && place ? (
              <>
                {place.rank === 1 && <Crown width={56} className="mx-auto mt-6 -mb-3" />}
                <p className="neon-pink mt-6 -rotate-3 font-script text-[clamp(2rem,7vw,2.75rem)] leading-none">
                  #{place.rank} of {place.of} · {place.night}
                </p>
              </>
            ) : null}
            {/* The total stays private while votes come in; it's shown once
                their voting has closed. */}
            {!judged && closed && standing?.final_votes != null ? (
              <p className="mt-3 font-mono text-[0.75rem] font-bold uppercase tracking-[0.16em] text-bone">
                {standing.final_votes.toLocaleString()} {standing.final_votes === 1 ? "vote" : "votes"} in the end
              </p>
            ) : null}

            <h1 className="neon-amber mx-auto mt-4 max-w-4xl break-words font-neon text-[clamp(3rem,11vw,6.5rem)] font-normal leading-[0.92] tracking-[0.02em] [font-stretch:normal]">
              {dj.stage_name}
            </h1>

            {dj.genres.length > 0 && (
              <ul className="mt-5 flex flex-wrap justify-center gap-2">
                {dj.genres.slice(0, 3).map((g) => (
                  <li
                    key={g}
                    className="rounded-full border border-bone/20 px-3.5 py-1.5 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone"
                  >
                    {g}
                  </li>
                ))}
              </ul>
            )}

            {knockout ? (
              <>
                {knockout.result ? (
                  <div className="mt-7">
                    <KnockoutResultCard result={knockout.result} />
                  </div>
                ) : (
                  <p className="mt-7 font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-bone">{knockout.line}</p>
                )}
                <Link
                  href="/knockouts"
                  className="mx-auto mt-5 inline-flex min-h-12 items-center justify-center rounded-full border border-haze/70 px-7 font-mono text-[0.72rem] font-bold uppercase tracking-[0.16em] text-white shadow-[0_0_22px_-6px_var(--color-haze)] transition-colors hover:bg-haze/15"
                >
                  See the Knockouts
                </Link>
                <p className="mt-3 text-xs text-bone-dim">
                  {knockout.result
                    ? "The judges' totals, plus 2 points for every door ticket."
                    : "Judges only from here. Seeded by their Open Decks night."}
                </p>
              </>
            ) : judged ? (
              <>
                <p className="mt-7 font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-bone">
                  {judged.night} · Judged night
                </p>
                <div className="mx-auto mt-5 w-full max-w-xs">
                  <JudgedResult result={judged.result} />
                </div>
                <p className="mt-3 text-xs text-bone-dim">
                  {judged.result ? "The judges' decision." : "Judges only. Results after the night."}
                </p>
              </>
            ) : closed ? (
              // Voting's over: the result, and what's next. No vote button.
              <>
                <p className="mt-7 font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-bone">
                  {status ?? "Voting closed"}
                </p>
                {dj.status === "active" && (
                  <p className="mt-3 font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-[#ffd9ee]">
                    Through to the Knockouts
                  </p>
                )}
                <Link
                  href="/#vote"
                  className="mx-auto mt-5 inline-flex min-h-12 items-center justify-center rounded-full border border-haze/70 px-7 font-mono text-[0.72rem] font-bold uppercase tracking-[0.16em] text-white shadow-[0_0_22px_-6px_var(--color-haze)] transition-colors hover:bg-haze/15"
                >
                  See everyone&apos;s results
                </Link>
                <p className="mt-3 text-xs text-bone-dim">Their result sets their seed for the Knockouts.</p>
              </>
            ) : (
              <>
                {(pending || live) && standing ? (
                  <div className="mt-8">
                    <NeonCountdown
                      target={(pending ? standing.voting_opens_at : standing.voting_closes_at)!}
                      serverNow={now}
                      label={`${nightWord}${pending ? "Voting opens in" : "Voting closes in"}`}
                      doneLabel={pending ? "Voting is open. Refresh to vote" : "Voting has closed"}
                    />
                  </div>
                ) : status ? (
                  <p className="mt-7 font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-bone">{status}</p>
                ) : null}

                <div className="mx-auto mt-5 w-full max-w-xs">
                  <VoteButton
                    djId={dj.id}
                    djName={dj.stage_name}
                    compactLabel={`Vote for ${dj.stage_name}`}
                    opensAt={pending ? (standing?.voting_opens_at ?? null) : null}
                    closed={closed}
                    look="neon"
                  />
                </div>
                <p className="mt-3 text-xs text-bone-dim">One vote per person, per day. Votes set their seed for the Knockouts.</p>
              </>
            )}

            {socials.length > 0 && (
              <ul className="mt-8 flex flex-wrap justify-center gap-2.5">
                {socials.map(([platform, handle]) => (
                  <li key={platform}>
                    <a
                      href={socialUrl(platform, handle)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center rounded-full border border-bone/20 px-4 font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim transition-colors hover:border-haze hover:text-white"
                    >
                      {platform} ↗
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="mx-auto flex w-full max-w-3xl flex-col gap-16 px-6 pb-20 sm:px-8">
            {dj.bio_short || dj.bio_long ? (
              <section className="text-center">
                <h2 className="neon-pink font-script text-[clamp(2.4rem,8vw,3.25rem)] font-normal normal-case leading-none">About</h2>
                {/* The bio as a lit card: a neon quote mark, their words, signed. */}
                <figure className="relative mx-auto mt-10 max-w-2xl rounded-3xl border border-haze/35 bg-black/40 px-6 pb-8 pt-10 shadow-[0_0_40px_-14px_var(--color-haze)] sm:px-10">
                  <span
                    aria-hidden="true"
                    className="neon-amber absolute -top-7 left-1/2 -translate-x-1/2 bg-basement px-3 font-neon text-[4rem] leading-none"
                  >
                    &ldquo;
                  </span>
                  <blockquote className="whitespace-pre-line text-lg leading-relaxed text-bone sm:text-xl">
                    {dj.bio_long || dj.bio_short}
                  </blockquote>
                  <figcaption className="neon-amber mt-6 font-neon text-xl tracking-[0.04em]">{dj.stage_name}</figcaption>
                </figure>
              </section>
            ) : null}

            {media.length > 0 && (
              <section className="text-center">
                <h2 className="neon-pink font-script text-[clamp(2.4rem,8vw,3.25rem)] font-normal normal-case leading-none">Listen</h2>
                <div className="mt-8 grid gap-5 text-left sm:grid-cols-2">
                  {media.map((item) => (
                    <MediaEmbed key={item.id} item={item} />
                  ))}
                </div>
              </section>
            )}

            {photos.length > 1 && (
              <section className="text-center">
                <h2 className="neon-pink font-script text-[clamp(2.4rem,8vw,3.25rem)] font-normal normal-case leading-none">Photos</h2>
                <div className="mx-auto mt-8 max-w-md">
                  <DjPhotoGallery alt={`${dj.stage_name} playing at The Warehouse`} photos={photos} />
                </div>
              </section>
            )}

            <SharePoster slug={dj.slug} djName={dj.stage_name} photos={posterPhotos} seasonTwo />
          </div>
        </main>
        <SiteFooter />
      </div>
    </VoteProvider>
  );
}

/** Stored handles re-checked on the way out, as on the Season 1 page. */
function socialUrl(platform: string, handle: string): string {
  const known = ["instagram", "soundcloud", "youtube", "twitch", "tiktok", "spotify"];
  const key = platform.toLowerCase();
  return canonicalSocial((known.includes(key) ? key : "website") as SocialPlatform, handle) ?? handle;
}
