"use client";

import { useState } from "react";

export type NightPill = {
  number: number;
  /** "Wed, Nov 4". */
  date: string;
  /** Held (or has DJs): it can be opened. Still to come: shown, greyed. */
  open: boolean;
  /** Where its voting is: shown as the button's last line. */
  status: "voting" | "soon" | "closed" | "judged" | "future" | "tonight" | "set" | "results";
  /** Words for the last line instead of the status's ("Voting opens Fri"). */
  note?: string;
};

const STATUS: Record<NightPill["status"], string> = {
  voting: "Voting live",
  soon: "Voting soon",
  closed: "Votes in",
  judged: "Judged",
  future: "Coming up",
  tonight: "Tonight",
  set: "Battles set",
  results: "Results in",
};

/** Lit up like live voting: something is happening on this night now. */
const live = (s: NightPill["status"]) => s === "voting" || s === "tonight";

/**
 * The Open Decks nights inside their tab: 1, 2, 3… Nights that have been held
 * open their board; nights still to come on the calendar show greyed out, so
 * fans can see how many there are. The chosen night goes in the address
 * (?night=2) so a shared link opens on it.
 */
export function NightPills({
  pills,
  initial,
  panels,
  word = "Night",
  param = "night",
  label = "Open Decks nights",
}: {
  pills: NightPill[];
  initial: number;
  /** One per open pill, same order. */
  panels: React.ReactNode[];
  /** The small word over each number ("Night"). */
  word?: string;
  /** The address parameter the chosen night goes in (?night=2), so a shared link opens on it. */
  param?: string;
  /** What the row of buttons is, for screen readers. */
  label?: string;
}) {
  const [active, setActive] = useState(initial);
  const openPills = pills.filter((p) => p.open);

  const choose = (n: number) => {
    setActive(n);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(param, String(n));
      window.history.replaceState(null, "", url);
    } catch {
      // The address is a nicety.
    }
  };

  return (
    <div>
      <div role="tablist" aria-label={label} className="flex flex-wrap justify-center gap-2.5">
        {pills.map((p) => {
          const on = p.open && p.number === active;
          return (
            <button
              key={p.number}
              type="button"
              role="tab"
              aria-selected={on}
              aria-disabled={!p.open}
              aria-controls={p.open ? `${param}-${p.number}` : undefined}
              disabled={!p.open}
              title={p.open ? undefined : `${word} ${p.number} hasn't happened yet`}
              onClick={() => p.open && choose(p.number)}
              className={`flex w-[8.5rem] flex-col items-center gap-1 rounded-[1.4rem] border px-3 pb-3 pt-2.5 transition-[border-color,box-shadow,background-color] ${
                on
                  ? "border-haze bg-haze/15 shadow-[0_0_20px_-4px_var(--color-haze),inset_0_0_12px_-6px_var(--color-haze)]"
                  : p.open
                    ? "border-bone/25 bg-black/30 hover:border-haze/60"
                    : "cursor-not-allowed border-dashed border-bone/15 bg-transparent"
              }`}
            >
              <span className={`font-mono text-[0.55rem] uppercase tracking-[0.2em] ${p.open ? "text-bone-dim" : "text-bone-dim/60"}`}>
                {word}
              </span>
              <span className={`font-neon text-[2rem] leading-none ${on ? "neon-amber" : p.open ? "text-bone" : "text-bone-dim/50"}`}>
                {p.number}
              </span>
              <span className={`whitespace-nowrap font-mono text-[0.58rem] uppercase tracking-[0.12em] ${p.open ? "text-bone" : "text-bone-dim/60"}`}>
                {p.date}
              </span>
              <span
                className={`mt-0.5 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[0.55rem] font-bold uppercase tracking-[0.14em] ${
                  live(p.status)
                    ? "bg-haze/20 text-[#ffd9ee]"
                    : p.open
                      ? "text-bone-dim"
                      : "text-bone-dim/60"
                }`}
              >
                {live(p.status) && (
                  <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-haze shadow-[0_0_8px_var(--color-haze)]" />
                )}
                {p.note ?? STATUS[p.status]}
              </span>
            </button>
          );
        })}
      </div>

      {openPills.map((p, i) => (
        <div key={p.number} role="tabpanel" id={`${param}-${p.number}`} hidden={p.number !== active} className="mt-8">
          {panels[i]}
        </div>
      ))}
    </div>
  );
}
