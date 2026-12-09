import Link from "next/link";

import { OpenDecksWordmark } from "./Wordmarks";

/**
 * Header and footer for the OPEN DECKS brand pages (/about, /venues).
 *
 * These pages are about OPEN DECKS itself rather than one venue's season, so
 * they carry their own short navigation: what it is, what it is for venues,
 * and the way into the season that is running now.
 */
const BRAND_NAV = [
  { href: "/about", label: "What it is" },
  { href: "/venues", label: "For venues" },
  { href: "/", label: "Season 2" },
];

export function BrandHeader() {
  return (
    <header className="relative z-20 border-b border-bone/10">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-5 sm:px-12">
        <Link href="/about" className="inline-flex min-h-11 items-center">
          <OpenDecksWordmark className="text-[1.4rem]" glow={false} />
        </Link>
        <nav aria-label="OPEN DECKS" className="flex flex-wrap items-center gap-x-6">
          {BRAND_NAV.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="inline-flex min-h-11 items-center text-[0.72rem] font-semibold uppercase tracking-[0.16em] text-bone-dim transition-colors hover:text-white"
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function BrandFooter() {
  return (
    <footer className="border-t border-bone/10 py-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-6 text-center sm:flex-row sm:justify-between sm:px-12 sm:text-left">
        <OpenDecksWordmark className="text-lg" glow={false} />
        <p className="text-[0.75rem] text-bone-dim">
          OPEN DECKS is a DJ competition format. Season 1 ran at The Warehouse, Denver, in 2026.
        </p>
        <Link
          href="/contact"
          className="inline-flex min-h-11 items-center text-[0.72rem] font-semibold uppercase tracking-[0.16em] text-bone-dim hover:text-white"
        >
          Contact
        </Link>
      </div>
    </footer>
  );
}

/** The floor lasers from the front page, as a backdrop for any hero. */
export function Lasers() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {[
        { side: "left", beam: "var(--color-laser)", sweep: "7s", delay: "0s" },
        { side: "left", beam: "var(--color-haze)", sweep: "9s", delay: "-3s" },
        { side: "right", beam: "var(--color-haze)", sweep: "8s", delay: "-1s" },
        { side: "right", beam: "var(--color-laser)", sweep: "10s", delay: "-5s" },
      ].map((l, i) => (
        <span
          key={i}
          className={`laser laser-${l.side}`}
          style={{ "--beam": l.beam, "--sweep": l.sweep, "--delay": l.delay } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

/**
 * What Season 1 actually did, from the database at the season's end.
 * Historical, so fixed: these never change.
 */
export const SEASON_ONE = [
  { value: "127", label: "DJ sign-ups" },
  { value: "4,093", label: "online votes" },
  { value: "2,685", label: "people voting" },
  { value: "17", label: "competition nights" },
] as const;

export function ProofBand({ title }: { title: string }) {
  return (
    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-12 sm:py-20">
      <p className="label-mono text-center text-haze">{title}</p>
      <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-bone/12 bg-bone/12 sm:grid-cols-4">
        {SEASON_ONE.map((s) => (
          <div key={s.label} className="flex flex-col items-center gap-1 bg-basement px-4 py-8 text-center">
            <dt className="order-2 text-[0.72rem] font-semibold uppercase tracking-[0.16em] text-bone-dim">
              {s.label}
            </dt>
            <dd className="neon-amber order-1 font-neon text-[clamp(2.4rem,6vw,3.5rem)] leading-none">
              {s.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
