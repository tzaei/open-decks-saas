/**
 * Season 2's nights: who competes against whom.
 *
 * Every night on the calendar that has DJs is its own contest: a draw night's
 * DJs (the ones pulled out of the hat that night), or a round's line-up. Each
 * night has one voting window and its DJs are ranked against each other and
 * nobody else. Night 1's DJs are never "#9" in a list with Night 2's DJs in
 * it: they never shared a clock.
 *
 * Where it comes from:
 *
 *   - `nightsFromBoard`: the `night_board` view (migration 0041), one row per
 *     DJ per night, with each DJ's rank in that night by the votes cast for
 *     them inside that night's window. The calendar decides the nights; the
 *     names are the ones staff typed. This is the normal path.
 *   - `splitNights`: the fallback while that view isn't there. DJs are grouped
 *     by the Denver day their own voting window opens (everyone drawn the same
 *     night shares one), labelled "Night 1", "Night 2", … in order, and ranked
 *     by re-ranking the season-wide `standings.vote_rank` inside the group.
 *     Season rank is by total, so a group's order is the same either way.
 *
 * Both give the same shape, so the front page, profiles, the voting emails
 * and admin all read nights one way. Pure, and tested in nights.test.ts.
 *
 * Judged nights. Fans vote only for the draw nights ("it's judges only after
 * Open Decks"). Every night after them, a scored round, the final or a
 * special night, is a judged night: no voting window, no vote ranks, no
 * countdown, no vote button. It shows its line-up, and once its results are
 * published each DJ's result, Through or Out, and nothing more.
 */

import { denverNightOf } from "./dates.ts";

export type NightState = "upcoming" | "voting" | "closed";

/** A DJ's published result on a judged night: through (or saved), or out. */
export type NightResult = "through" | "out";

/**
 * Whether a night of this calendar type is judged (no fan voting). Draw
 * nights are the "lottery" type; every other type is a night after the draws.
 */
export function isJudgedNightKind(kind: string | null | undefined): boolean {
  return kind !== "lottery";
}

/** One DJ on one night, from either source. */
export type NightRow = {
  id: string;
  stage_name?: string | null;
  voting_opens_at?: string | null;
  voting_closes_at?: string | null;
  /** Fallback only: the season-wide rank from the standings view. */
  vote_rank?: number | null;
  /** Fallback only: when they were drawn (djs.entered_at), to date the night. */
  entered_at?: string | null;
  /** Their total once their voting is over, when the count is shown. */
  final_votes?: number | null;
};

export type Night<T extends NightRow = NightRow> = {
  /** The calendar night's id, or "window:YYYY-MM-DD" for a fallback group. */
  key: string;
  eventId: string | null;
  /** 1-based tab position, oldest first; ?night=2 picks the second. */
  number: number;
  /** The night's own name ("Night 1", "Knockout Round 1"). */
  label: string;
  /** The night type's public name ("Draw night", "Round"), when known. */
  typeLabel: string | null;
  /** The night's Denver date, YYYY-MM-DD. */
  date: string;
  /** "Wed, Nov 4". */
  dateLabel: string;
  opensAt: string | null;
  closesAt: string | null;
  state: NightState;
  /** By place when `ranked`, otherwise A to Z. */
  djs: T[];
  /** Place on this night, ties shared (1, 1, 3). */
  ranks: Map<string, number>;
  /**
   * Whether places mean anything yet: voting has started and the night is
   * not all level. Everyone on zero at noon Friday is not "#1 of 11".
   */
  ranked: boolean;
  /**
   * A judged night: judges only, no fan voting. It never has a window,
   * ranks or vote counts; `state` is "closed" once results are published,
   * "upcoming" before.
   */
  judged: boolean;
  /** Judged nights only: each DJ's result, once published. Empty before. */
  results: Map<string, NightResult>;
  /** Judged nights only: the results are out. */
  resultsPublished: boolean;
};

/** Denver calendar day an instant falls on, YYYY-MM-DD. */
export function denverDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

