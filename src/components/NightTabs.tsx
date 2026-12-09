"use client";

import { useLayoutEffect, useRef, useState } from "react";

export type NightTab = {
  number: number;
  /** The night's own name, as typed on the calendar ("Night 1"). */
  label: string;
  /** A shorter name for phones, where connected tabs sit four in a row ("Open Decks"). */
  short?: string;
  /** Its type, when known ("Draw night"). */
  type: string | null;
  /** "Wed, Nov 4". */
  date: string;
  state: "upcoming" | "voting" | "closed";
  /** A judged night: no fan voting, so no voting words on its tab. */
  judged?: boolean;
  /** Words for the tab's last line instead of the voting state (the Bracket tab: "Seeded", "Soon"). */
  note?: string;
};

const STATE_WORDS: Record<NightTab["state"], string> = {
  upcoming: "Votes soon",
  voting: "Voting now",
  closed: "Final",
};

/** A judged night's tab: "Judged" until its results are out ("closed"), then "Results". */
const JUDGED_WORDS: Record<NightTab["state"], string> = {
  upcoming: "Judged",
  voting: "Judged",
  closed: "Results",
};

/**
 * Night 1 / Night 2 / …: one tab per night, each with its own board.
 *
 * Every panel is rendered on the server and only shown or hidden here, so
 * the page works and reads in full before this runs. The chosen night goes
 * in the address (?night=2) so a shared link opens on it. Arrow keys, Home
 * and End move between tabs, as tabs do.
 */
