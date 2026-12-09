import "server-only";

import { knockoutBracket } from "./knockout-data";
import {
  knockoutResultLetters,
  outcomeFor,
  type KnockoutLetter,
  type KnockoutOutcome,
  type KnockoutScore,
} from "./knockout-results-email";
import { nightLong } from "./last-night-email";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * One knockout night's results, resolved into a letter each.
 *
 * The same shape the challenger results use: one function that turns the
 * database into the letters, so the review page and the send read identical
 * rows. A preview built from a second query is a preview of a different email.
 *
 * Read live every time. A score can still be corrected after publishing, and
 * the letter has to carry whatever the board is carrying at the moment it is
 * sent, never a copy taken earlier.
 */

export type KnockoutResultsPlan = {
  /** The night these letters are about, as it is labeled on the calendar. */
  label: string;
  eventId: string | null;
  letters: KnockoutLetter[];
  /** How many of each letter is about to go out, for the review page. */
  counts: Record<KnockoutOutcome, number>;
  /** Competitors with no address on file, who therefore get nothing. */
  missing: string[];
  /** Whoever has already had this letter, by lowercased address. */
  alreadySent: Set<string>;
  /** The night is published, so the numbers in these letters are public. */
  published: boolean;
  /** Nothing has been called yet, so there is nothing to write about. */
  uncalled: boolean;
};

const NIGHTS = {
  1: { label: "Knockout Round One", ledger: "knockout_results_1" },
  2: { label: "Knockout Round Two", ledger: "knockout_results_2" },
} as const;

export type KnockoutNightNumber = keyof typeof NIGHTS;

export function knockoutLedgerKind(night: KnockoutNightNumber): string {
  return NIGHTS[night].ledger;
}

export async function knockoutResultsPlan(
  night: KnockoutNightNumber,
): Promise<KnockoutResultsPlan> {
  const spec = NIGHTS[night];
  const supabase = createSupabaseAdminClient();

  const [bracket, { data: events, error: eventError }] = await Promise.all([
    knockoutBracket(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .in("label", [
        "Knockout Round One",
        "Knockout Round Two",
        "Knockout Round Three",
      ]),
  ]);

  /*
   * A read that failed is not a night that was never played.
   *
   * An empty answer here would read as "nobody has been called yet", which is
   * the same answer a night that has not happened gives. Telling thirty
   * competitors nothing happened, or worse writing letters from blanks, is the
   * version of this that does not get caught.
   */
  if (eventError) throw new Error(`could not read the calendar: ${eventError.message}`);

  const at = (label: string) => (events ?? []).find((e) => e.label === label);
  const event = at(spec.label);
  const otherHalf = at(night === 1 ? "Knockout Round Two" : "Knockout Round One");
  const nextRound = at("Knockout Round Three");

  const matches = bracket.nights.find((n) => n.night === night)?.matches ?? [];
  if (matches.length === 0) {
    throw new Error(`no matches on the bracket for ${spec.label}`);
  }

  const { data: rows, error: scoreError } = event
    ? await supabase
        .from("round_scores")
        .select(
          "dj_id, judge_1, judge_2, judge_3, crowd, advanced, arrived_at, published_at, saved, saved_published_at",
        )
        .eq("event_id", event.id as string)
    : { data: [], error: null };

  if (scoreError) throw new Error(`could not read the scores: ${scoreError.message}`);

  const byDj = new Map((rows ?? []).map((r) => [r.dj_id as string, r]));
  const published = (rows ?? []).some((r) => r.published_at);

  /*
   * Addresses come off the roster rather than off the bracket.
   *
   * The seeded field carries what the public board needs, which is a name, a
   * slug and a photograph. Nothing on the public side has any business holding
   * an address, so the send reads them here.
   */
  const ids = matches.flatMap((m) => [m.top.id, m.bottom.id]);
  const { data: djs, error: djError } = await supabase
    .from("djs")
    .select("id, booking_email")
    .in("id", ids);
  if (djError) throw new Error(`could not read the roster: ${djError.message}`);
  const emailOf = new Map(
    (djs ?? []).map((d) => [d.id as string, (d.booking_email as string | null) ?? null]),
  );

  const scores: KnockoutScore[] = matches.flatMap((match) =>
    [
      { dj: match.top, against: match.bottom },
      { dj: match.bottom, against: match.top },
    ].map(({ dj, against }) => {
      const r = byDj.get(dj.id);
      const email = emailOf.get(dj.id) ?? null;
      return {
        stageName: dj.stageName,
        slug: dj.slug,
        email: email && email.trim() !== "" ? email : null,
        photoUrl: dj.photoUrl,
        judge1: (r?.judge_1 as number | null) ?? null,
        judge2: (r?.judge_2 as number | null) ?? null,
        judge3: (r?.judge_3 as number | null) ?? null,
        crowd: (r?.crowd as number | null) ?? null,
        advanced: (r?.advanced as boolean | null) ?? null,
        // Only a published save. A letter saying "you have been saved" must
        // never go out ahead of the board saying so.
        saved: r?.saved === true && Boolean(r?.saved_published_at),
        arrived: Boolean(r?.arrived_at),
        opponent: against.stageName,
        matchNumber: match.number,
      };
    }),
  );

  /*
   * Nobody gets a letter about a match that was never called.
   *
   * A pair still waiting on a result would otherwise be written up as though
   * they both lost, since an uncalled row has `advanced` null and no score.
   */
  const called = scores.filter((s) => s.advanced !== null);
  const uncalled = called.length === 0;

  const dateOf = (e: typeof event, fallback: string) =>
    e?.starts_at ? nightLong(e.starts_at as string) : fallback;

  const letters = uncalled
    ? []
    : knockoutResultLetters(called, {
        label: spec.label,
        playedOn: dateOf(event, spec.label),
        // Only the first night has another half still to come.
        otherHalfOn: night === 1 ? dateOf(otherHalf, "the other knockout night") : null,
        nextRoundOn: dateOf(nextRound, "the next knockout round"),
      });

  const { data: ledger } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", spec.ledger);

  const counts: Record<KnockoutOutcome, number> = {
    through: 0,
    saved: 0,
    out: 0,
    no_show: 0,
  };
  for (const s of called) counts[outcomeFor(s)] += 1;

  return {
    label: spec.label,
    eventId: (event?.id as string) ?? null,
    letters,
    counts,
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
    alreadySent: new Set(
      (ledger ?? []).map((r) => String(r.email).trim().toLowerCase()),
    ),
    published,
    uncalled,
  };
}
