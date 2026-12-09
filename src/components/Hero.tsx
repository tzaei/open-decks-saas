import Link from "next/link";
import { Platter } from "./Platter";
import { OpenDecksWordmark, WarehouseMark } from "./Wordmarks";
import { formatNight } from "@/lib/dates";
import type { Settings, WarehouseEvent } from "@/lib/types";
import type { Copy } from "@/lib/copy";

/**
 * The hero: one deck turning directly behind the headline.
 *
 * The premise is the vantage point — you are standing at the decks — stated
 * with a single object, so the type sits *on* the record rather than beside it.
 *
 * The layout rule that matters here: a circle is widest at its middle, so only
 * short, stacked lines go inside it. Anything long and horizontal — the
 * location strip, the next-show line — sits outside the disc entirely, where it
 * has the full column width to breathe. Everything is one flex column, so the
 * disc gets whatever height is left between them and never needs hand-tuned
 * offsets.
 */
export function Hero({
  settings,
  nextEvent,
  t,
}: {
  settings: Settings;
  nextEvent: WarehouseEvent | null;
  /** Editable copy lookup — every word below is staff-changeable. */
  t: Copy;
}) {
  return (
    <section className="relative isolate flex min-h-[94svh] flex-col overflow-hidden">
      {/* Magenta haze, densest overhead where the light source hangs. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20"
        style={{
          background:
            "radial-gradient(120% 80% at 50% 4%, color-mix(in srgb, var(--color-haze) 26%, transparent) 0%, color-mix(in srgb, var(--color-haze) 8%, transparent) 42%, transparent 72%)",
        }}
      />

      {/* House mark and the location strip: above the record, full width. */}
      <div className="relative flex flex-col items-center px-5 pt-6 sm:pt-7">
        <Link
          href="https://tavernhospitalitygroup.com"
          className="inline-block w-[min(62vw,300px)] transition-opacity hover:opacity-80"
        >
          <WarehouseMark priority />
        </Link>

        <p className="label-mono mt-4 text-center text-bone-dim">
          {t("hero.strip")} · {settings.competition_start.slice(0, 4)}
        </p>
      </div>

      {/* The record, holding only what fits a circle: stacked short lines.
          The container is the constraint — `h-full aspect-square` makes the
          disc exactly as tall as the space left between the strip above and
          the line below, so it can never grow into either one no matter the
          viewport. Width is free to bleed off the sides, which is the effect
          we want on a phone. */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 py-4">
        {/* A crate of records around the main platter. Two are tucked *behind*
            the big disc so they read as a stack with depth rather than a row of
            circles, and the outer pair is spread far apart vertically so no two
            overlap each other. All of them sit a layer below the hero disc. */}
        <Platter side="left" variant="solid" color="#b8f135" scrollReactive={false}
          className="left-[16%] top-[2%] -z-20 hidden w-[19vw] opacity-40 lg:block" />
        <Platter side="right" variant="solid" color="#5fb4ff" scrollReactive={false}
          className="bottom-[0%] right-[15%] -z-20 hidden w-[17vw] opacity-40 lg:block" />

        <Platter side="left" variant="solid" color="#ff3eb5" scrollReactive={false}
          className="left-0 top-[38%] -z-20 hidden w-[22vw] -translate-x-[42%] opacity-28 lg:block" />
        <Platter side="right" variant="solid" color="#ff3eb5" scrollReactive={false}
          className="right-0 top-[6%] -z-20 hidden w-[20vw] translate-x-[40%] opacity-28 lg:block" />

        <div className="pointer-events-none absolute inset-y-4 left-1/2 aspect-square -translate-x-1/2">
          <Platter
            side="left"
            variant="center"
            className="inset-0 -z-10 h-full w-full lg:opacity-90"
          />
        </div>

        {/* Vignette between the record and the words: the type stays readable
            wherever the dye happens to have turned to. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(52% 40% at 50% 50%, color-mix(in srgb, var(--color-basement) 84%, transparent) 0%, color-mix(in srgb, var(--color-basement) 54%, transparent) 62%, transparent 100%)",
          }}
        />

        <div className="relative flex flex-col items-center text-center">
          <h1 className="text-[length:var(--text-hero)] leading-[0.86]">
            <OpenDecksWordmark className="block">{t("hero.title")}</OpenDecksWordmark>
            {/* The actual prize on offer, so it carries real weight rather
                than sitting under the wordmark as a caption. */}
            <span className="mt-2 block text-[0.52em] font-extrabold leading-[0.9] tracking-[0.03em] text-bone">
              {t("hero.subtitle")}
            </span>
          </h1>

          {/* The prize, its label, and its subline are one block. The number
              means nothing without "grand prize" above it and the payout terms
              below it — they never separate. */}
          <div className="mt-[5%]">
            <p className="label-mono mb-1.5 text-gold/80">{t("hero.prize_label")}</p>
            <p className="font-display text-[length:var(--text-display)] font-extrabold leading-none tracking-[0.02em] text-gold">
              {t("hero.prize")}
            </p>
            <p className="mx-auto mt-1.5 whitespace-nowrap font-mono text-[0.6rem] leading-relaxed tracking-[0.06em] text-bone-dim sm:text-[0.72rem] sm:tracking-[0.1em]">
              {t("hero.prize_terms")}
            </p>
            {/* Deliberately separated from the block above. The grand prize is
                $12,000; the wider figure is a different claim, and running them
                together would read as one number. */}
            <p className="mx-auto mt-2 whitespace-nowrap font-mono text-[0.72rem] font-bold leading-relaxed tracking-[0.08em] text-gold sm:text-[0.85rem] sm:tracking-[0.12em]">
              {t("hero.prize_total")}
            </p>
          </div>

          {/* The sign-up call is gone with the sign-up nights.
              Entries closed with the last draw, and a gold button inviting DJs
              to enter is the most prominent thing on the page pointing at a
              form that now refuses. It comes back when there is another season
              to enter. */}

          {/* Voting is over for the season, so the vote button is too.
              The challenger and knockout rounds are judged in the room with no
              online voting, and a button reading "Vote today" over a board that
              accepts nothing is the site telling people to do something it will
              refuse. The calendar leads instead: what people need now is which
              Wednesday to turn up on. */}
          <div className="mt-[6%] flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
            <Link
              href="/shows"
              className="ring-haze rounded-full bg-haze px-10 py-4 font-mono text-[0.95rem] font-bold uppercase tracking-[0.2em] text-basement transition-transform hover:scale-[1.03] active:scale-[0.99] sm:px-11 sm:py-4.5"
            >
              {t("hero.cta_shows")}
            </Link>

            <Link
              href="/season-one/rules"
              className="whitespace-nowrap rounded-full border border-bone/25 px-6 py-4 font-mono text-[0.8rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-gold hover:text-gold sm:px-10 sm:py-4.5 sm:text-[0.95rem] sm:tracking-[0.2em]"
            >
              {t("hero.cta_rules")}
            </Link>
          </div>
        </div>
      </div>

      {/* The next night: long line, so it lives below the record. */}
      {nextEvent && (
        <div className="relative px-5 pb-8 text-center sm:pb-10">
          <p className="font-mono text-[0.7rem] uppercase tracking-[0.18em] text-bone-dim sm:text-xs">
            <span className="text-acid">{t("hero.next_up")}</span> · {nextEvent.label} ·{" "}
            {formatNight(nextEvent.starts_at)} · 8 PM, 2 AM MT
          </p>
        </div>
      )}
    </section>
  );
}
