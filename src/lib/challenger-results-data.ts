import "server-only";

import { challengerPlan } from "./challenger-data";
import {
  challengerResultLetters,
  rankNight,
  type ChallengerResultLetter,
  type ChallengerScore,
  type Ranked,
} from "./challenger-results-email";
import { nightLong } from "./last-night-email";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * One challenger night's results, resolved into twenty letters.
 *
 * The same shape the challenger letters use: one function that turns the
 * database into the letters, so the review page and the send read identical
 * rows. A preview built from a second query is a preview of a different email.
 *
 * Read live every time. A score can still be corrected after publishing, and
 * the letter has to carry whatever the board is carrying at the moment it is
 * sent — never a copy taken earlier.
 */

export type ResultsPlan = {
  /** The night these letters are about, as it is labeled on the calendar. */
  label: string;
  eventId: string | null;
  ranked: Ranked[];
  letters: ChallengerResultLetter[];
  /** Competitors with no address on file, who therefore get nothing. */
  missing: string[];
  /** Whoever has already had this letter, by lowercased address. */
  alreadySent: Set<string>;
  /** The night is published, so the numbers in these letters are public. */
  published: boolean;
  /** Nothing has been scored yet, so there is nothing to write about. */
  unscored: boolean;
};

/** Which of the two challenger nights, and what follows it. */
const NIGHTS = {
  1: { label: "Challenger Week 1", group: "night1", ledger: "results_c1" },
  2: { label: "Challenger Week 2", group: "night2", ledger: "results_c2" },
} as const;

export type ChallengerNightNumber = keyof typeof NIGHTS;

export function resultsLedgerKind(night: ChallengerNightNumber): string {
  return NIGHTS[night].ledger;
}

export async function challengerResultsPlan(
  night: ChallengerNightNumber,
): Promise<ResultsPlan> {
  const spec = NIGHTS[night];
  const supabase = createSupabaseAdminClient();

  const [plan, { data: event, error: eventError }] = await Promise.all([
    challengerPlan(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .eq("label", spec.label)
      .maybeSingle(),
  ]);

  /*
   * A read that failed is not a night that was never scored.
   *
   * These queries used to drop their errors, so a momentary failure came back
   * as no rows, and no rows reads here as "nobody has been scored yet" — the
   * same answer as a night that has not happened. It was caught by the send
   * refusing to run on a published night whose twenty scores had been on the
   * public board for two days. Silently telling twenty competitors they were
   * unscored is the version of this that does not get caught, so the empty
   * answer now has to be a real one.
   */
  if (eventError) throw new Error(`could not read the calendar: ${eventError.message}`);

  const field = plan.assigned.filter((a) => a.group === spec.group);

  // Same reasoning one level up: the twenty names on this night are settled,
  // so an empty field means the standings did not load, not that nobody is
  // playing. Loud, rather than an empty page that looks like an answer.
  if (field.length === 0) {
    throw new Error(`no field for ${spec.label} — the standings did not load`);
  }

  const { data: rows, error: scoreError } = event
    ? await supabase
        .from("round_scores")
        .select("dj_id, judge_1, judge_2, judge_3, crowd, guests, published_at, no_show")
        .eq("event_id", event.id as string)
    : { data: [], error: null };

  if (scoreError) throw new Error(`could not read the scores: ${scoreError.message}`);

  const byDj = new Map((rows ?? []).map((r) => [r.dj_id as string, r]));
  const published = (rows ?? []).some((r) => r.published_at);

  /*
   * Nobody who was not there gets a letter.
   *
   * A withdrawal and a no-show both come out of `rankNight` with nothing in
   * any column, which the letter would faithfully report as "you finished on
   * 0 points" — a scoreline for a set that never happened, sent to somebody
   * who already knows they were not there. They are on the board, marked for
   * what they are; that is the whole of what the competition has to say to
   * them about this night.
   */
  const playing = field.filter(
    (f) => !f.withdrawn && !byDj.get(f.id)?.no_show,
  );

  const scores: ChallengerScore[] = playing.map((f) => {
    const s = byDj.get(f.id);
    return {
      stageName: f.stageName,
      slug: f.slug,
      email: f.email,
      photoUrl: f.photoUrl,
      judge1: (s?.judge_1 as number | null) ?? null,
      judge2: (s?.judge_2 as number | null) ?? null,
      judge3: (s?.judge_3 as number | null) ?? null,
      crowd: (s?.crowd as number | null) ?? null,
      guests: (s?.guests as number | null) ?? null,
    };
  });

  /*
   * The other night's date, so the letter can say what follows.
   *
   * After the second night there is no third: the letter then points at the
   * bracket being drawn rather than at another Wednesday. Taken from the
   * calendar so a moved night moves in twenty emails without anyone
   * remembering this file exists.
   */
  const { data: otherEvent } = await supabase
    .from("events")
    .select("starts_at")
    .eq("label", night === 1 ? "Challenger Week 2" : "Challenger Week 1")
    .maybeSingle();

  const { data: ledger } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", spec.ledger);

  const anyScored = scores.some(
    (s) =>
      s.judge1 !== null ||
      s.judge2 !== null ||
      s.judge3 !== null ||
      s.crowd !== null ||
      s.guests !== null,
  );

  const letters = anyScored
    ? challengerResultLetters(scores, {
        label: spec.label,
        secondNightOn: otherEvent?.starts_at
          ? nightLong(otherEvent.starts_at as string)
          : "The second Challenger Night",
        playedOn: event?.starts_at
          ? shortNight(event.starts_at as string)
          : spec.label,
      })
    : [];

  return {
    label: spec.label,
    eventId: (event?.id as string) ?? null,
    ranked: anyScored ? rankNight(scores) : [],
    letters,
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
    alreadySent: new Set(
      (ledger ?? []).map((r) => (r.email as string).trim().toLowerCase()),
    ),
    published,
    unscored: !anyScored,
  };
}

/** "WED SEP 2", for the small line under the artwork. */
function shortNight(iso: string): string {
  return new Date(iso)
    .toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "America/Denver",
    })
    .replace(/,/g, "");
}