/** "Wed, Nov 4" for a YYYY-MM-DD day. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, 12)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The Wednesday before a YYYY-MM-DD day (never the day itself). */
function wednesdayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d!, 12));
  do t.setUTCDate(t.getUTCDate() - 1);
  while (t.getUTCDay() !== 3);
  return t.toISOString().slice(0, 10);
}

function byName(a: NightRow, b: NightRow): number {
  return (
    (a.stage_name ?? "").localeCompare(b.stage_name ?? "", "en", { sensitivity: "base" }) ||
    a.id.localeCompare(b.id)
  );
}

/** Earliest open and latest close among a night's DJs. */
function windowOf(rows: NightRow[]): { opens: number; closes: number } | null {
  const opens = rows.map((r) => Date.parse(r.voting_opens_at ?? "")).filter(Number.isFinite);
  if (!opens.length) return null;
  const closes = rows
    .map((r) => Date.parse(r.voting_closes_at ?? ""))
    .filter(Number.isFinite);
  const o = Math.min(...opens);
  return { opens: o, closes: closes.length ? Math.max(...closes) : o };
}

function stateOf(w: { opens: number; closes: number } | null, now: number): NightState {
  if (!w) return "upcoming";
  return now < w.opens ? "upcoming" : now < w.closes ? "voting" : "closed";
}

/** Places from any "lower is better" number, ties shared and the next one skipping: 1, 1, 3. */
function placesFrom<T extends NightRow>(rows: T[], rankOf: (r: T) => number | null | undefined): Map<string, number> {
  const withRank = rows
    .filter((r) => typeof rankOf(r) === "number")
    .sort((a, b) => rankOf(a)! - rankOf(b)!);
  const out = new Map<string, number>();
  let place = 0;
  let last: number | null = null;
  withRank.forEach((r, index) => {
    if (rankOf(r) !== last) {
      place = index + 1;
      last = rankOf(r)!;
    }
    out.set(r.id, place);
  });
  return out;
}

const notJudged = { judged: false, results: new Map<string, NightResult>(), resultsPublished: false };

function finish<T extends NightRow>(
  base: Omit<Night<T>, "djs" | "ranks" | "ranked" | "state" | "opensAt" | "closesAt" | "number" | keyof typeof notJudged>,
  members: T[],
  w: { opens: number; closes: number } | null,
  ranks: Map<string, number>,
  now: number,
): Omit<Night<T>, "number"> {
  const state = stateOf(w, now);
  const ranked = state !== "upcoming" && new Set(ranks.values()).size > 1;
  const djs = [...members].sort((a, b) =>
    ranked ? (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) || byName(a, b) : byName(a, b),
  );
  return {
    ...base,
    opensAt: w ? new Date(w.opens).toISOString() : null,
    closesAt: w ? new Date(w.closes).toISOString() : null,
    state,
    djs,
    ranks,
    ranked,
    ...notJudged,
    results: new Map(),
  };
}

/**
 * A judged night: its line-up A to Z, no window, no ranks, no vote counts
 * (the board falls back to each DJ's own draw-night window when a night has
 * none; that is wiped here so nothing about votes leaks onto it). `results`
 * holds only published results; with none, the night is still to come.
 */
function finishJudged<T extends NightRow>(
  base: Omit<Night<T>, "djs" | "ranks" | "ranked" | "state" | "opensAt" | "closesAt" | "number" | keyof typeof notJudged>,
  members: T[],
  results: ReadonlyMap<string, NightResult> | null,
): Omit<Night<T>, "number"> {
  const djs = members
    .map((m) => ({ ...m, voting_opens_at: null, voting_closes_at: null, vote_rank: null, final_votes: null }))
    .sort(byName);
  const published = results !== null;
  return {
    ...base,
    opensAt: null,
    closesAt: null,
    state: published ? "closed" : "upcoming",
    djs,
    ranks: new Map(),
    ranked: false,
    judged: true,
    results: new Map<string, NightResult>(
      published ? [...results].filter(([id]) => djs.some((d) => d.id === id)) : [],
    ),
    resultsPublished: published,
  };
}

// --------------------------------------------------------------- the view

