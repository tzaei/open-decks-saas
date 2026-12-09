"use client";

import Image from "next/image";
import { useProfile } from "./DjProfileModal";
import { VoteButton } from "./VoteButton";
import { djPhoto } from "@/lib/dj-photo";
import type { PublicDj } from "@/lib/types";
import type { CohortPlace } from "@/lib/cohort-rank";

/**
 * One DJ in the grid.
 *
 * The name stays a real anchor to `/djs/{slug}` — so it can be copied, opened
 * in a new tab, and crawled — but a plain click opens the overlay instead, and
 * modified clicks (cmd, ctrl, middle) fall through to normal navigation. The
 * vote button is its own control, never nested inside the link.
 */
export function DjCard({
  dj,
  place,
  opensAt,
  closed,
  showRank,
  /**
   * Whether this competitor holds the week one bonus, and whether it is
   * settled. Null when they don't, so the card carries nothing at all rather
   * than an empty slot. The distinction between settled and not is the
   * badge's own job.
   */
  bonus = null,
}: {
  dj: PublicDj;
  /** Their place on their own night. See `cohortPlaces`. */
  place?: CohortPlace;
  /**
   * This DJ's own window start, only while it is still ahead.
   *
   * Null for a closed week. Without it every card on the site read "voting
   * opens Friday", including week one's, whose voting finished days ago.
   */
  opensAt?: string | null;
  /** Their week has finished. See `VoteButton`. */
  closed?: boolean;
  showRank: boolean;
  bonus?: boolean | null;
}) {
  const { openProfile } = useProfile();

  const onNameClick = (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    openProfile(dj.slug);
  };

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-smoke-2 bg-smoke transition-colors hover:border-haze/40">
      <button
        type="button"
        onClick={() => openProfile(dj.slug)}
        tabIndex={-1}
        aria-hidden="true"
        className="relative aspect-[4/5] overflow-hidden bg-basement"
      >
        <Image
          src={djPhoto(dj)}
          alt=""
          fill
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
          className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />

        {bonus !== null && (
          <>
            {/* Wrapped across the corner rather than laid on top of the card.
                A pill above the name read as one more line of copy; a ribbon
                reads as something stamped on afterwards, which is what winning
                it is. Clipped by the card's own rounded overflow, so the ends
                disappear under the edges instead of stopping mid-air. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-[2.6rem] top-[0.9rem] z-10 w-[8rem] rotate-45 bg-gold py-1 text-center shadow-[0_3px_14px_rgba(0,0,0,0.55)] sm:-right-[3.4rem] sm:top-[1.5rem] sm:w-[11rem] sm:py-1.5"
            >
              {/* Just the money on a phone. "Week 1 · $250" needs a band wide
                  enough to reach across the rank pill on a half-width card. */}
              <span className="font-mono text-[0.52rem] font-bold uppercase tracking-[0.08em] text-basement sm:text-[0.62rem] sm:tracking-[0.1em]">
                {bonus ? "$250 winner" : "$250 in line"}
              </span>
            </div>
            <span className="sr-only">
              {bonus
                ? "Won the $250 week one bonus."
                : "Currently in line for the $250 week one bonus."}
            </span>
          </>
        )}

        {showRank && place ? (
          /* Just the position, over the photograph.
             It used to carry the vote count too, which on a half-width card
             left "#1 · 454" sitting under a gold ribbon reading "$250" -
             three numbers in one corner, none of them saying what they were.
             The count moved into the card body where there is room to write
             the word "votes" next to it. */
          <span className="absolute left-3 top-3 inline-flex items-center rounded-full bg-haze px-2.5 py-1 font-mono text-[0.68rem] font-bold tracking-[0.16em] text-basement">
            #{place.rank}
          </span>
        ) : null}
      </button>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-[1.3rem] leading-none">
          <a
            href={`/djs/${dj.slug}`}
            onClick={onNameClick}
            className="text-bone transition-colors hover:text-haze"
          >
            {dj.stage_name}
          </a>
        </h3>

        {/* The result, in words, with room for them.
            Gold once the night is over, because at that point it is a finished
            fact rather than a running total, and it matches how the profile
            page states the same thing. */}
        {showRank && place?.closed && place.votes != null && (
          <p className="mt-2 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-gold">
            {place.votes.toLocaleString()} votes
            <span className="text-bone-dim">
              {" "}
              · Week {place.week} final
            </span>
          </p>
        )}

        <p className="mt-2 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
          {dj.city}
          {dj.genres.length > 0 && ` · ${dj.genres.slice(0, 2).join(" / ")}`}
        </p>

        {dj.bio_short && (
          <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-bone-dim">
            {dj.bio_short}
          </p>
        )}

        <div className="mt-4 flex-1" />

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => openProfile(dj.slug)}
            className="text-balance rounded-full border border-bone/25 px-3 py-2.5 font-mono text-[0.62rem] font-bold uppercase leading-tight tracking-[0.14em] text-bone transition-colors hover:border-gold hover:text-gold"
          >
            See DJ profile
          </button>
          <VoteButton
            djId={dj.id}
            djName={dj.stage_name}
            compactLabel="Vote for this DJ"
            opensAt={opensAt ?? null}
            closed={closed}
          />
        </div>
      </div>
    </article>
  );
}

