"use client";

import { useState } from "react";

type Row = {
  id: string;
  name: string;
  slug: string;
  status: string;
  /**
   * Everything about this DJ worth typing into a search box, lowercased and
   * joined. Staff look people up by whatever they happen to remember — a real
   * name off an ID at the door, an email from a message, a genre — and matching
   * only the stage name meant the box failed exactly when it was needed.
   */
  haystack: string;
  node: React.ReactNode;
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "draft", label: "Draft" },
  { key: "eliminated", label: "Out" },
] as const;

/**
 * Search and status filters over the roster.
 *
 * By the back half of the competition this list is dozens of names long and the
 * only two questions staff ever ask of it are "where is this person" and "who
 * is still in" — both of which were scrolling problems. `Out` folds eliminated
 * and withdrawn together, because from the floor they are the same thing.
 */
export function RosterList({ rows, initialQuery = "" }: { rows: Row[]; initialQuery?: string }) {
  // Prefilled from ?find= when another page (On the board) links to one DJ.
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<string>("all");

  const q = query.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    const matchesQuery =
      !q ||
      r.name.toLowerCase().includes(q) ||
      r.slug.toLowerCase().includes(q) ||
      r.haystack.includes(q);
    const matchesFilter =
      filter === "all" ||
      (filter === "eliminated"
        ? r.status === "eliminated" || r.status === "withdrawn"
        : r.status === filter);
    return matchesQuery && matchesFilter;
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-bone/10 p-3 sm:px-4">
        <input
          type="search"
          placeholder="Search by name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-11 min-w-[200px] flex-1 rounded-full border border-bone/15 bg-basement px-4 py-2.5 text-base text-bone outline-none placeholder:text-bone-dim/70 focus:border-haze"
        />
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              aria-pressed={filter === f.key}
              className={`min-h-11 rounded-full px-3.5 text-[0.9375rem] transition-colors ${
                filter === f.key
                  ? "bg-haze font-semibold text-basement"
                  : "border border-bone/20 text-bone-dim hover:text-bone"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="px-4 py-4 text-[0.9375rem] text-bone-dim">
          {q ? `No DJ matches "${query}".` : filter === "all" ? "Nobody drawn yet this season." : "Nobody in this group."}
        </p>
      ) : (
        <ul className="divide-y divide-bone/10">
          {filtered.map((r) => r.node)}
        </ul>
      )}
    </>
  );
}