export function NightTabs({
  tabs,
  initial,
  panels,
  param = "night",
  values,
  connected = false,
}: {
  tabs: NightTab[];
  /** The night to open on (its number). */
  initial: number;
  /** One per tab, same order. */
  panels: React.ReactNode[];
  /** The address parameter the chosen tab goes in ("night" by default). */
  param?: string;
  /** What goes in it for each tab, same order; the tab's number when absent. */
  values?: string[];
  /**
   * Draw the chosen tab's content in a box joined to it by a glowing line,
   * so what's inside reads as belonging to that tab and not the others.
   */
  connected?: boolean;
}) {
  const [active, setActive] = useState(initial);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  // The line from the chosen tab down to the box, as points inside the wrapper.
  const [stem, setStem] = useState<{ d: string; end: { x: number; y: number } } | null>(null);

  useLayoutEffect(() => {
    if (!connected) return;
    const measure = () => {
      const wrap = wrapRef.current;
      const box = boxRef.current;
      const tab = refs.current[tabs.findIndex((t) => t.number === active)];
      if (!wrap || !box || !tab) return;
      const w = wrap.getBoundingClientRect();
      const t = tab.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      // Connected tabs always sit in one row, so the line drops straight down.
      const x = t.left + t.width / 2 - w.left;
      const y1 = b.top - w.top;
      setStem({ d: `M${x} ${t.bottom - w.top} V${y1}`, end: { x, y: y1 } });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [connected, active, tabs]);

  const choose = (n: number, focus = false) => {
    setActive(n);
    if (focus) refs.current[tabs.findIndex((t) => t.number === n)]?.focus();
    try {
      const url = new URL(window.location.href);
      const i = tabs.findIndex((t) => t.number === n);
      url.searchParams.set(param, values?.[i] ?? String(n));
      window.history.replaceState(null, "", url);
    } catch {
      // The address is a nicety; the tab has already changed.
    }
  };

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const to =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (to === null) return;
    event.preventDefault();
    choose(tabs[to]!.number, true);
  };

  return (
    <div ref={wrapRef} className="relative">
      <div
        role="tablist"
        aria-label="Nights"
        className={`mx-auto grid max-w-4xl sm:grid-cols-4 sm:gap-3 ${connected ? "grid-cols-4 gap-1.5" : "grid-cols-2 gap-2.5"}`}
      >
        {tabs.map((t, i) => {
          const on = t.number === active;
          return (
            <button
              key={t.number}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`night-tab-${t.number}`}
              aria-selected={on}
              aria-controls={`night-${t.number}`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(t.number)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`flex min-w-0 flex-col items-center justify-center border text-center sm:min-h-[7.25rem] sm:rounded-[1.75rem] sm:px-4 sm:py-3 ${
                connected ? "min-h-[4.25rem] rounded-2xl px-1 py-2" : "min-h-[7.25rem] rounded-[1.75rem] px-3 py-3"
              } transition-[border-color,box-shadow,background-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber ${
                on
                  ? "border-haze bg-haze/15 shadow-[0_0_22px_-4px_var(--color-haze),inset_0_0_14px_-6px_var(--color-haze)]"
                  : "border-bone/20 bg-black/30 hover:border-haze/60"
              }`}
            >
              <span
                className={`font-neon leading-[1.05] tracking-[0.03em] sm:text-[1.55rem] ${
                  connected ? "text-[clamp(0.7rem,3.2vw,0.9rem)] tracking-normal sm:tracking-[0.03em]" : "text-[1.4rem]"
                } ${on ? "neon-amber" : "text-bone"}`}
              >
                {connected && t.short ? (
                  <>
                    <span className="sm:hidden">{t.short}</span>
                    <span className="hidden sm:inline">{t.label}</span>
                  </>
                ) : (
                  t.label
                )}
              </span>
              {connected && t.state === "voting" && !t.judged && !t.note && (
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-haze shadow-[0_0_8px_var(--color-haze)] sm:hidden"
                />
              )}
              <span
                className={`mt-1 ${connected ? "hidden sm:flex" : "flex"} flex-wrap justify-center gap-x-1.5 font-mono text-[0.56rem] uppercase leading-relaxed tracking-[0.12em] ${
                  on ? "text-bone" : "text-bone-dim"
                }`}
              >
                {t.type && <span className="whitespace-nowrap">{t.type} ·</span>}
                <span className="whitespace-nowrap">{t.date}</span>
              </span>
              <span
                className={`mt-0.5 ${connected ? "hidden sm:inline-flex" : "inline-flex"} items-center gap-1.5 font-mono text-[0.56rem] font-bold uppercase tracking-[0.14em] ${
                  t.state === "voting" && !t.judged && !t.note ? "text-[#ffd9ee]" : on ? "text-bone" : "text-bone-dim"
                }`}
              >
                {t.state === "voting" && !t.judged && !t.note && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-haze shadow-[0_0_8px_var(--color-haze)]"
                  />
                )}
                {t.note ?? (t.judged ? JUDGED_WORDS : STATE_WORDS)[t.state]}
              </span>
            </button>
          );
        })}
      </div>

      {(() => {
        const list = tabs.map((t, i) => (
          <div
            key={t.number}
            role="tabpanel"
            id={`night-${t.number}`}
            aria-labelledby={`night-tab-${t.number}`}
            hidden={t.number !== active}
            tabIndex={0}
            className={connected ? "outline-none" : "mt-8 outline-none"}
          >
            {panels[i]}
          </div>
        ));
        if (!connected) return list;
        return (
          <>
            {stem && (
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible drop-shadow-[0_0_5px_var(--color-haze)]"
              >
                <path d={stem.d} fill="none" stroke="var(--color-haze)" strokeWidth={2} strokeLinejoin="round" />
                <circle cx={stem.end.x} cy={stem.end.y} r={5} fill="var(--color-basement)" stroke="var(--color-haze)" strokeWidth={2} />
              </svg>
            )}
            <div
              ref={boxRef}
              className="mt-7 rounded-[2rem] border border-haze/45 bg-black/25 px-3 py-6 shadow-[0_0_40px_-18px_var(--color-haze)] sm:mt-9 sm:px-6 sm:py-8"
            >
              {list}
            </div>
          </>
        );
      })()}
    </div>
  );
}
