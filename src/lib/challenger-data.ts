import "server-only";

import { assignChallengerGroups, type Assigned, type Competitor } from "./challenger-groups";
import { challengerLetters, type ChallengerContext, type ChallengerLetter } from "./challenger-email";
import { djPhoto } from "./dj-photo";
import { createSupabaseAdminClient } from "./supabase/server";
import { mailablePhoto } from "./voting-open-email";

// Photo links saved with a full address (Tavern saved its own) are made
// relative, so they work on any venue's site.
const ORIGIN = /^https?:\/\/[^/]+/;

/**
 * The challenger field, resolved from the board.
 *
 * One place that turns the database into assigned competitors and their
 * letters, so the review page and the send read the same thing. A preview
 * built from a second query is a preview of a different email.
 *
 * Read live every time. The groups follow the standings, and the standings can
 * still move — a door correction, a withdrawal, a competitor returned to the
 * hat — right up until the send.
 */

export type ChallengerPlan = {
  assigned: Assigned[];
  letters: ChallengerLetter[];
  ctx: ChallengerContext | null;
  /** Competitors with no address, who therefore get nothing. */
  missing: string[];
  /** True when the calendar has the three nights the letters name. */
  ready: boolean;
};

export async function challengerPlan(
  /** The advancement rule, once the venue has given one. */
  advancement: string | null = null,
): Promise<ChallengerPlan> {
  const supabase = createSupabaseAdminClient();

  const [{ data: weeks }, { data: djs }, { data: tallies }, { data: events }] =
    await Promise.all([
      supabase.from("competition_weeks").select("week_of, label, voting_closes_at"),
      supabase
        .from("djs")
        .select(
          "id, stage_name, slug, booking_email, photo_url, press_photo_url, default_photo_id, voting_closes_at, challenger_group, withdrawn_at",
        )
        .eq("status", "active")
        // Challenger nights were Season 1's format. Season 2's live DJs share
        // the table and are "active" too; they are not in this field, and
        // their votes are not Season 1 votes.
        .eq("season", 1),
      supabase.from("vote_tallies").select("dj_id, total_votes"),
      supabase
        .from("events")
        .select("label, kind, starts_at, doors_at")
        .neq("kind", "lottery")
        .order("starts_at"),
    ]);

  const tally = new Map((tallies ?? []).map((t) => [t.dj_id, Number(t.total_votes)]));
  const byClose = new Map(
    (weeks ?? []).map((w) => [w.voting_closes_at as string, w]),
  );

  const field: Competitor[] = (djs ?? [])
    .map((dj): Competitor | null => {
      const placedOn = (dj.challenger_group as
        | "night1"
        | "night2"
        | "bracket"
        | null) ?? null;
      const week = byClose.get(dj.voting_closes_at as string);
      /*
       * A hand-placed competitor needs no week.
       *
       * That is the whole point of placing them: they were activated by the
       * venue rather than drawn, so there is no OPEN DECKS week behind them
       * and the usual "no week, not a competitor" filter would drop them.
       */
      if (!week && !placedOn) return null;
      return {
        id: dj.id as string,
        stageName: dj.stage_name as string,
        slug: dj.slug as string,
        email: (dj.booking_email as string | null) ?? null,
        photoUrl: mailablePhoto(
          djPhoto({
            id: dj.id as string,
            stage_name: dj.stage_name as string,
            slug: dj.slug as string,
            photo_url: dj.photo_url as string | null,
            press_photo_url: dj.press_photo_url as string | null,
            default_photo_id: (dj.default_photo_id as string | null) ?? null,
          }),
        ),
        votes: tally.get(dj.id) ?? 0,
        weekLabel: (week?.label as string) ?? "",
        // Hand-placed competitors are keyed on their own id so they cannot
        // join, or disturb, anybody else's week ranking.
        weekOf: (week?.week_of as string) ?? `placed:${dj.id}`,
        placedOn,
        withdrawn: Boolean(dj.withdrawn_at),
      };
    })
    .filter((c): c is Competitor => c !== null);

  const assigned = assignChallengerGroups(field);

  /*
   * The three nights the letters name, taken from the calendar in order.
   *
   * Not written down here: the dates belong to the events table, and a night
   * moved in the panel has to move in sixty-six emails without anyone
   * remembering to come back to this file.
   */
  const rounds = events ?? [];
  const ctx: ChallengerContext | null =
    rounds.length >= 3
      ? {
          night1: {
            startsAt: rounds[0]!.starts_at as string,
            doorsAt: (rounds[0]!.doors_at as string) ?? (rounds[0]!.starts_at as string),
          },
          night2: {
            startsAt: rounds[1]!.starts_at as string,
            doorsAt: (rounds[1]!.doors_at as string) ?? (rounds[1]!.starts_at as string),
          },
          knockoutsStart: {
            startsAt: rounds[2]!.starts_at as string,
            doorsAt: (rounds[2]!.doors_at as string) ?? (rounds[2]!.starts_at as string),
          },
          advancement,
        }
      : null;

  const letters = ctx ? challengerLetters(assigned, ctx) : [];

  return {
    assigned,
    letters,
    ctx,
    missing: letters.filter((l) => !l.to).map((l) => l.stageName),
    ready: ctx !== null && letters.length > 0,
  };
}

