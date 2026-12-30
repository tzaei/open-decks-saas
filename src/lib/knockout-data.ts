import "server-only";

import { challengerPlan } from "./challenger-data";
import {
  buildBracket,
  type Contender,
  type Match,
  type NightOverride,
  type Seeded,
} from "./knockout-bracket";
import { createSupabaseAdminClient } from "./supabase/server";

// Photo links saved with a full address (Tavern saved its own) are made
// relative, so they work on any venue's site.
const ORIGIN = /^https?:\/\/[^/]+/;

/**
 * Back to a same-origin path for the web.
 *
 * `photoUrl` on an assigned row is built for email, where a picture has to
 * carry the full origin and ask the watermarker for a plate at a set width.
 * On the site that same photograph has to be a relative path, or every face on
 * the bracket is fetched from production, including in development.
 */
const webPhoto = (url: string | null) =>
  url && ORIGIN.test(url) && url.includes("/djs/") ? url.replace(ORIGIN, "").replace(/@\d+$/, "") : url;

/**
 * The knockout field, resolved from what actually happened.
 *
 * Nothing about the bracket is stored. The two Challenger nights are scored
 * and published, the OPEN DECKS weeks are counted and closed, and those are
 * the only inputs — so the bracket is derived on every read and cannot drift
 * away from the board above it. Correct a score and the seeding corrects
 * itself.
 *
 * The one thing that is not derivable is who cannot make a date, so that is
 * written down here and nowhere else.
 */

/**
 * Competitors who cannot play the night the split gives them.
 *
 * Kept in the code rather than the database because there are two of them and
 * the round is three weeks long. If this list ever needs a third entry after
 * the letters have gone out, it wants a table and an admin screen instead.
 */
export const NIGHT_OVERRIDES: NightOverride[] = [
  { slug: "lovemuffin", night: 2, because: "Not available on the 16th" },
  { slug: "dead-connection", night: 2, because: "Not available on the 16th" },
  /* Moved during the first night itself, so nothing is pulled back the other
     way: the sixteenth was already under way and its field was in the room. */
  {
    slug: "vialobo",
    night: 2,
    because: "Moved to the 23rd",
    rebalance: false,
  },
];

/**
 * What the survivor sets section says, whichever night it is under.
 *
 * The saves themselves are rows in `round_scores` now, chosen at the booth
 * and published from the knockouts sheet. They used to be a list in this
 * file, which meant a save on the night needed a deploy, and a deploy on the
 * night breaks every admin tab that is open.
 */
export const SURVIVOR_COPY =
  "Saved. They lost their matches and advance after a survivor set.";

/** What the public is allowed to see about one competitor's match. */
export type PublicResult = {
  /** Their judged total for the night. */
  total: number | null;
  /** True through, false out. Null while the match is uncalled. */
  advanced: boolean | null;
  /** They lost the match and the panel put them through anyway. */
  saved?: boolean;
};

export type KnockoutNight = {
  night: 1 | 2;
  /**
   * Published results only, keyed by competitor id.
   *
   * A score exists on the booth's sheet from the moment a DJ walks off, and it
   * has no business on the front page until staff say so: a judge may still be
   * arguing about a mark, and a competitor refreshing between sets should not
   * watch their own total change. Anything without `published_at` never
   * reaches this map.
   */
  results: Record<string, PublicResult>;
  /** When it starts, ISO, for callers that format their own date. */
  startsAt: string | null;
  /** "Wednesday, September 16". */
  label: string;
  /** "This Wednesday" or the date, depending how close it is. */
  when: string;
  matches: Match[];
  /**
   * The survivor sets published for this night, in match order.
   *
   * Public only once the save and the match result are both published. A save
   * named before its own result is out tells everybody that DJ lost, ahead of
   * the board saying so.
   */
  survivors: Seeded[];
};

