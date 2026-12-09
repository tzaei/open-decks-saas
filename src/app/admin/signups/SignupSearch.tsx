"use client";

import { useState } from "react";
import type { DrawFor } from "./draw-for";
import { SignupRow } from "./SignupRow";
import { entryCounts, isCounted, isHereOn } from "./counts";

type Entry = Parameters<typeof SignupRow>[0]["entry"];

type FilterKey = "pending" | "here" | "drawn" | "all" | "other";

/**
 * Four short words, so the tabs fit on one row of a phone. Declined and
 * duplicate entries aren't a tab: they're kept for the record, behind a quiet
 * link under the tabs (only shown when there are any).
 */
const FILTERS: { key: Exclude<FilterKey, "other">; label: string; long: string }[] = [
  { key: "pending", label: "Waiting", long: "Waiting to be drawn" },
  { key: "here", label: "Here", long: "Here tonight" },
  { key: "drawn", label: "Drawn", long: "Drawn" },
  { key: "all", label: "All", long: "Everyone entered" },
];

/**
 * This season's entries, searchable, with the counts from `counts.ts` on the
 * chips so every screen says the same number.
 *
 * Opens on "Waiting" (still in the hat), the list a draw night works from. Typing searches
 * every entry whatever chip is on: "where is this person" should never depend
 * on which bucket they happen to be in.
 */
export function SignupSearch({
  entries,
  canDelete,
  nightKey,
  nowMs,
  drawFor = null,
  readOnly = false,
}: {
  entries: Entry[];
  canDelete: boolean;
  /** A finished season: the list to read, no check-in, draw or edits. */
  readOnly?: boolean;
  /** Tonight's night key (denverNightOf at request time). */
  nightKey: string;
  /** Which night check-ins and draws are for (asks to confirm when not tonight). */
  drawFor?: DrawFor | null;
  /** Request time, ms. */
  nowMs: number;
}) {
  const [query, setQuery] = useState("");
  // A finished season has no hat or "tonight": open on everyone.
  const [filter, setFilter] = useState<FilterKey>(readOnly ? "all" : "pending");

  const q = query.trim().toLowerCase();
  const counts = entryCounts(entries, nightKey);

  const count = (key: FilterKey) =>
    key === "pending"
      ? counts.inHat
      : key === "here"
        ? counts.here
        : key === "drawn"
          ? counts.drawn
          : key === "all"
            ? counts.entered
            : counts.notCounted;

  // Someone just drawn leaves "Waiting"; keep their row (with its "drawn
  // and on the front page" result) on screen until the chip changes, so the
  // name doesn't just vanish under the finger.
  const [justDrawn, setJustDrawn] = useState<string[]>([]);
  const inFilter = (e: Entry) =>
    justDrawn.includes(e.id) ||
    (filter === "other"
      ? !isCounted(e)
      : isCounted(e) &&
        (filter === "all" ||
          (filter === "here" ? isHereOn(e, nightKey) : e.status === filter)));

  const pick = (key: FilterKey) => {
    setFilter(key);
    setQuery("");
    setJustDrawn([]);
  };

  // One line under the tabs, only when it adds something the list doesn't
  // already say (the empty "Here" list explains itself).
  const hint =
    readOnly
      ? null
      : filter === "pending"
        ? counts.drawPool === 0
          ? counts.inHat > 0
            ? "Tap Check in as each person arrives. The Draw button shows up once someone’s here."
            : null
          : `${counts.drawPool} checked in and ready to draw. Tap Draw on their row, or Here to see just them.`
        : filter === "here" && counts.here > 0
          ? counts.drawPool > 0
            ? `${counts.drawPool} of them still waiting to be drawn.`
            : "Everyone here has been drawn."
          : null;

  const filtered = entries.filter((e) =>
    q
      ? e.stage_name.toLowerCase().includes(q) ||
        e.real_name.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q)
      : inFilter(e),
  );

  return (
    <>
      <div className="flex flex-col gap-2.5 border-b border-bone/10 p-3 sm:px-4">
        <input
          type="search"
          placeholder="Search by name or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-11 w-full rounded-full border border-bone/15 bg-basement px-4 py-2.5 text-base text-bone outline-none placeholder:text-bone-dim/70 focus:border-haze"
        />
        <div className="flex gap-1.5">
          {FILTERS
            // A finished season has no hat and no "tonight".
            .filter((f) => !readOnly || f.key === "all" || f.key === "drawn")
            .map((f) => {
              const on = !q && filter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => pick(f.key)}
                  aria-pressed={on}
                  aria-label={`${f.long}: ${count(f.key)}`}
                  className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-xl px-1 py-1 leading-tight transition-colors ${
                    on
                      ? f.key === "here"
                        ? "bg-acid font-semibold text-basement"
                        : "bg-haze font-semibold text-basement"
                      : f.key === "here"
                        ? "border border-acid/45 text-acid hover:bg-acid/10"
                        : "border border-bone/20 text-bone-dim hover:text-bone"
                  }`}
                >
                  <span className="text-sm">{f.label}</span>
                  <span className="text-base font-bold">{count(f.key)}</span>
                </button>
              );
            })}
        </div>
        {!q && hint && <p className="text-sm leading-snug text-bone-dim">{hint}</p>}
        {q && <p className="text-sm text-bone-dim">Searching every entry.</p>}
        {counts.notCounted > 0 && !q && (
          <button
            type="button"
            onClick={() => pick(filter === "other" ? (readOnly ? "all" : "pending") : "other")}
            aria-pressed={filter === "other"}
            className="inline-flex min-h-11 self-start items-center text-sm font-medium text-bone-dim underline underline-offset-4 hover:text-bone"
          >
            {filter === "other"
              ? "Hide declined & duplicates"
              : `Show ${counts.notCounted} declined or duplicate ${counts.notCounted === 1 ? "entry" : "entries"}`}
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="px-4 py-4 text-[0.9375rem] text-bone-dim">
          {q
            ? `No entry matches "${query}".`
            : entries.length === 0
              ? readOnly
                ? "Nobody entered this season."
                : "Nobody has entered yet. Entries arrive from the sign-up page."
              : filter === "here"
                ? "Nobody checked in yet tonight. Tap Waiting, then Check in as each person arrives."
                : filter === "pending"
                  ? "Everyone has been drawn."
                  : "Nothing in this group."}
        </p>
      ) : (
        <ul className="flex flex-col">
          {filtered.map((e) => (
            <SignupRow
              key={e.id}
              entry={e}
              canDelete={canDelete}
              nightKey={nightKey}
              nowMs={nowMs}
              drawFor={drawFor}
              readOnly={readOnly}
              // On the Drawn tab every row is drawn: saying so on each one
              // only squeezes the names.
              showStatus={Boolean(q) || filter !== "drawn"}
              onDrawn={(id) => setJustDrawn((list) => (list.includes(id) ? list : [...list, id]))}
            />
          ))}
        </ul>
      )}
    </>
  );
}
