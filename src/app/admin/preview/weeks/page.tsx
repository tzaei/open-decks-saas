
import { ownerOnly } from "../../OwnerOnly";
import { WeekSchedule, groupIntoWeeks } from "@/components/WeekSchedule";
import { WeekForm, type Week } from "../../weeks/WeekForm";
import { weekWindowFor } from "@/lib/week-window";
import { requestNow } from "@/lib/request-now";
import type { WarehouseEvent } from "@/lib/types";

/**
 * A preview of the two-nights-a-week calendar, on made-up rows.
 *
 * The events it draws do not exist yet and the migration that would create
 * them has not been run, so this reads from a fixture rather than the
 * database. That keeps the proposal reviewable without committing the season
 * to it: nothing here changes what the public site shows.
 */
export const dynamic = "force-dynamic";

const at = (iso: string) => new Date(iso).toISOString();

const PROPOSED: WarehouseEvent[] = [
  {
    id: "w2-wed",
    slug: "open-decks-week2-wed",
    kind: "lottery",
    label: "Week 2 · Night 1",
    tagline: "Names out of the hat.",
    round_number: 2,
    starts_at: at("2026-08-12T20:00:00-06:00"),
    doors_at: at("2026-08-12T20:00:00-06:00"),
    room: "The Warehouse",
    status: "scheduled",
  },
  {
    id: "w2-thu",
    slug: "open-decks-week2-thu",
    kind: "lottery",
    label: "Week 2 · Night 2",
    tagline: "Second night of the week.",
    round_number: 2,
    starts_at: at("2026-08-13T20:00:00-06:00"),
    doors_at: at("2026-08-13T20:00:00-06:00"),
    room: "The Warehouse",
    status: "scheduled",
  },
  {
    id: "w3-wed",
    slug: "open-decks-week3-wed",
    kind: "lottery",
    label: "Week 3 · Night 1",
    tagline: "Names out of the hat.",
    round_number: 3,
    starts_at: at("2026-08-19T20:00:00-06:00"),
    doors_at: at("2026-08-19T20:00:00-06:00"),
    room: "The Warehouse",
    status: "scheduled",
  },
  {
    id: "w3-thu",
    slug: "open-decks-week3-thu",
    kind: "lottery",
    label: "Week 3 · Night 2",
    tagline: "Second night of the week.",
    round_number: 3,
    starts_at: at("2026-08-20T20:00:00-06:00"),
    doors_at: at("2026-08-20T20:00:00-06:00"),
    room: "The Warehouse",
    status: "scheduled",
  },
  {
    id: "w4-wed",
    slug: "open-decks-week4-wed",
    kind: "lottery",
    label: "Week 4 · Night 1",
    tagline: "Names out of the hat.",
    round_number: 4,
    starts_at: at("2026-08-26T20:00:00-06:00"),
    doors_at: at("2026-08-26T20:00:00-06:00"),
    room: "The Warehouse",
    status: "scheduled",
  },
  {
    id: "w4-thu",
    slug: "open-decks-week4-thu",
    kind: "lottery",
    label: "Week 4 · Night 2",
    tagline: "Second night of the week.",
    round_number: 4,
    starts_at: at("2026-08-27T20:00:00-06:00"),
    doors_at: at("2026-08-27T20:00:00-06:00"),
    room: "The Warehouse",
    status: "scheduled",
  },
] as WarehouseEvent[];

/** Rows as migration 0020 would create them: default clock, bonus off. */
const SAMPLE_WEEKS: Week[] = [
  ["2026-08-12", 2],
  ["2026-08-19", 3],
].map(([weekOf, round]) => {
  const w = weekWindowFor(`${weekOf}T20:00:00-06:00`);
  return {
    week_of: weekOf as string,
    round_number: round as number,
    label: `Week ${round}`,
    voting_opens_at: w.opens,
    voting_closes_at: w.closes,
    bonus_enabled: false,
    bonus_amount_cents: 0,
    bonus_label: null,
  };
});

export default async function WeeksPreview() {
  // Open on a developer's own machine, gated everywhere else. This page draws
  // invented rows and exists to be looked at before anything is committed to.
  if (process.env.NODE_ENV !== "development") {
    const blocked = await ownerOnly("/admin/preview/weeks", "Week previews");
    if (blocked) return blocked;
  }

  const weeks = groupIntoWeeks(PROPOSED);
  const now = await requestNow();

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-10">
      <p className="text-sm font-semibold text-gold">Proposal · not live</p>
      <h1 className="mt-2 text-[length:var(--text-title)] text-bone">
        Two nights a week
      </h1>
      <p className="mt-3 max-w-prose leading-relaxed text-bone-dim">
        Wednesday and Thursday feed one board. Voting opens Friday 9:00 AM and
        closes Monday 9:00 AM. Nothing below exists in the database yet.
      </p>

      <div className="mt-8">
        <WeekSchedule weeks={weeks} now={now} />
      </div>

      <h2 className="mt-14 text-[length:var(--text-title)] text-bone">
        Staff controls
      </h2>
      <p className="mt-3 max-w-prose leading-relaxed text-bone-dim">
        The same form the Weeks tab would show. The window and the bonus are
        both editable; the bonus is off unless somebody turns it on. Saving a
        changed window moves every competitor in that week onto it.
      </p>

      <div className="mt-6 flex flex-col gap-4">
        {SAMPLE_WEEKS.map((week) => (
          <WeekForm key={week.week_of} week={week} now={now} />
        ))}
      </div>
    </div>
  );
}
