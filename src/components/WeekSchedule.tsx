import type { WarehouseEvent } from "@/lib/types";
import { weekWindowFor } from "@/lib/week-window";

/**
 * The calendar, once a week is two nights.
 *
 * A flat list of nights was right when there was one a week. With Wednesday
 * and Thursday both feeding the same board it stops telling the truth: two
 * separate cards read as two separate contests, and the thing a competitor
 * most needs to know — that both nights are one week with one voting window —
 * is nowhere on screen.
 *
 * So the week is the card and the nights are inside it. The window is stated
 * once, on the week, because it belongs to the week and not to either night.
 * A week with only its Wednesday booked still renders as a week, so the
 * calendar can go up before the second night is confirmed.
 */

const dayChip = (iso: string) => ({
  weekday: new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
  }),
  month: new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    month: "short",
  }),
  day: new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    day: "numeric",
  }),
});

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });

const windowLabel = (iso: string) =>
  `${new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
  })}, ${clock(iso)}`;

export type ScheduledWeek = {
  /** 1-based competition week. */
  number: number;
  /** The Wednesday, YYYY-MM-DD venue time. */
  weekOf: string;
  nights: WarehouseEvent[];
  opens: string;
  closes: string;
};

/**
 * Groups lottery nights into weeks.
 *
 * Keyed on the same Wednesday-anchored week `weekWindowFor` computes, so the
 * calendar and the voting windows can never disagree about which nights belong
 * together — a disagreement there would put a competitor on a board they never
 * played for.
 */
export function groupIntoWeeks(events: WarehouseEvent[]): ScheduledWeek[] {
  const byWeek = new Map<string, WarehouseEvent[]>();
  for (const event of events) {
    if (event.kind !== "lottery") continue;
    const { weekOf } = weekWindowFor(event.starts_at);
    byWeek.set(weekOf, [...(byWeek.get(weekOf) ?? []), event]);
  }

  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekOf, nights], i) => {
      const { opens, closes } = weekWindowFor(nights[0]!.starts_at);
      return {
        // The night's own round number when it has one, so a calendar that
        // starts part-way through the season still says "Week 3" rather than
        // counting from whatever it happens to have been handed.
        number: nights[0]!.round_number ?? i + 1,
        weekOf,
        nights: nights
          .slice()
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
        opens,
        closes,
      };
    });
}