export type KnockoutBracket = {
  seeds: Seeded[];
  nights: KnockoutNight[];
  /** True once both nights are on the calendar and the field is even. */
  ready: boolean;
  /** Why it is not ready, for staff rather than the public. */
  problem: string | null;
};

const NIGHT_LABELS = ["Knockout Round One", "Knockout Round Two"] as const;

export async function knockoutBracket(): Promise<KnockoutBracket> {
  const supabase = createSupabaseAdminClient();

  const [plan, { data: events }, { data: scores }] = await Promise.all([
    challengerPlan(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .in("label", [...NIGHT_LABELS, "Challenger Week 1", "Challenger Week 2"]),
    // Read straight rather than through the public view: a no-show has to be
    // visible here so it can be left out, and the view does not carry it.
    supabase
      .from("round_scores")
      .select("dj_id, event_id, judge_1, judge_2, judge_3, crowd, guests, no_show"),
  ]);

  const eventId = (label: string) =>
    (events ?? []).find((e) => e.label === label)?.id as string | undefined;

  const scoresFor = (label: string) => {
    const id = eventId(label);
    return (scores ?? []).filter((r) => r.event_id === id);
  };

  /** One challenger night's finishers, best first, no-shows removed. */
  const finishers = (
    group: "night1" | "night2",
    label: string,
    tier: Contender["tier"],
  ): Contender[] => {
    const rows = scoresFor(label);
    const byDj = new Map(rows.map((r) => [r.dj_id as string, r]));

    const played = plan.assigned
      .filter((a) => a.group === group && !a.unranked && !a.withdrawn)
      .filter((a) => !byDj.get(a.id)?.no_show)
      .map((a) => {
        const r = byDj.get(a.id);
        const judged =
          ((r?.judge_1 as number) ?? 0) +
          ((r?.judge_2 as number) ?? 0) +
          ((r?.judge_3 as number) ?? 0) +
          ((r?.crowd as number) ?? 0);
        const door = ((r?.guests as number) ?? 0) * 2;
        return { assigned: a, total: judged + door };
      })
      .sort(
        (x, y) =>
          y.total - x.total || x.assigned.stageName.localeCompare(y.assigned.stageName),
      );

    return played.map((p, i) => ({
      id: p.assigned.id,
      stageName: p.assigned.stageName,
      slug: p.assigned.slug,
      photoUrl: webPhoto(p.assigned.photoUrl),
      tier,
      rankInTier: i + 1,
      tierField: played.length,
      figure: p.total,
    }));
  };

  /**
   * Everybody who never played a challenger night, on their vote count.
   *
   * Ordered across all four OPEN DECKS weeks together rather than week by
   * week: they are one tier here, and a week is only how they got in.
   */
  const direct = (): Contender[] => {
    const rows = plan.assigned
      .filter((a) => a.group === "bracket" && !a.withdrawn)
      .sort((x, y) => y.votes - x.votes || x.stageName.localeCompare(y.stageName));

    return rows.map((a, i) => ({
      id: a.id,
      stageName: a.stageName,
      slug: a.slug,
      photoUrl: webPhoto(a.photoUrl),
      tier: "direct" as const,
      rankInTier: i + 1,
      tierField: rows.length,
      figure: a.votes,
    }));
  };

  const field: Contender[] = [
    ...finishers("night1", "Challenger Week 1", "challenger1"),
    ...finishers("night2", "Challenger Week 2", "challenger2"),
    ...direct(),
  ];

  const dates = NIGHT_LABELS.map((l) =>
    (events ?? []).find((e) => e.label === l)?.starts_at as string | undefined,
  );

  const empty = {};
  if (field.length === 0) {
    return { seeds: [], nights: [], ready: false, problem: "No field yet.", ...empty };
  }
  if (field.length % 2 !== 0) {
    return {
      seeds: [],
      nights: [],
      ready: false,
      problem: `${field.length} competitors is an odd number, so one would need a bye.`,
      ...empty,
    };
  }

  const { seeds, matches } = buildBracket(field, NIGHT_OVERRIDES);

  /*
   * Published rows for the two knockout nights.
   *
   * Read here rather than in the component so the board and the admin sheet
   * cannot disagree about what is public.
   */
  const knockoutIds = NIGHT_LABELS.map(
    (l) => (events ?? []).find((e) => e.label === l)?.id as string | undefined,
  );
  const { data: published } = await supabase
    .from("round_scores")
    .select(
      "dj_id, event_id, judge_1, judge_2, judge_3, crowd, advanced, saved, saved_published_at",
    )
    .not("published_at", "is", null)
    .in("event_id", knockoutIds.filter(Boolean) as string[]);

  /*
   * A save counts once staff have published it, and only on a match that is
   * itself published (the query above already guarantees the second). Marked
   * on the match each of them lost, so somebody scanning the grid for a name
   * finds it there rather than only in the section further down.
   */
  const isSaved = (r: { saved?: unknown; saved_published_at?: unknown; advanced?: unknown }) =>
    r.saved === true && Boolean(r.saved_published_at) && r.advanced === false;

  const resultsFor = (n: 1 | 2): Record<string, PublicResult> => {
    const id = knockoutIds[n - 1];
    const out: Record<string, PublicResult> = {};
    for (const r of published ?? []) {
      if (r.event_id !== id) continue;
      const marks = [r.judge_1, r.judge_2, r.judge_3, r.crowd] as (number | null)[];
      const any = marks.some((m) => m !== null);
      const djId = r.dj_id as string;
      out[djId] = {
        total: any ? marks.reduce((sum: number, m) => sum + (m ?? 0), 0) : null,
        advanced: (r.advanced as boolean | null) ?? null,
        // Only ever set on the match they actually lost. The save is a note on
        // that result, not a different result.
        saved: isSaved(r) ? true : undefined,
      };
    }
    return out;
  };

  const nights: KnockoutNight[] = [1, 2].map((n) => {
    const iso = dates[n - 1];
    return {
      night: n as 1 | 2,
      startsAt: iso ?? null,
      label: iso ? longNight(iso) : `Knockout night ${n}`,
      when: iso ? shortNight(iso) : "Date to be confirmed",
      matches: matches.filter((m) => m.night === n),
      results: resultsFor(n as 1 | 2),
      survivors: [],
    };
  });

  // Each night's survivors, in match order, from the results just built.
  for (const night of nights) {
    night.survivors = night.matches
      .flatMap((m) => [m.top, m.bottom])
      .filter((s) => night.results[s.id]?.saved === true);
  }

  return {
    seeds,
    nights,
    ready: Boolean(dates[0] && dates[1]),
    problem: dates[0] && dates[1] ? null : "The knockout nights are not on the calendar yet.",
  };
}

export type LaterRound = {
  label: string;
  /** "Wednesday, September 30". */
  on: string;
  /** "Sep 30 · Doors 8 PM". */
  when: string;
  /** The venue's own line for the night, off the calendar. */
  tagline: string | null;
  /** How many competitors are left, where the shape is already settled. */
  slots: number | null;
};

/**
 * What is left after this round, taken off the calendar.
 *
 * Read rather than written down: the venue moves nights, and a bracket that
 * names a Wednesday the calendar has since changed is worse than one that
 * names none. The competitors are deliberately absent because none of them
 * exist yet, and a slot with a plausible name in it would be a guess printed
 * as a fixture.
 */
export async function laterRounds(): Promise<LaterRound[]> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("events")
    .select("label, starts_at, tagline")
    .in("label", ["Knockout Round Three", "Knockout Round Four", "The Final"])
    .order("starts_at");

  // Only the last two have a settled size: a semi-final is four and a final is
  // two, whatever happens above them. How many reach round three depends on how
  // the round now being played narrows, so it is left unstated.
  const slots: Record<string, number | null> = {
    "Knockout Round Three": null,
    "Knockout Round Four": 4,
    "The Final": 2,
  };

  return (data ?? []).map((e) => ({
    label: e.label as string,
    on: longNight(e.starts_at as string),
    when: shortNight(e.starts_at as string),
    tagline: (e.tagline as string | null) ?? null,
    slots: slots[e.label as string] ?? null,
  }));
}

