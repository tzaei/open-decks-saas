import Link from "next/link";

import type { Copy } from "@/lib/copy";
import { NeonLockup } from "./NeonLockup";
import { WarehouseMark } from "./Wordmarks";

/**
 * The front page: a neon sign on the warehouse wall.
 *
 * OPEN DECKS is bent from warm tube, "Season 2" is the pink script hung across
 * it, and the record is a single pink ring behind both. Below the sign, in
 * plain readable type: what it is worth, the way in, and when.
 *
 * Lasers sweep up from the floor corners behind it, as in the room.
 *
 * Generous margins on purpose. The sign sits in the middle of a wall with
 * room around it; nothing crowds the corners or the edges of a phone.
 * Every word is editable in Admin → Content under "Season 2".
 */
/** One line in the "Up next" strip across the top of the hero. */
export type UpNextItem = { text: string; cta: string; href: string; live?: boolean };

/** The next night on the calendar, as the ticket at the top shows it. */
export type NextNightTicket = {
  label: string;
  /** "Open Decks night", "Knockout night"… */
  kind: string;
  weekday: string;
  month: string;
  day: string;
  doors: string;
  /** "Tonight", "Tomorrow", "In 3 days". */
  when: string;
  /** One line for who it's for, e.g. "Check in at the door to be drawn". */
  note?: string;
};

