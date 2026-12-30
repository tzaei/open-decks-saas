"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The competitor's poster, on their own page, ready to be posted.
 *
 * The graphics existed from opening night but lived behind a private kit link
 * that staff had to text out, which meant the one thing a DJ wants to do the
 * moment they come off stage — put something on their story — needed someone
 * else awake and at a laptop. Here it is the loudest thing under their name.
 *
 * Four layouts, because the type sits in a different place in each and a photo
 * with a face on the right shouldn't be stuck with the one that covers it.
 *
 * One shape: 4:5. The square existed because Instagram used to want one, and
 * it no longer does — feeds and stories both take the tall crop, so a second
 * shape was a control that doubled the render cost of the section to offer a
 * worse version of the same poster.
 *
 * What replaced it is a choice worth making: which photograph. Every
 * competitor now has two — the venue's shot and the one they uploaded
 * themselves — and which of those belongs on a poster is a matter of taste
 * they should get to exercise.
 */
/**
 * The letters people pick from, and the variant each one renders.
 *
 * Not in numeric order on purpose. B is the newest arrangement but belongs
 * second in the list — it is the one that works for a DJ standing low in their
 * own photograph, which is most phone portraits taken in a dark room, so it
 * should be the first thing tried after the default rather than the last.
 * Renumbering the renderer instead would silently change what every poster
 * shared so far looks like.
 */
const LAYOUTS = [
  { v: 0, label: "A" },
  // Type high and right, nothing over the subject.
  { v: 4, label: "B" },
  { v: 1, label: "C" },
  { v: 2, label: "D" },
  // Type low, nothing over the subject.
  { v: 3, label: "E" },
] as const;

/** The one shape, and the pixels the renderer draws it at. */
const FEED = { w: 1080, h: 1350 } as const;

/**
 * One button per photograph the competitor actually has.
 *
 * This was two fixed buttons, "Photo 1" and "Photo 2", back when a DJ had the
 * venue's shot and their own and nothing else. The venue photographs them
 * again every round, so a third and a fourth exist and the panel offered no
 * way to reach them. The list comes from the profile now, in the same order
 * the gallery above it is in, so "Photo 3" here is the third picture there.
 */
export type PosterPhoto = {
  /** `p<uuid>` for a gallery row; `press`/`own` for a competitor with none. */
  key: string;
  /** "Shot at The Warehouse" or "Their own photo". */
  label: string;
};

/** Season 2's shapes. Its posters are one design, so the choice is the shape. */
const S2_SIZES = [
  { key: "feed", label: "Feed", w: 1080, h: 1350 },
  { key: "story", label: "Story", w: 1080, h: 1920 },
  { key: "square", label: "Square", w: 1080, h: 1080 },
] as const;