export type Fixture = {
  /** The night's label on the calendar, for matching against an event. */
  nightLabel: string;
  /** "Wednesday, September 16". */
  on: string;
  /** Their own seed, and their opponent. */
  seed: number;
  opponent: { stageName: string; slug: string; seed: number };
  /** True once staff have called the match, null while it is unplayed. */
  advanced: boolean | null;
  /**
   * Where they stand, from the published result only.
   *
   * `advanced` above is the booth's call, which exists the moment a match
   * ends. A profile must not say "through" or "out" before the board does, so
   * anything the public page shows reads this instead.
   */
  status: "upcoming" | "through" | "saved" | "out";
  /** The next round, once this one is decided, for anybody still in it. */
  next: { label: string; on: string; remaining: number } | null;
};

/**
 * One competitor's own knockout match, for their profile.
 *
 * The venue calendar on a DJ page is not that DJ's diary, and until now it
 * said so by refusing to claim anything: every knockout round read "set by the
 * bracket". The bracket is drawn, so the page can answer the question the
 * person reading it actually has, which is which Wednesday they are on and who
 * they are up against.
 */
export async function fixtureFor(djId: string): Promise<Fixture | null> {
  const bracket = await knockoutBracket();

  for (const night of bracket.nights) {
    for (const match of night.matches) {
      const mine =
        match.top.id === djId ? match.top : match.bottom.id === djId ? match.bottom : null;
      if (!mine) continue;
      const them = match.top.id === djId ? match.bottom : match.top;

      const supabase = createSupabaseAdminClient();
      const { data: event } = await supabase
        .from("events")
        .select("id")
        .eq("label", NIGHT_LABELS[night.night - 1])
        .maybeSingle();

      let advanced: boolean | null = null;
      if (event?.id) {
        const { data: row } = await supabase
          .from("round_scores")
          .select("advanced")
          .eq("event_id", event.id as string)
          .eq("dj_id", djId)
          .maybeSingle();
        advanced = (row?.advanced as boolean | null) ?? null;
      }

      const published = night.results[djId];
      const status: Fixture["status"] = !published || published.advanced === null
        ? "upcoming"
        : published.saved
          ? "saved"
          : published.advanced
            ? "through"
            : "out";

      /*
       * Everybody the board says is still in, across both halves of the round.
       *
       * Counted from published results, so the number on a profile is never
       * ahead of the bracket it points at. Only offered once this competitor
       * is through: the count is the size of the next night, which is not
       * something an eliminated competitor needs told.
       */
      let next: Fixture["next"] = null;
      if (status === "through" || status === "saved") {
        const remaining = bracket.nights.reduce(
          (n, k) =>
            n +
            Object.values(k.results).filter((r) => r.advanced === true || r.saved === true)
              .length,
          0,
        );
        const { data: round } = await supabase
          .from("events")
          .select("label, starts_at")
          .eq("label", "Knockout Round Three")
          .maybeSingle();
        if (round?.starts_at) {
          next = {
            label: round.label as string,
            on: longNight(round.starts_at as string),
            remaining,
          };
        }
      }

      return {
        nightLabel: NIGHT_LABELS[night.night - 1]!,
        on: night.label,
        seed: mine.seed,
        opponent: { stageName: them.stageName, slug: them.slug, seed: them.seed },
        advanced,
        status,
        next,
      };
    }
  }

  return null;
}

/** "Wednesday, September 16". */
function longNight(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** "Sep 16 · Doors 8 PM" is the board's small line. */
function shortNight(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
  })} · Doors ${d
    .toLocaleTimeString("en-US", {
      timeZone: "America/Denver",
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(":00", "")}`;
}