/** A `night_board` row (migration 0041). */
export type BoardNightRow = {
  event_id: string;
  event_label: string;
  event_kind: string;
  event_starts_at: string;
  voting_opens_at: string | null;
  voting_closes_at: string | null;
  dj_id: string;
  slug?: string | null;
  stage_name: string;
  status?: string | null;
  /** Rank inside the night by votes in its window; null when ranks are hidden. */
  rank_in_night: number | null;
  /** Votes inside the window; null unless counts are public or the night is over. */
  votes_in_night: number | null;
};

/**
 * What the board can't say about a night: whether it is judged (from its
 * round, when the server could read it) and its published results.
 */
export type JudgedInfo = {
  /** Nights run by a scored round or the final, by event id: judged whatever their type. */
  judgedIds?: ReadonlySet<string>;
  /** Nights on the draw round, by event id: draw nights whatever their type. */
  drawIds?: ReadonlySet<string>;
  /** Published results by event id, then DJ id. Only published nights are in it. */
  results?: ReadonlyMap<string, ReadonlyMap<string, NightResult>>;
};

/**
 * A DJ's result on a judged night from their round_scores row: through when
 * they went through or were saved, out when called below the line (no-shows
 * included), null before the cut. Only ever read for a published night.
 */
export function judgedResult(advanced: boolean | null | undefined, saved: boolean | null | undefined): NightResult | null {
  if (advanced === true || saved === true) return "through";
  if (advanced === false) return "out";
  return null;
}

/** The words a judged night shows for a DJ: their result once published, else "Judged night". */
export function judgedWords(result: NightResult | null | undefined): "Through" | "Out" | "Judged night" {
  return result === "through" ? "Through" : result === "out" ? "Out" : "Judged night";
}

/** Judged or not: the night's round says so when it is known, else its type (isJudgedNightKind). */
export function isJudgedNight(eventId: string, kind: string, info?: JudgedInfo): boolean {
  if (info?.judgedIds?.has(eventId)) return true;
  if (info?.drawIds?.has(eventId)) return false;
  return isJudgedNightKind(kind);
}

/** A DJ on a night from the view, in the shape every reader uses. */
export type BoardMember = NightRow & {
  slug: string | null;
  status: string | null;
  rank_in_night: number | null;
};

/**
 * Nights from the `night_board` view, oldest first. `typeLabel` names a
 * night's type in staff's words (nightTypePublicLabelFor).
 */
