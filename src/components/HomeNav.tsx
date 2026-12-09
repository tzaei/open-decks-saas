"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { MobileNav } from "./MobileNav";
import { OpenDecksWordmark } from "./Wordmarks";

/**
 * The bar the home page never had.
 *
 * Every other page carries `SiteHeader`; this one deliberately leads with the
 * hero instead, so the first thing on screen is the competition rather than a
 * menu. That was right for the top of the page and wrong for the rest of it —
 * once you had scrolled past the hero there was no way to reach anything
 * except by scrolling back, and the page is four screens long.
 *
 * So it appears rather than sits there: the hero keeps the top of the page to
 * itself, and the moment you leave it the nav slides down and stays. It rides
 * in the same sticky block as the vote clock, which is why that bar hands its
 * own stickiness over to the wrapper — two separately stuck bars land on top
 * of each other rather than stacking.
 */

/**
 * Where the home page can send you.
 *
 * Its own sections first, in the order they appear, then the pages. A nav
 * whose links jump around the page it is on has to be in that page's order or
 * it reads as a list of unrelated places.
 */
const SECTIONS = [
  // "Vote" is gone with the voting. The section it jumped to is hidden for the
  // judged rounds, and a nav link to a hidden anchor scrolls nowhere.
  { id: "how", label: "How it works" },
  { id: "schedule", label: "Schedule" },
] as const;

const PAGES = [
  { href: "/#vote", label: "Lineup" },
  { href: "/shows", label: "Calendar" },
  { href: "/rules", label: "Rules" },
];

/** What the phone menu offers — the same places, flattened. */
const MOBILE_ITEMS = [
  ...SECTIONS.map((s) => ({ href: `/#${s.id}`, label: s.label })),
  ...PAGES,
];

/**
 * The marker this nav watches for, rendered by the page at the end of the
 * hero.
 *
 * It has to be out here in the normal flow rather than inside the bar: the
 * bar is stuck to the top of the window, so a marker inside it sits at the
 * same place forever and can never report that the hero has gone by. The
 * first version did exactly that and the nav simply appeared at the top of
 * the page over the hero it was supposed to wait for.
 */
export const NAV_SENTINEL_ID = "nav-sentinel";

export function HomeNav() {
  const [shown, setShown] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  // Revealed by the hero leaving, not by a scroll threshold in pixels. The
  // hero is a different height on a phone, on a laptop, and on the night a
  // banner is running, and a hard-coded number is wrong on two of those.
  //
  // Three signals, because each one has a hole. An observer set up on mount
  // finds nothing if this bar renders before the marker it watches, which is
  // exactly what happens here — the bar is above `main` in the tree. Scroll
  // events don't fire for programmatic jumps. And both are suspended outright
  // while the page is in a background tab. So: measure once on mount, and
  // then let whichever of the observer or the scroll listener is alive drive
  // it. They agree, because they both end in the same measurement.
  useEffect(() => {
    let frame = 0;
    // Two thresholds, not one, and the gap between them is the whole point.
    //
    // This bar sits in the document flow, so opening it makes the page taller
    // and pushes everything below it down — including the marker being
    // measured. With a single threshold that is a loop: the marker crosses it,
    // the bar opens, the bar's own height shoves the marker back over the line,
    // the bar closes, the marker springs back. It ran at frame rate and the
    // page appeared to vibrate, right at the point where the hero ends.
    //
    // A dead band wider than the bar's own height breaks it. Opening can no
    // longer undo the condition that opened it, so there is nothing to
    // oscillate between.
    const OPEN_AT = -96;
    const CLOSE_AT = 24;
    const measure = () => {
      frame = 0;
      const mark = document.getElementById(NAV_SENTINEL_ID);
      if (!mark) return;
      const top = mark.getBoundingClientRect().top;
      setShown((prev) => (prev ? top < CLOSE_AT : top < OPEN_AT));
    };
    // Coalesced to a frame: several of these can arrive for one gesture, and
    // the measurement reads layout.
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    measure();

    const mark = document.getElementById(NAV_SENTINEL_ID);
    const io = mark ? new IntersectionObserver(schedule) : null;
    if (mark && io) io.observe(mark);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      io?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  // Which section you are actually in, so the nav says where you are rather
  // than only where you could go.
  useEffect(() => {
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          seen.set(entry.target.id, entry.intersectionRatio);
        }
        let best: string | null = null;
        let bestRatio = 0;
        for (const [id, ratio] of seen) {
          if (ratio > bestRatio) {
            best = id;
            bestRatio = ratio;
          }
        }
        setActive(bestRatio > 0 ? best : null);
      },
      { threshold: [0, 0.15, 0.4, 0.75, 1] },
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const link =
    "-mx-1 inline-flex min-h-11 items-center px-1 font-mono text-[0.68rem] uppercase tracking-[0.16em] transition-colors";

  return (
    /* Opened by animating the grid track from `0fr` to `1fr` rather than by
       animating a max-height.
       
       A max-height has to be guessed at, and the guess was 80px against a bar
       that measures 71 — so the first four fifths of the transition moved the
       bar and the last fifth moved nothing, which is what made it arrive with
       a jolt. A fractional track resolves to the content's own height, so the
       whole duration is spent traveling and it can ease properly. The inner
       row carries the slide and the border, so both are clipped by the same
       box that is doing the opening. */
    <div
      className={`grid overflow-hidden bg-basement/95 backdrop-blur-sm transition-[grid-template-rows,opacity] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
      }`}
    >
      <div
        className={`min-h-0 border-b border-smoke-2 transition-transform duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          shown ? "translate-y-0" : "-translate-y-3"
        }`}
      >
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-2">
          <Link href="/" aria-label="Back to the top">
            <OpenDecksWordmark className="text-[1.15rem]" glow={false} />
          </Link>

          <nav aria-label="This page" className="hidden sm:block">
            <ul className="flex items-center gap-4 sm:gap-5">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    aria-current={active === s.id ? "true" : undefined}
                    className={`${link} ${
                      active === s.id
                        ? "text-gold"
                        : "text-bone-dim hover:text-gold"
                    }`}
                  >
                    {s.label}
                  </a>
                </li>
              ))}


              {PAGES.map((p) => (
                <li key={p.href}>
                  <Link href={p.href} className={`${link} text-bone-dim hover:text-gold`}>
                    {p.label}
                  </Link>
                </li>
              ))}

              <li>
                <Link
                  href="/djs"
                  className="inline-flex min-h-9 items-center rounded-full bg-haze px-4 font-mono text-[0.66rem] font-bold uppercase tracking-[0.16em] text-basement transition-opacity hover:opacity-90"
                >
                  The board
                </Link>
              </li>
            </ul>
          </nav>

          <MobileNav items={MOBILE_ITEMS} />
        </div>
      </div>
    </div>
  );
}
