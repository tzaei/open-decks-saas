"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

/**
 * The two photographs of a competitor, side by side in one frame.
 *
 * Most of them signed up from a phone with whatever picture they had. The
 * venue then shot all fifteen properly, and swapping one for the other would
 * have thrown away the image somebody chose to represent themselves with —
 * so the profile carries both: the venue's shot leads, theirs is a swipe
 * away.
 *
 * The gesture is native scroll-snap rather than a drag handler. Touch
 * momentum, trackpad flicks, and the reduced-motion setting all behave the
 * way the platform already decided they should, and the whole thing still
 * works if the JavaScript never arrives — it degrades to a photo you can
 * scroll sideways, which is what it is.
 */
export function DjPhotoGallery({
  photos,
  alt,
}: {
  /** In display order. One entry renders as a plain photo, no controls. */
  photos: { src: string; label: string }[];
  alt: string;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  // Which photo is showing is read off the scroll position rather than
  // tracked separately, so a swipe, a dot, and a keyboard arrow can't
  // disagree about where we are.
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setActive(Math.round(el.scrollLeft / el.clientWidth));
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  const goTo = (i: number) => {
    const el = rail.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  const single = photos.length < 2;

  return (
    <div className="relative">
      <div
        ref={rail}
        className="flex aspect-[4/5] snap-x snap-mandatory overflow-x-auto overflow-y-hidden rounded-2xl border border-smoke-2 bg-smoke [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {photos.map((photo, i) => (
          <div key={photo.src} className="relative h-full w-full flex-none snap-center">
            <Image
              src={photo.src}
              alt={i === 0 ? alt : `${alt}, ${photo.label.toLowerCase()}`}
              fill
              // Only the first is worth blocking the page for.
              priority={i === 0}
              sizes="(max-width: 1024px) 100vw, 340px"
              className="object-cover"
            />
          </div>
        ))}
      </div>

      {!single && (
        <>
          {/* Along the top, not the bottom. The venue's photograph carries its
              own mark and caption burned into the bottom of the frame, and a
              control strip underneath those put three lines of small type in
              one corner. Up here the controls have the picture to themselves. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 rounded-t-2xl bg-gradient-to-b from-basement/85 to-transparent px-4 pb-10 pt-3">
            <span className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-bone-dim">
              {photos[active]?.label}
            </span>

            <div className="pointer-events-auto flex gap-2">
              {photos.map((photo, i) => (
                <button
                  key={photo.src}
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Show ${photo.label.toLowerCase()}`}
                  aria-current={i === active}
                  className={`h-2.5 w-2.5 rounded-full transition-colors ${
                    i === active ? "bg-gold" : "bg-bone/30 hover:bg-bone/60"
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Desktop has no swipe. Shown only where there's a pointer, and
              only on hover, so it doesn't sit over the picture all the time. */}
          <button
            type="button"
            onClick={() => goTo(active === 0 ? photos.length - 1 : active - 1)}
            aria-label="Previous photo"
            className="absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-bone/20 bg-basement/70 text-bone opacity-0 transition-opacity hover:bg-basement focus-visible:opacity-100 group-hover/photo:opacity-100 lg:flex"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => goTo((active + 1) % photos.length)}
            aria-label="Next photo"
            className="absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-bone/20 bg-basement/70 text-bone opacity-0 transition-opacity hover:bg-basement focus-visible:opacity-100 group-hover/photo:opacity-100 lg:flex"
          >
            →
          </button>
        </>
      )}
    </div>
  );
}