export function SharePoster({
  slug,
  djName,
  photos = [],
  seasonTwo: seasonTwoProp,
  instagram,
}: {
  /** The venue's Instagram handle, without the @. No handle: no "tag us" line. */
  instagram?: string | null;
  slug: string;
  djName: string;
  /** Every photograph they have, in the order the profile shows them. */
  photos?: PosterPhoto[];
  /**
   * A Season 2 competitor: the neon poster, which has no layouts to pick
   * between, so the panel offers shapes instead. When the page doesn't say,
   * it is read off the Season 2 profile's own wrapper (`.s2`).
   */
  seasonTwo?: boolean;
}) {
  const [variant, setVariant] = useState(0);
  const [shape, setShape] = useState<(typeof S2_SIZES)[number]["key"]>("feed");
  const [inS2, setInS2] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (seasonTwoProp === undefined && root.current?.closest(".s2")) setInS2(true);
  }, [seasonTwoProp]);
  const seasonTwo = seasonTwoProp ?? inS2;
  const [photo, setPhoto] = useState<string>(photos[0]?.key ?? "press");
  const [loaded, setLoaded] = useState(false);

  // A poster that was already in cache finishes loading before React attaches
  // `onLoad`, so the event never fires and the frame sits on "Rendering…"
  // over a fully-loaded image at opacity zero — most visible when you switch
  // back to a layout you have already looked at. The element itself knows;
  // ask it once the browser has painted.
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth > 0) setLoaded(true);
  }, [photo, variant, shape]);

  // Only worth asking when there is more than one.
  const choosablePhotos = photos.length > 1;
  const chosen = photos.find((p) => p.key === photo) ?? photos[0];
  const s2Size = S2_SIZES.find((x) => x.key === shape) ?? S2_SIZES[0];
  const src = seasonTwo
    ? `/djs/${slug}/post/${s2Size.key}?photo=${photo}`
    : `/djs/${slug}/post/feed?v=${variant}&photo=${photo}`;
  const frame = seasonTwo ? s2Size : FEED;

  // Any change means a fresh render, so hold the fade until it arrives.
  const choose = (fn: () => void) => {
    setLoaded(false);
    fn();
  };

  // Deliberately no prefetch.
  //
  // An earlier version fetched all ten combinations as soon as the first one
  // loaded, to make switching instant. It worked, and it was the wrong trade:
  // each poster is about five seconds of satori and resvg, so ten per page
  // view meant a single DJ sharing their link to a few hundred followers could
  // spend more CPU than the whole plan includes in a month. Two hundred page
  // views came to 2.8 hours against an allowance of 4.
  //
  // The posters are drawn once when a competitor goes live and held at the
  // edge for an hour, so the first visitor still gets a file rather than a
  // render. Switching layouts is warm in the normal case and costs one render
  // in the worst case — paid by the one person who asked for it, not by
  // everyone who opened the page.

  return (
    <section ref={root} className="mt-16">
      {/* Centered as a block. The controls beneath sit in two columns of very
          different heights, so a left-aligned heading over them had nothing to
          line up with — centring gives the section its own axis. */}
      <h2 className="text-center text-[length:var(--text-title)]">
        Share {djName}
      </h2>
      <p className="mx-auto mt-3 max-w-[72ch] text-center text-sm leading-relaxed text-bone-dim">
        Made for stories and feeds, grab one and post it. Every share is
        someone else who might come down and fill the room on your night.
      </p>

      {/* The ask, said where the graphic is — not in the footer.
          Somebody who has just saved the image is one tap from posting it, and
          that is the only moment the tag is worth mentioning. */}
{instagram && (
      <p className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-bone-dim">
        <span>Tag</span>
        <a
          href={`https://instagram.com/${instagram}`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-haze transition-colors hover:text-bone"
        >
          @{instagram}
        </a>
        <span>and we&apos;ll reshare it</span>
      </p>
      )}

      {/* Said plainly, because the alternative is people assuming.
          These read as designed graphics, and a DJ posting one to their own
          following should be able to say what it is without having to ask. It
          is their photograph with a layout over the top — no image generation
          anywhere in it, and nothing invented about how they look. */}

      <div
        className={
          seasonTwo
            ? "mx-auto mt-6 flex w-full max-w-sm flex-col items-center gap-5"
            : "mt-6 grid gap-6 sm:grid-cols-[minmax(0,420px)_minmax(0,1fr)] sm:items-start lg:gap-8"
        }
      >
        <div
          className={`relative w-full overflow-hidden rounded-2xl border border-haze/30 bg-smoke ${
            seasonTwo ? "shadow-[0_0_40px_-12px_var(--color-haze)]" : ""
          }`}
        >
          {!loaded && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-bone-dim">
                Rendering…
              </span>
            </div>
          )}
          {/* Plain <img>: this is a freshly rendered PNG from a route handler,
              not a static asset the optimiser can usefully touch. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={img}
            key={src}
            src={src}
            alt={`Shareable poster for ${djName}`}
            width={frame.w}
            height={frame.h}
            onLoad={() => setLoaded(true)}
            className={`block h-auto w-full transition-opacity duration-300 ${
              loaded ? "opacity-100" : "opacity-0"
            }`}
          />
        </div>

        {/* A panel, not a column of controls trailing off.
            At full width the buttons occupied about a third of their half and
            left the rest of the row empty, which read as something failing to
            load rather than as a deliberate margin. */}
        <div
          className={
            seasonTwo
              ? "flex w-full flex-col items-center gap-5 text-center"
              : "flex flex-col gap-5 rounded-2xl border border-smoke-2 bg-smoke p-5 sm:p-6"
          }
        >
          {seasonTwo ? (
            /* One segmented switch, not three loose buttons. */
            <div
              role="group"
              aria-label="Shape"
              className="grid w-full grid-cols-3 gap-1 rounded-full border border-bone/15 bg-smoke p-1"
            >
              {S2_SIZES.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  onClick={() => choose(() => setShape(x.key))}
                  aria-pressed={shape === x.key}
                  className={`min-h-11 rounded-full font-mono text-[0.64rem] font-bold uppercase tracking-[0.14em] transition-colors ${
                    shape === x.key
                      ? "bg-haze text-basement shadow-[0_0_16px_-4px_var(--color-haze)]"
                      : "text-bone-dim hover:text-bone"
                  }`}
                >
                  {x.label}
                </button>
              ))}
            </div>
          ) : (
            <div>
              <span className="block font-mono text-[0.6rem] uppercase tracking-[0.16em] text-bone-dim">
                Layout
              </span>
              <div className="mt-2 flex gap-2">
                {LAYOUTS.map((l) => (
                  <button
                    key={l.v}
                    type="button"
                    onClick={() => choose(() => setVariant(l.v))}
                    aria-pressed={variant === l.v}
                    className={`min-h-11 min-w-11 rounded-full border px-4 font-mono text-[0.66rem] font-bold uppercase tracking-[0.14em] transition-colors ${
                      variant === l.v
                        ? "border-haze bg-haze text-basement"
                        : "border-bone/25 text-bone-dim hover:border-bone hover:text-bone"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {choosablePhotos && (
            <div>
              <span className="block font-mono text-[0.6rem] uppercase tracking-[0.16em] text-bone-dim">
                Photo
              </span>
              <div className="mt-2 flex flex-wrap gap-2">
                {photos.map((ph, i) => (
                  <button
                    key={ph.key}
                    type="button"
                    onClick={() => choose(() => setPhoto(ph.key))}
                    aria-pressed={photo === ph.key}
                    className={`min-h-11 rounded-full border px-4 font-mono text-[0.66rem] font-bold uppercase tracking-[0.14em] transition-colors ${
                      photo === ph.key
                        ? "border-haze bg-haze text-basement"
                        : "border-bone/25 text-bone-dim hover:border-bone hover:text-bone"
                    }`}
                  >
                    Photo {i + 1}
                  </button>
                ))}
              </div>
              <p className="mt-2 font-mono text-[0.55rem] uppercase tracking-[0.12em] text-bone-dim opacity-70">
                {chosen?.label ?? "Shot at The Warehouse"}
              </p>
            </div>
          )}

          <div>
            <a
              href={src}
              download={`open-decks-${slug}-photo${Math.max(0, photos.findIndex((p) => p.key === photo)) + 1}-${seasonTwo ? s2Size.key : variant + 1}.png`}
              className={
                seasonTwo
                  ? "neon-button inline-flex min-h-12 w-full items-center justify-center rounded-full bg-transparent px-6 font-mono text-[0.72rem] font-extrabold uppercase tracking-[0.16em]"
                  : "inline-flex min-h-12 items-center rounded-full border border-haze/50 bg-haze/[0.08] px-6 font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-haze transition-colors hover:bg-haze hover:text-basement"
              }
            >
              Download ↓
            </a>
            <p className="mt-2 font-mono text-[0.55rem] uppercase tracking-[0.12em] text-bone-dim opacity-70">
              On a phone, long-press the image to save it
            </p>
          </div>
        </div>
      </div>

      {/* Said plainly, near the end: these read as designed graphics, and a
          DJ posting one should be able to say what it is. */}
      <p className="mx-auto mt-8 max-w-[60ch] text-center text-[0.7rem] leading-relaxed text-bone-dim/80">
        Not AI-generated: your own photo with our layout over it, nothing altered.
      </p>
    </section>
  );
}
