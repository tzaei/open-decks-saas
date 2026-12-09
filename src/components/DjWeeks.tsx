"use client";

import { useState } from "react";
import { DjGrid } from "./DjGrid";
import type { PublicDj, Settings, Standing } from "@/lib/types";
import type { BonusState } from "@/lib/week-bonus";

export type Week = {
  /** The Denver night these competitors played, e.g. "2026-08-05". */
  night: string;
  /** 1-based, in the order the nights actually happened. */
  number: number;
  /** The event's own name, when there is one — "Night One — Open Decks". */
  label: string | null;
  /** "Aug 5" */
  date: string;
  djIds: string[];
};

/**
 * The line-up, one night at a time.
 *
 * A single grid was right for one week and wrong for eleven: by the finale it
 * would be a wall of sixty faces with no indication that most of them finished
 * competing a month ago. Grouping by the night someone played is the division
 * that already exists in the format — everyone on a night shares a clock, a
 * board and a bonus.
 *
 * Opens on the most recent night rather than the first, because that is the
 * one being voted on. Earlier weeks stay one tap away rather than being
 * archived off somewhere else.
 */
export function DjWeeks({
  now,
  bonus,
  djs,
  standings,
  settings,
  weeks,
}: {
  /** Request time, from the page. */
  now: number;
  /** Which week carries a bonus, and who holds it. */
  bonus?: BonusState;
  djs: PublicDj[];
  standings: Standing[];
  settings: Settings;
  weeks: Week[];
}) {
  // The newest night, which is the one still being voted on.
  const [selected, setSelected] = useState<string>(
    weeks.length > 0 ? weeks[weeks.length - 1]!.night : "all",
  );

  // One night in, there is nothing to toggle between — but the page should
  // still say which week you are looking at, so that when a second set of
  // buttons appears next Wednesday it reads as the same thing gaining an
  // option rather than as a new control arriving out of nowhere.
  if (weeks.length === 1) {
    const only = weeks[0]!;
    return (
      <div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="rounded-full border border-gold bg-gold px-5 py-2.5 font-mono text-[0.66rem] font-bold uppercase tracking-[0.14em] text-basement">
            Week {only.number}
            <span className="ml-2 font-normal opacity-70">{only.date}</span>
          </span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
            {only.label ?? "The first night"} · {only.djIds.length}{" "}
            {only.djIds.length === 1 ? "DJ" : "DJs"}
          </span>
        </div>
        <div className="mt-6">
          <DjGrid djs={djs} standings={standings} settings={settings} now={now} bonus={bonus} />
        </div>
      </div>
    );
  }

  if (weeks.length === 0) {
    return <DjGrid djs={djs} standings={standings} settings={settings} now={now} bonus={bonus} />;
  }

  const active = weeks.find((w) => w.night === selected);
  const shown = active
    ? djs.filter((dj) => active.djIds.includes(dj.id))
    : djs;
  // "Everyone" is a directory, not a league table. See `directory` on DjGrid.
  const isDirectory = !active;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {weeks.map((week) => {
          const on = week.night === selected;
          return (
            <button
              key={week.night}
              type="button"
              onClick={() => setSelected(week.night)}
              aria-pressed={on}
              className={`min-h-11 rounded-full border px-5 font-mono text-[0.66rem] font-bold uppercase tracking-[0.14em] transition-colors ${
                on
                  ? "border-gold bg-gold text-basement"
                  : "border-bone/25 text-bone-dim hover:border-bone hover:text-bone"
              }`}
            >
              Week {week.number}
              <span className={`ml-2 font-normal ${on ? "opacity-70" : "opacity-60"}`}>
                {week.date}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setSelected("all")}
          aria-pressed={selected === "all"}
          className={`min-h-11 rounded-full border px-5 font-mono text-[0.66rem] font-bold uppercase tracking-[0.14em] transition-colors ${
            selected === "all"
              ? "border-gold bg-gold text-basement"
              : "border-bone/25 text-bone-dim hover:border-bone hover:text-bone"
          }`}
        >
          Everyone
          <span className="ml-2 font-normal opacity-60">{djs.length}</span>
        </button>
      </div>

      <p className="mt-4 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
        {active
          ? // The week, not the night. `active.label` is the event's name, which
            // since the format went to two nights a week reads "Week 2 · Night
            // 1" — and this list holds both nights, so naming one of them is
            // simply untrue.
            `${shown.length} ${shown.length === 1 ? "DJ" : "DJs"} played Week ${active.number}`
          : `Every competitor so far, A-Z \u00b7 no ranks, since different nights never shared a clock`}
      </p>

      <div className="mt-6">
        <DjGrid
          djs={shown}
          standings={standings}
          settings={settings}
          now={now}
          bonus={bonus}
          directory={isDirectory}
        />
      </div>
    </div>
  );
}