export function SeasonHero({
  t,
  open,
  closedNote = "Entries are closed",
  upNext = [],
  champion = null,
  next = null,
}: {
  t: Copy;
  open: boolean;
  /** What shows instead of "Enter the draw" while the hat is closed. */
  closedNote?: string;
  upNext?: UpNextItem[];
  /** The next night on the calendar: a ticket under the strip. */
  next?: NextNightTicket | null;
  /** Last season's winner, shown first in the strip across the top. */
  champion?: string | null;
}) {
  return (
    <section className="s2 relative isolate flex min-h-[100svh] flex-col overflow-hidden px-6 sm:px-12 lg:px-24">
      <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-20"
        style={{
          background:
            "radial-gradient(60% 50% at 50% 42%, color-mix(in srgb, var(--color-amber) 15%, transparent) 0%, color-mix(in srgb, var(--color-haze) 8%, transparent) 45%, transparent 75%)",
        }}
      />

      {/* The laser rig, from the floor corners up behind the sign. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20 overflow-hidden">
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

      {/* What's coming next, in the space above the sign. */}
      {(upNext.length > 0 || champion) && (
        <nav aria-label="Up next" className="relative flex flex-wrap justify-center gap-3 pt-6 sm:pt-10">
          {champion && (
            <Link
              href="/past-seasons"
              className="inline-flex min-h-11 items-center gap-3 rounded-full border border-gold/50 bg-black/45 px-5 py-2 backdrop-blur-sm transition-colors hover:border-gold"
            >
              <span className="font-mono text-[0.68rem] uppercase leading-none tracking-[0.18em] text-bone-dim">
                Season 1 champion
              </span>
              <span className="gold-foil font-display text-lg font-extrabold uppercase leading-none tracking-[0.02em]">
                {champion}
              </span>
            </Link>
          )}
          {upNext.map((u) => (
            <Link
              key={u.text}
              href={u.href}
              className="group inline-flex min-h-11 items-center gap-3 rounded-full border border-haze/45 bg-black/45 px-5 py-2 text-left backdrop-blur-sm transition-colors hover:border-haze"
            >
              {u.live ? (
                <span aria-hidden="true" className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-haze shadow-[0_0_8px_var(--color-haze)]" />
              ) : (
                <span className="hidden shrink-0 text-[0.68rem] font-bold uppercase tracking-[0.2em] text-haze sm:inline">Up next</span>
              )}
              <span className="text-[0.85rem] font-semibold text-bone sm:whitespace-nowrap sm:text-[0.92rem]">{u.text}</span>
              <span className="shrink-0 text-[0.72rem] font-bold uppercase tracking-[0.14em] text-[#ffd9ee] group-hover:text-white">
                {u.cta} →
              </span>
            </Link>
          ))}
        </nav>
      )}

      {/* The next night, as a ticket: the date on the stub, the night beside it. */}
      {next && (
        <div className="relative flex justify-center pt-4">
          <Link
            href="/shows"
            aria-label={`Next night: ${next.label}, ${next.weekday} ${next.month} ${next.day}, doors ${next.doors}. See the calendar.`}
            className="group flex w-full max-w-md items-stretch overflow-hidden rounded-2xl border border-haze/50 bg-black/55 text-left shadow-[0_0_30px_-10px_var(--color-haze)] backdrop-blur-sm transition-colors hover:border-haze"
          >
            <span className="flex w-[5.5rem] shrink-0 flex-col items-center justify-center border-r-2 border-dashed border-haze/40 px-2 py-3 sm:w-24">
              <span className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.2em] text-haze">{next.weekday}</span>
              <span className="neon-amber font-neon text-[2.9rem] leading-none tracking-[0.02em]">{next.day}</span>
              <span className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.2em] text-bone">{next.month}</span>
            </span>
            <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-4 py-3">
              <span className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.18em] text-[#ffd9ee]">
                Next night · {next.when}
              </span>
              <span className="truncate font-neon text-[1.55rem] leading-tight tracking-[0.02em] text-white [font-stretch:normal]">
                {next.label}
              </span>
              <span className="text-[0.85rem] text-bone">
                {/* The type only when the name doesn't already say it ("Open Decks Night 2"). */}
                {next.kind && !next.label.toLowerCase().includes(next.kind.toLowerCase()) && (
                  <span className="whitespace-nowrap">{next.kind} · </span>
                )}
                <span className="whitespace-nowrap">Doors {next.doors}</span>
                {" · "}
                <span className="whitespace-nowrap">The Warehouse</span>
              </span>
              {next.note && <span className="text-[0.78rem] text-bone-dim">{next.note}</span>}
            </span>
            <span
              aria-hidden="true"
              className="flex shrink-0 items-center pr-4 text-lg text-haze transition-transform group-hover:translate-x-0.5"
            >
              →
            </span>
          </Link>
        </div>
      )}

      {/* Phone: the sign, then the venue, then the prize, stacked. Desktop:
          the sign on the left, venue + prize + way in on the right. */}
      <div className="relative flex flex-1 flex-col items-center justify-center gap-10 py-12 sm:py-16 lg:flex-row lg:gap-24 xl:gap-32">
        <NeonLockup season={t("s2.hero_season")} size="min(80vw, 30rem, 46svh)" />

        <div className="flex flex-col items-center gap-8 text-center">
          {/* The venue, lit like the sign: "live at" in the pink script over
              the Warehouse mark, which flickers on once and catches a light. */}
          <Link
            href="https://tavernhospitalitygroup.com"
            className="flex flex-col items-center gap-1 transition-opacity hover:opacity-90"
          >
            <span className="neon-pink font-script text-[clamp(1.6rem,6vw,2.2rem)] leading-none">live at</span>
            <span className="relative block w-[min(80vw,27rem)]">
              <WarehouseMark priority className="logo-lit" />
              <span aria-hidden="true" className="logo-shine absolute inset-0">
                <WarehouseMark />
              </span>
            </span>
          </Link>

          {/* What it is worth, the way in, when. */}
          <div className="flex flex-col items-center gap-6 pb-4 sm:pb-6">
            <div className="flex flex-col items-center gap-1.5">
              <p className="text-[0.7rem] font-bold uppercase tracking-[0.24em] text-haze sm:text-[0.78rem]">
                Grand prize
              </p>
              <p className="whitespace-nowrap text-[clamp(1.6rem,5vw,2.6rem)] font-black uppercase leading-none text-white [font-stretch:105%]">
                {t("s2.hero_prize")}
              </p>
              <p className="text-[0.95rem] leading-snug text-bone sm:text-base">{t("s2.hero_prize_terms")}</p>
            </div>

            {open ? (
              <Link
                href="/signup"
                className="neon-button inline-flex min-h-14 items-center justify-center rounded-full px-11 text-[0.95rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]"
              >
                Enter the draw
              </Link>
            ) : (
              <p className="text-center text-sm font-semibold uppercase tracking-[0.2em] text-bone-dim">
                {closedNote}
              </p>
            )}

            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-bone-dim sm:text-[0.8rem] sm:tracking-[0.2em]">
              {t("s2.hero_when")}
            </p>

            <nav aria-label="More" className="flex flex-wrap justify-center gap-x-7 gap-y-1">
              {[
                { href: "/rules", label: "How it works" },
                { href: "/past-seasons", label: "Past seasons" },
                { href: "/djs", label: "DJs" },
              ].map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="inline-flex min-h-11 items-center text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-bone-dim underline-offset-4 transition-colors hover:text-white hover:underline"
                >
                  {l.label}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </section>
  );
}