export function nightsFromBoard(
  rows: BoardNightRow[],
  now: number,
  typeLabel?: (kind: string) => string,
  info?: JudgedInfo,
): Night<BoardMember>[] {
  const byEvent = new Map<string, BoardNightRow[]>();
  for (const r of rows) byEvent.set(r.event_id, [...(byEvent.get(r.event_id) ?? []), r]);
  return [...byEvent.values()]
    .map((list) => {
      const e = list[0]!;
      const date = denverNightOf(e.event_starts_at);
      const base = {
        key: e.event_id,
        eventId: e.event_id,
        label: e.event_label,
        typeLabel: typeLabel ? typeLabel(e.event_kind) : null,
        date,
        dateLabel: dayLabel(date),
      };
      if (isJudgedNight(e.event_id, e.event_kind, info)) {
        const members: BoardMember[] = list.map((r) => ({
          id: r.dj_id,
          stage_name: r.stage_name,
          slug: r.slug ?? null,
          status: r.status ?? null,
          rank_in_night: null,
        }));
        return {
          startsAt: e.event_starts_at,
          night: finishJudged(base, members, info?.results?.get(e.event_id) ?? null),
        };
      }
      const members: BoardMember[] = list.map((r) => ({
        id: r.dj_id,
        stage_name: r.stage_name,
        slug: r.slug ?? null,
        status: r.status ?? null,
        voting_opens_at: r.voting_opens_at,
        voting_closes_at: r.voting_closes_at,
        rank_in_night: r.rank_in_night,
        final_votes: null,
      }));
      const w = windowOf(members);
      const closed = stateOf(w, now) === "closed";
      for (const m of members) {
        m.final_votes = closed ? (list.find((r) => r.dj_id === m.id)?.votes_in_night ?? null) : null;
      }
      return {
        startsAt: e.event_starts_at,
        night: finish(
          base,
          members,
          w,
          placesFrom(members, (m) => m.rank_in_night),
          now,
        ),
      };
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(({ night }, i) => ({ ...night, number: i + 1 }));
}

// ------------------------------------------------------------ the fallback

/**
 * The season's DJs split into nights by voting window, oldest first, for when
 * the `night_board` view isn't there. DJs with no window are left out.
 */
export function splitNights<T extends NightRow>(rows: T[], now: number): Night<T>[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    if (!r.voting_opens_at || !Number.isFinite(Date.parse(r.voting_opens_at))) continue;
    const key = denverDay(r.voting_opens_at);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  return [...groups.keys()].sort().map((key, i) => {
    const members = groups.get(key)!;
    // Dated by the night most of them were drawn; a tie goes to the later.
    const drawn = new Map<string, number>();
    for (const r of members) {
      if (!r.entered_at || !Number.isFinite(Date.parse(r.entered_at))) continue;
      const n = denverNightOf(r.entered_at);
      drawn.set(n, (drawn.get(n) ?? 0) + 1);
    }
    const date =
      [...drawn.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? wednesdayBefore(key);
    return {
      ...finish(
        {
          key: `window:${key}`,
          eventId: null,
          label: `Night ${i + 1}`,
          typeLabel: null,
          date,
          dateLabel: dayLabel(date),
        },
        members,
        windowOf(members),
        placesFrom(members, (m) => m.vote_rank),
        now,
      ),
      number: i + 1,
    };
  });
}

// ------------------------------------------------------------- reading them

/**
 * The night to show first: the one voting now, else the next one whose
 * voting hasn't started (or a judged night still to come), else the latest.
 */
export function defaultNight<T extends NightRow>(nights: Night<T>[]): Night<T> | null {
  const voting = nights.filter((n) => n.state === "voting");
  if (voting.length) return voting.at(-1)!;
  const upcoming = nights.find((n) => n.state === "upcoming" && n.djs.length > 0);
  if (upcoming) return upcoming;
  return nights.at(-1) ?? null;
}

/** A night from a link: "2", "night-2" or "#night-2". Null when there's no such night. */
export function pickNight<T extends NightRow>(
  nights: Night<T>[],
  param: string | string[] | null | undefined,
): Night<T> | null {
  const raw = Array.isArray(param) ? param[0] : param;
  const m = /^#?(?:night-?)?(\d{1,3})$/i.exec((raw ?? "").trim());
  if (!m) return null;
  return nights.find((n) => n.number === Number(m[1])) ?? null;
}

/** A DJ's current night: the most recent one they're on (a judged night included). */
export function currentNightOf<T extends NightRow>(nights: Night<T>[], id: string): Night<T> | null {
  return [...nights].reverse().find((n) => n.djs.some((d) => d.id === id)) ?? null;
}

export type NightPlace<T extends NightRow = NightRow> = {
  night: Night<T>;
  /** Their place on the night, or null while places mean nothing yet. */
  rank: number | null;
  /** How many DJs on their night. */
  of: number;
  /** Someone else on the night shares their place. */
  tied: boolean;
};

/** Where one DJ stands on their current night, or null when they have no night. */
export function placeOnNight<T extends NightRow>(nights: Night<T>[], id: string): NightPlace<T> | null {
  const night = currentNightOf(nights, id);
  if (!night) return null;
  const mine = night.ranks.get(id);
  const rank = night.ranked && mine != null ? mine : null;
  return {
    night,
    rank,
    of: night.djs.length,
    tied: rank != null && [...night.ranks.values()].filter((r) => r === rank).length > 1,
  };
}

/**
 * What the public may see of a night's count, the rule the view applies:
 * counts while tallies are public, or once the night is over unless tallies
 * are hidden. Ranks are hidden only when tallies are.
 */
export function nightCountsShown(
  tallyVisibility: string | null | undefined,
  closesAt: string | null | undefined,
  now: number,
): { votes: boolean; ranks: boolean } {
  const hidden = !tallyVisibility || tallyVisibility === "hidden";
  const over = Boolean(closesAt) && now >= Date.parse(closesAt!);
  return { votes: tallyVisibility === "public" || (!hidden && over), ranks: !hidden };
}
