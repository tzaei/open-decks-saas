import type { EventKind, WarehouseEvent } from "@/lib/types";

/**
 * The season as a timeline.
 *
 * A flat list of dates reads like a spreadsheet; the point of this section is
 * that the competition has a shape — sign-up nights, then challenges, then the
 * finale. So each night gets a calendar chip on a rail, colored by what kind of
 * night it is, and the finale is allowed to look like the end of something.
 */
export function ScheduleTimeline({
  events,
  showRail = true,
  past = false,
  highlightFirst = true,
}: {
  events: WarehouseEvent[];
  showRail?: boolean;
  /**
   * Whether the first row is the next thing happening.
   *
   * It is not, once the OPEN DECKS weeks are drawn as cards above this list:
   * what is left here starts at the first challenger night, weeks away, and
   * marking it "next up" put the acid outline on the wrong night entirely.
   */
  highlightFirst?: boolean;
  /** History mode: dimmed, and nothing gets the "next up" treatment. */
  past?: boolean;
}) {
  if (events.length === 0) {
    return (
      <p className="rounded-xl border border-smoke-2 bg-smoke p-6 text-center text-bone-dim">
        The schedule for the next run of nights goes up here.
      </p>
    );
  }

  return (
    <ol className="relative flex flex-col gap-3">
      {/* The rail: one continuous line the whole season sits on. */}
      {showRail && (
        <span
          aria-hidden="true"
          className="absolute bottom-6 left-[1.85rem] top-6 hidden w-px bg-gradient-to-b from-acid/40 via-smoke-2 to-gold/40 sm:block"
        />
      )}

      {events.map((event, index) => {
        const finale = event.kind === "showdown";
        const next = highlightFirst && index === 0 && !past;

        return (
          <li key={event.id} className="relative">
            <article
              className={`flex items-stretch gap-4 rounded-xl border bg-smoke/70 p-3 transition-colors sm:gap-5 sm:p-4 ${
                past ? "opacity-55" : "hover:border-haze/30"
              } ${
                finale
                  ? "border-gold/40 bg-gradient-to-r from-gold/[0.07] to-transparent"
                  : next
                    ? "border-acid/40"
                    : "border-smoke-2"
              }`}
            >
              {/* Calendar chip — the date as an object, not a sentence. */}
              <div
                className={`relative z-10 flex w-14 shrink-0 flex-col items-center justify-center rounded-lg border py-2 sm:w-16 ${
                  finale
                    ? "border-gold/40 bg-basement text-gold"
                    : next
                      ? "border-acid/40 bg-basement text-acid"
                      : "border-smoke-2 bg-basement text-bone"
                }`}
              >
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.18em] opacity-75">
                  {month(event.starts_at)}
                </span>
                <span className="font-display text-2xl font-extrabold leading-none sm:text-[1.75rem]">
                  {day(event.starts_at)}
                </span>
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-center">
                <p
                  className={`font-mono text-[0.58rem] uppercase tracking-[0.2em] ${accent(event.kind)}`}
                >
                  {next && "Next up · "}
                  {kindLabel(event)}
                  {event.round_number && !finale ? ` · Week ${event.round_number}` : ""}
                </p>

                <h3
                  className={`mt-1.5 leading-tight ${finale ? "text-[1.35rem] text-gold sm:text-[1.6rem]" : "text-[1.15rem] text-bone sm:text-[1.3rem]"}`}
                >
                  {event.label}
                </h3>

                {event.tagline && (
                  <p className="mt-1.5 text-sm leading-relaxed text-bone-dim">
                    {event.tagline}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-col items-end justify-center">
                <span className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
                  {weekday(event.starts_at)}
                </span>
                <span className="mt-1 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim">
                  8 PM, 2 AM
                </span>
              </div>
            </article>
          </li>
        );
      })}
    </ol>
  );
}

const MONTH = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  month: "short",
});
const DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  day: "numeric",
});
const WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  weekday: "short",
});

const month = (when: string) => MONTH.format(new Date(when));
const day = (when: string) => DAY.format(new Date(when));
const weekday = (when: string) => WEEKDAY.format(new Date(when));

function kindLabel(event: WarehouseEvent): string {
  switch (event.kind) {
    case "lottery":
      return "Sign-up & draw";
    case "challenger":
      return event.label.startsWith("Knockout") ? "Knockout bracket" : "Challenger night";
    case "showdown":
      return "The final";
    case "showcase":
      return "Showcase";
    default:
      return "Special";
  }
}

function accent(kind: EventKind): string {
  switch (kind) {
    case "challenger":
      return "text-haze";
    case "showdown":
      return "text-gold";
    default:
      return "text-acid";
  }
}