export function WeekSchedule({
  weeks,
  now,
}: {
  weeks: ScheduledWeek[];
  /**
   * Request time, passed in.
   *
   * Defaulting this to `Date.now()` read the clock inside a component body,
   * which is neither pure nor safe under prerendering — the "voting open now"
   * state would freeze at build time. The pages that render this already read
   * the time at request time; they hand it down.
   */
  now: number;
}) {
  if (weeks.length === 0) {
    return (
      <p className="rounded-xl border border-smoke-2 bg-smoke p-6 text-center text-bone-dim">
        The schedule for the next run of nights goes up here.
      </p>
    );
  }

  return (
    <ol className="flex flex-col gap-4">
      {weeks.map((week) => {
        const done = new Date(week.closes).getTime() <= now;
        const voting =
          !done && new Date(week.opens).getTime() <= now;
        // The next week still to come, which is the one to lead with.
        const upcoming =
          !done && weeks.find((w) => new Date(w.closes).getTime() > now) === week;

        return (
          <li key={week.weekOf}>
            <article
              className={`overflow-hidden rounded-xl border ${
                done
                  ? "border-smoke-2 bg-smoke/40 opacity-60"
                  : upcoming
                    ? "border-acid/40 bg-smoke/70"
                    : "border-smoke-2 bg-smoke/70"
              }`}
            >
              {/* The week's own header: what it is, and the one clock it runs
                  on. Stated here rather than on each night, because a window
                  repeated on both nights reads as two windows. */}
              {/* A bar, not a heading.
                  Rendered in the same weight as the rows it owned, the week
                  read as the first item in a flat list rather than as the
                  thing containing the rest. Gold ties it to the week chips
                  used on the line-up, and the night count states outright that
                  there is something underneath. */}
              <header className="border-b border-gold/25 bg-gold/[0.09] px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h3 className="font-display text-[1.5rem] font-extrabold uppercase tracking-[0.02em] text-gold">
                    Week {week.number}
                  </h3>
                  <span className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-gold/70">
                    {week.nights.length}{" "}
                    {week.nights.length === 1 ? "night" : "nights"}
                  </span>
                  {voting && (
                    <span className="font-mono text-[0.6rem] font-bold uppercase tracking-[0.16em] text-acid">
                      Voting open now
                    </span>
                  )}
                  {done && (
                    <span className="font-mono text-[0.6rem] font-bold uppercase tracking-[0.16em] text-bone-dim">
                      Finished
                    </span>
                  )}
                </div>

                {/* The window, as a sentence, on its own line.
                    Squeezed onto the end of the title row it read as a
                    timestamp beside a heading. It is the rule for both nights
                    at once, and the thing most likely to be misread as "72
                    hours from the night I played", so it gets said in full. */}
                <p className="mt-1.5 text-sm leading-relaxed text-bone-dim">
                  {/* "This week", never "this night". The window belongs to
                      the week: it is one clock covering every night inside it,
                      and calling it a night's window is the exact misreading
                      the two-night format has to avoid. */}
                  Voting for this week opens{" "}
                  <strong className="font-semibold text-gold">
                    {windowLabel(week.opens)}
                  </strong>{" "}
                  and ends{" "}
                  <strong className="font-semibold text-gold">
                    {windowLabel(week.closes)}
                  </strong>
                  {week.nights.length > 1
                    ? ", with both nights combined on one board."
                    : "."}
                </p>
              </header>

              {/* The nights, hung off a rail.
                  Indenting them and running a line down the left is what makes
                  the nesting legible at a glance: without it the rows sat flush
                  with the week bar and read as siblings of it. */}
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="absolute bottom-5 left-6 top-0 w-px bg-gold/20 sm:left-7"
                />
                <ol className="divide-y divide-smoke-2">
                {week.nights.map((night, i) => {
                  const chip = dayChip(night.starts_at);
                  const played = new Date(night.starts_at).getTime() <= now;
                  return (
                    <li
                      key={night.id}
                      className="relative flex items-center gap-4 py-3 pl-12 pr-4 sm:pl-14 sm:pr-5"
                    >
                      {/* The tick that joins this row to the rail. */}
                      <span
                        aria-hidden="true"
                        className="absolute left-6 top-1/2 h-px w-4 bg-gold/20 sm:left-7"
                      />
                      <div
                        className={`flex w-14 shrink-0 flex-col items-center rounded-lg border py-1.5 ${
                          played
                            ? "border-smoke-2 text-bone-dim"
                            : "border-acid/40 text-acid"
                        }`}
                      >
                        <span className="font-mono text-[0.52rem] uppercase tracking-[0.16em]">
                          {chip.weekday}
                        </span>
                        <span className="font-display text-[1.1rem] font-extrabold leading-none">
                          {chip.day}
                        </span>
                        <span className="font-mono text-[0.5rem] uppercase tracking-[0.14em] opacity-70">
                          {chip.month}
                        </span>
                      </div>

                      <div className="min-w-0">
                        {/* Numbered by position in the week, not by whatever
                            the row is called.
                            The stored labels are a hangover from one night a
                            week - "Night Three" is the third night of the
                            season, which inside Week 3 reads as nonsense. The
                            night's place in its own week is a fact about the
                            week, so the week derives it and the calendar is
                            right whatever the labels happen to say. */}
                        {/* "Night 1" only means something when there is a
                            night 2. A week that runs once just says what it
                            is. */}
                        <p className="truncate text-[0.95rem] font-semibold text-bone">
                          {week.nights.length > 1 ? `Night ${i + 1}` : "Open Decks"}
                        </p>
                        <p className="mt-0.5 font-mono text-[0.6rem] uppercase tracking-[0.14em] text-bone-dim">
                          Doors {clock(night.doors_at ?? night.starts_at)}
                          {night.tagline ? ` · ${night.tagline}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
                </ol>
              </div>

            </article>
          </li>
        );
      })}
    </ol>
  );
}