export type ChallengerBoardRow = {
  slug: string;
  stageName: string;
  photoUrl: string | null;
  /** Where they finished in their OPEN DECKS week, for the secondary line. */
  /**
   * Why they are greyed out, if they are.
   *
   * `withdrawn` is out of the competition; `no_show` is on the bill for this
   * night and did not turn up. Both stay on the board and neither is ranked.
   */
  out: "withdrawn" | "no_show" | null;
  /** Null for a competitor the venue placed by hand, who ran no week. */
  weekLabel: string | null;
  place: number | null;
  field: number | null;
  /** Judges plus door points, or null while the night is unscored. */
  total: number | null;
  judges: number | null;
  /** The judges' crowd mark, already inside judges_total. */
  crowd: number | null;
  /** Heads through the door. */
  guests: number | null;
  /** What those guests are worth: two points a head. */
  doorPoints: number | null;
};

/**
 * The field for one challenger night, with whatever has been scored.
 *
 * Shown on the front page before the night happens, which is the point: the
 * twenty names are already decided, and a board that only appears after the
 * fact gives nobody a reason to come. Totals read "—" until staff publish the
 * night, so the list is an announcement first and a scoreboard second.
 *
 * Ordered by score once there is one, and by their OPEN DECKS placing before
 * that. Ordering an unscored night by anything else would invent a ranking.
 */
