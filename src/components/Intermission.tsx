import Link from "next/link";
import type { ScheduledWeek } from "./WeekSchedule";

/**
 * The page between nights.
 *
 * Every window closes at the same instant, and from that moment the board is
 * a result rather than a contest — but it was still sitting in the spot the
 * page reserves for "vote now", under a heading asking for votes nobody can
 * cast. Twelve o'clock turned the front page into a scoreboard for a race
 * that had finished.
 *
 * Between nights the page has one job again: get the next room full. So the
 * standings step aside for the sign-up call, and the week that just ended
 * gets a door through to its own results rather than the whole homepage.
 *
 * Automatic, keyed on facts the site already maintains — no live window, and
 * a lottery night still on the calendar. It flips itself at midnight and
 * flips back the moment a name is drawn, with nobody to remember either.
 */
export function Intermission({
  week,
  weekLabel,
}: {
  /** The next week to be drawn, with every night it runs. */
  week: ScheduledWeek;
  /** "Week 1", when a week has just finished. */
  weekLabel: string | null;
}) {
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-US", {
      timeZone: "America/Denver",
      hour: "numeric",
      minute: "2-digit",
    });
  const stamp = (iso: string) =>
    `${new Date(iso).toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
    })} at ${clock(iso)}`;

  const twoNights = week.nights.length > 1;

  return (
    <div className="rounded-2xl border border-smoke-2 bg-smoke px-6 py-12 text-center sm:px-10 sm:py-16">
      <p className="label-mono text-acid">Between weeks</p>

      <h2 className="mx-auto mt-3 max-w-[16ch] text-balance text-[length:var(--text-display)] leading-[1.04] text-bone sm:max-w-none sm:leading-[0.9]">
        Voting is closed
      </h2>

      {/* Two sentences, two lines. Run together they read as one thought,
          and the second one — what happens next — is the reason anybody is
          still reading. */}
      <p className="mx-auto mt-5 max-w-prose leading-relaxed text-bone-dim">
        {weekLabel
          ? `${weekLabel} is finished and the counts are final.`
          : "This round is finished."}
      </p>
      <p className="mx-auto mt-2 max-w-prose leading-relaxed text-bone-dim">
        Week {week.number} runs {twoNights ? "two nights" : "one night"}, and you
        have to be in the room to be drawn.
      </p>

      {/* The nights and the window, laid out rather than buried in a sentence.
          This panel used to name a single date, which was right when a week
          was a night: with two, whoever reads it needs to know both of them
          and when the voting they lead to actually happens. */}
      <div className="mx-auto mt-7 max-w-md text-left">
        <ol className="flex flex-col gap-2">
          {week.nights.map((night, i) => (
            <li
              key={night.id}
              className="flex items-baseline justify-between gap-4 rounded-lg border border-smoke-2 bg-basement px-4 py-3"
            >
              <span className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-acid">
                Night {i + 1}
              </span>
              <span className="text-right text-sm text-bone">
                {day(night.starts_at)}
                <span className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-bone-dim">
                  Doors {clock(night.doors_at ?? night.starts_at)}
                </span>
              </span>
            </li>
          ))}
        </ol>

        <p className="mt-3 rounded-lg border border-gold/30 bg-gold/[0.07] px-4 py-3 text-sm leading-relaxed text-bone">
          Voting for week {week.number} opens{" "}
          <strong className="font-semibold text-gold">
            {stamp(week.opens)}
          </strong>{" "}
          and closes{" "}
          <strong className="font-semibold text-gold">
            {stamp(week.closes)}
          </strong>
          {twoNights ? ", with both nights on one board." : "."}
        </p>
      </div>

      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <Link
          href="/signup"
          className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-haze px-8 font-mono text-[0.72rem] font-bold uppercase tracking-[0.18em] text-basement transition-opacity hover:opacity-90 sm:w-auto"
        >
          Enter the draw
        </Link>

        {weekLabel && (
          <Link
            href="/djs"
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-gold/50 bg-gold/[0.07] px-8 font-mono text-[0.72rem] font-bold uppercase tracking-[0.18em] text-gold transition-colors hover:bg-gold hover:text-basement sm:w-auto"
          >
            See {weekLabel} results
            <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>

    </div>
  );
}
