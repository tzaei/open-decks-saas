import { SubmitButton } from "../SubmitButton";
import { Panel } from "../Chrome";
import { saveWeek } from "./actions";

const input =
  "w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-sm text-bone outline-none focus:border-haze";
const label =
  "block text-sm text-bone-dim font-medium";

export type Week = {
  week_of: string;
  round_number: number | null;
  label: string | null;
  voting_opens_at: string;
  voting_closes_at: string;
  bonus_enabled: boolean;
  bonus_amount_cents: number;
  bonus_label: string | null;
};

/**
 * A `datetime-local` value in venue time.
 *
 * The input carries no timezone, so the string handed to it has to already be
 * the wall clock staff expect. Formatting through Denver and reassembling is
 * what stops a deadline drifting six hours every time somebody opens the form
 * and saves it without touching anything.
 */
export function denverLocal(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Denver",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** One week's controls: its clock, and whether it carries a bonus. */
export function WeekForm({ week, now }: { week: Week; now: number }) {
  const open = new Date(week.voting_opens_at).getTime() <= now;
  const closed = new Date(week.voting_closes_at).getTime() <= now;
  const live = open && !closed;

  return (
    <Panel key={week.week_of}>
              <form action={saveWeek} className="flex flex-col gap-5">
                <input type="hidden" name="week_of" value={week.week_of} />

                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h3 className="font-display text-[1.4rem] font-extrabold uppercase text-bone">
                    {week.label ?? `Week ${week.round_number ?? ""}`}
                  </h3>
                  <p className="text-sm font-medium">
                    {closed ? (
                      <span className="text-bone-dim">
                        Finished · closed {when(week.voting_closes_at)}
                      </span>
                    ) : live ? (
                      <span className="text-acid">
                        Voting open · closes {when(week.voting_closes_at)}
                      </span>
                    ) : (
                      <span className="text-gold">
                        Opens {when(week.voting_opens_at)}
                      </span>
                    )}
                  </p>
                </div>

                {/* Editing a window that has already run cannot un-send the
                    emails or un-publish the board, so say so rather than
                    quietly allowing it. */}
                {closed && (
                  <p className="rounded-lg border border-gold/30 bg-gold/[0.06] px-3 py-2 text-sm leading-relaxed text-bone">
                    This week is over and its results have been published.
                    Changing the window now moves a deadline that has already
                    passed.
                  </p>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={label} htmlFor={`opens-${week.week_of}`}>
                      Voting opens (venue time)
                    </label>
                    <input
                      id={`opens-${week.week_of}`}
                      className={`${input} mt-1.5`}
                      type="datetime-local"
                      name="voting_opens_at"
                      defaultValue={denverLocal(week.voting_opens_at)}
                      required
                    />
                  </div>
                  <div>
                    <label className={label} htmlFor={`closes-${week.week_of}`}>
                      Voting closes (venue time)
                    </label>
                    <input
                      id={`closes-${week.week_of}`}
                      className={`${input} mt-1.5`}
                      type="datetime-local"
                      name="voting_closes_at"
                      defaultValue={denverLocal(week.voting_closes_at)}
                      required
                    />
                  </div>
                </div>

                <fieldset className="rounded-lg border border-bone/10 px-4 py-3">
                  <legend className={`${label} px-1`}>Bonus</legend>

                  <label className="flex items-center gap-2.5 text-sm text-bone">
                    <input
                      type="checkbox"
                      name="bonus_enabled"
                      defaultChecked={week.bonus_enabled}
                      className="h-4 w-4 accent-gold"
                    />
                    This week carries a bonus
                  </label>

                  <p className="mt-1.5 text-sm leading-relaxed text-bone-dim">
                    Off by default. Turn it on and it shows on the board and on
                    the winner&rsquo;s card, exactly the way week one&rsquo;s
                    $250 did. Both nights compete for it together.
                  </p>

                  <div className="mt-3 grid gap-3 sm:grid-cols-[8rem_1fr]">
                    <div>
                      <label className={label} htmlFor={`amt-${week.week_of}`}>
                        Amount ($)
                      </label>
                      <input
                        id={`amt-${week.week_of}`}
                        className={`${input} mt-1.5`}
                        type="number"
                        min="0"
                        step="25"
                        name="bonus_amount"
                        defaultValue={Math.round(week.bonus_amount_cents / 100)}
                      />
                    </div>
                    <div>
                      <label className={label} htmlFor={`blab-${week.week_of}`}>
                        What to call it
                      </label>
                      <input
                        id={`blab-${week.week_of}`}
                        className={`${input} mt-1.5`}
                        type="text"
                        name="bonus_label"
                        placeholder={`Week ${week.round_number ?? ""} bonus`}
                        defaultValue={week.bonus_label ?? ""}
                      />
                    </div>
                  </div>
                </fieldset>

                <div>
                  <SubmitButton>Save week</SubmitButton>
                </div>
              </form>
            </Panel>
  );
}