export async function challengerBoard(
  night: 1 | 2,
): Promise<{
  rows: ChallengerBoardRow[];
  scored: boolean;
  /**
   * The night has been played and nothing is published yet.
   *
   * The gap between the last set and the scores going up is an hour or two
   * with twenty competitors and a room full of their people refreshing the
   * page. A board of dashes with no explanation reads as broken, or worse as
   * a result of nothing.
   */
  awaitingScores: boolean;
}> {
  const plan = await challengerPlan();
  const group = night === 1 ? "night1" : "night2";
  const startsAt =
    night === 1 ? plan.ctx?.night1.startsAt : plan.ctx?.night2.startsAt;
  const field = plan.assigned.filter((a) => a.group === group);
  if (field.length === 0) return { rows: [], scored: false, awaitingScores: false };

  let scores = new Map<
    string,
    {
      judges: number | null;
      crowd: number | null;
      guests: number | null;
      doorPoints: number | null;
      total: number | null;
      noShow: boolean;
    }
  >();
  try {
    const supabase = createSupabaseAdminClient();
    /*
     * Two reads, because they answer at different times.
     *
     * The view only shows a published night, which is right for scores. A
     * no-show is not a score: it is known the moment somebody fails to turn
     * up, and the board should grey them out that evening rather than three
     * hours later when the night is published.
     */
    const [{ data }, { data: flags }] = await Promise.all([
      supabase
        .from("public_round_scores")
        .select("dj_id, judges_total, crowd, guests, door_points, total")
        // This night's scores only. Without it every later knockout row for the
        // same DJ landed on the board, and whichever came back last won.
        .eq("event_label", night === 1 ? "Challenger Week 1" : "Challenger Week 2")
        .in("dj_id", field.map((f) => f.id)),
      supabase
        .from("round_scores")
        .select("dj_id, no_show, events!inner(label)")
        .eq("no_show", true)
        // A no-show on a later knockout night is not a no-show on this one.
        .eq("events.label", night === 1 ? "Challenger Week 1" : "Challenger Week 2")
        .in("dj_id", field.map((f) => f.id)),
    ]);
    const noShows = new Set((flags ?? []).map((r) => r.dj_id as string));
    scores = new Map(
      (data ?? []).map((r) => [
        r.dj_id as string,
        {
          judges: r.judges_total as number | null,
          crowd: r.crowd as number | null,
          guests: r.guests as number | null,
          doorPoints: r.door_points as number | null,
          total: r.total as number | null,
          noShow: noShows.has(r.dj_id as string),
        },
      ]),
    );
    for (const id of noShows) {
      if (!scores.has(id)) {
        scores.set(id, {
          judges: null,
          crowd: null,
          guests: null,
          doorPoints: null,
          total: null,
          noShow: true,
        });
      }
    }
  } catch {
    // Before migration 0024 the view does not exist. An unscored board is the
    // correct answer then, and is what the page would show anyway.
  }

  /*
   * Back to a same-origin path for the web.
   *
   * `photoUrl` on an assigned row is built for email, where a picture has to
   * carry the full origin and ask the watermarker for a small plate. The image
   * optimiser refuses a remote host it has not been told about, so on the site
   * the same photo has to be a relative path — which it already is underneath.
   */
  const webPhoto = (url: string | null) =>
    url && ORIGIN.test(url) && url.includes("/djs/") ? url.replace(ORIGIN, "").replace(/@\d+$/, "") : url;

  /*
   * Hand-placed competitors are scored but not listed.
   *
   * The public board is the competition's ladder — twenty names that got there
   * by finishing where they finished. Somebody the venue activated has no
   * placing behind them, so putting them on it says they earned a place the
   * board cannot show the working for. They are still on the score sheet and
   * their door points still count; they are simply not part of the list that
   * says how the field was decided.
   */
  const rows: ChallengerBoardRow[] = field
    .filter((f) => !f.unranked)
    .map((f) => {
    const s = scores.get(f.id);
    return {
      slug: f.slug,
      stageName: f.stageName,
      photoUrl: webPhoto(f.photoUrl),
      // A hand-placed competitor has no week and no placing in one, so the
      // board shows neither rather than printing "0 of 17".
      out: f.withdrawn ? ("withdrawn" as const) : s?.noShow ? ("no_show" as const) : null,
      weekLabel: f.unranked ? null : f.weekLabel,
      place: f.unranked ? null : f.place,
      field: f.unranked ? null : f.field,
      total: s?.total ?? null,
      judges: s?.judges ?? null,
      crowd: s?.crowd ?? null,
      guests: s?.guests ?? null,
      doorPoints: s?.doorPoints ?? null,
    };
  });

  const scored = rows.some((r) => r.total !== null);
  /*
   * Anybody who is out sinks to the bottom, whatever the board is showing.
   *
   * They hold no position: a withdrawal ranked seventh would be sitting above
   * people who turned up and played, and a no-show on nothing would otherwise
   * be last only by accident of scoring zero.
   */
  rows.sort(
    (a, b) =>
      Number(Boolean(a.out)) - Number(Boolean(b.out)) ||
      (scored
        ? (b.total ?? -1) - (a.total ?? -1) ||
          a.stageName.localeCompare(b.stageName)
        // Unplaced competitors sort to the end of an unscored board — there is
        // no position to sort them by.
        : (a.place ?? 999) - (b.place ?? 999) ||
          a.stageName.localeCompare(b.stageName)),
  );

  /*
   * Played, but nothing published.
   *
   * Counted from the night's own start time rather than a flag somebody has
   * to remember to set, so the notice appears by itself once the night begins
   * and disappears the moment staff publish. Nobody has to take it down.
   */
  const played = startsAt ? Date.parse(startsAt) <= Date.now() : false;

  return { rows, scored, awaitingScores: played && !scored };
}
