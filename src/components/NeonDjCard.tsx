"use client";

import { Crown } from "./Crown";
import Image from "next/image";

import { useProfile } from "./DjProfileModal";
import { JudgedResult } from "./JudgedResult";
import { VoteButton } from "./VoteButton";
import { djPhoto } from "@/lib/dj-photo";
import type { NightResult } from "@/lib/nights";
import type { PublicDj } from "@/lib/types";

/**
 * A Season 2 DJ card: the photo is the card.
 *
 * Full photo with a soft neon edge; the name lit in the tube face on the photo,
 * rank in pink script, a Live tag, one vote button. Tapping the photo opens
 * their profile.
 *
 * On a judged night (every night after the draws) there is no voting: no
 * rank, no Live tag, no vote button. The card says "Judged night", or the
 * DJ's published result, Through or Out.
 */
export function NeonDjCard({
  dj,
  rank,
  opensAt,
  closed,
  finalVotes = null,
  judged = null,
}: {
  dj: PublicDj;
  /** Their place on their own night so far, when ranks are shown. */
  rank?: number | null;
  /** Their window's start, only while it is still ahead. */
  opensAt?: string | null;
  /** Their window has finished. */
  closed?: boolean;
  /** Their total, revealed only once their voting has closed. */
  finalVotes?: number | null;
  /** On a judged night: their published result (null until then). */
  judged?: { result: NightResult | null } | null;
}) {
  const { openProfile } = useProfile();
  const live = !judged && !opensAt && !closed;

  const onNameClick = (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    openProfile(dj.slug);
  };

  return (
    <article className="group flex h-full flex-col gap-3">
      <button
        type="button"
        onClick={() => openProfile(dj.slug)}
        aria-label={`${dj.stage_name}, open profile`}
        className="@container relative aspect-[4/5] overflow-hidden rounded-2xl border border-haze/30 bg-basement shadow-[0_0_24px_-10px_var(--color-haze)] transition-[border-color,box-shadow] duration-300 hover:border-haze/70 hover:shadow-[0_0_36px_-6px_var(--color-haze)]"
      >
        <Image
          src={djPhoto(dj)}
          alt=""
          fill
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
          className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
        {/* Darkens top and bottom so the rank and the name always read. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-black/60 to-transparent" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />

        {judged ? null : live ? (
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full border border-haze/70 bg-black/60 px-2.5 py-1 font-mono text-[0.55rem] font-bold uppercase tracking-[0.14em] text-[#ffd9ee] backdrop-blur-sm">
            <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-haze shadow-[0_0_8px_var(--color-haze)]" />
            Live
          </span>
        ) : closed ? (
          // Kept clear of the rank in the corner: on a phone-width card the
          // count drops to a second line rather than running under "#1".
          <span
            className={`absolute left-2.5 top-2.5 rounded-2xl border border-bone/30 bg-black/60 px-2.5 py-1 font-mono text-[0.55rem] font-bold uppercase leading-snug tracking-[0.14em] text-bone-dim backdrop-blur-sm ${
              rank ? "max-w-[calc(100%-3.75rem)] sm:max-w-[calc(100%-4.5rem)]" : ""
            }`}
          >
            {finalVotes != null ? (
              <>
                Final ·{" "}
                <span className="whitespace-nowrap">
                  {finalVotes.toLocaleString()} {finalVotes === 1 ? "vote" : "votes"}
                </span>
              </>
            ) : (
              "Final"
            )}
          </span>
        ) : null}

        {rank && !judged ? (
          <span className="neon-pink absolute right-3 top-1.5 font-script text-[1.9rem] leading-none sm:text-[2.3rem]">
            #{rank}
          </span>
        ) : null}

        <span className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 px-2 pb-3 text-center sm:pb-4">
          {/* First place wears the crown, over the name. */}
          {rank === 1 && !judged && (
            <>
              <Crown width={38} className="mb-0.5" />
              <span className="sr-only">First place: </span>
            </>
          )}
          {/* Sized to the card: the longest word always fits on one line,
              so a one-word name like RECTIFYTHAFREQUENCY never runs off. */}
          <span
            className="neon-amber line-clamp-2 max-w-full font-neon leading-[0.95] tracking-[0.02em]"
            style={{ fontSize: nameSize(dj.stage_name) }}
          >
            {dj.stage_name}
          </span>
          {dj.genres.length > 0 && (
            <span className="line-clamp-1 font-mono text-[0.55rem] uppercase tracking-[0.12em] text-bone/85 sm:text-[0.6rem]">
              {dj.genres.slice(0, 3).join(" · ")}
            </span>
          )}
        </span>
      </button>

      {/* The real link, for copying, new tabs and crawlers; a plain click
          opens the overlay like the photo does. */}
      <a href={`/djs/${dj.slug}`} onClick={onNameClick} className="sr-only">
        {dj.stage_name} profile
      </a>

      <div className="mt-auto">
        {judged ? (
          <JudgedResult result={judged.result} />
        ) : closed ? null : (
          // Once voting is over the card is a result; the heading above the
          // board already says voting has closed, so no button repeats it.
          <VoteButton
            djId={dj.id}
            djName={dj.stage_name}
            compactLabel="Vote"
            opensAt={opensAt ?? null}
            closed={closed}
            look="neon"
          />
        )}
      </div>
    </article>
  );
}

/**
 * The name's size in the card: up to 1.7rem, smaller for long words. Tube
 * capitals run about 0.6em wide; the card's inner width is ~88% of the card.
 */
function nameSize(name: string): string {
  const longest = Math.max(4, ...name.split(/\s+/).map((w) => w.length));
  return `min(1.7rem, ${(88 / (longest * 0.62)).toFixed(2)}cqw)`;
}
