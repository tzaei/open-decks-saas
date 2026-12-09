/**
 * Planning a season's nights: the arithmetic behind "Plan the season" and
 * "Add the next one" on the admin Calendar.
 *
 * Everything here is pure and works on plain "YYYY-MM-DD" dates, so moving a
 * week on is adding seven to a calendar date and never touches a clock. Only
 * nightTimes turns a date into instants, through denver-time, which picks the
 * right offset either side of a clock change (Nov 1, 2026: 8 PM on Oct 28 is
 * 02:00 UTC, 8 PM on Nov 4 is 03:00 UTC). Imported by a server action, a
 * client component and node:test.
 */

import { denverLocalToMs } from "./denver-time.ts";
import { nightKindForRound, type NightKind } from "./night-types.ts";
import type { RoundKind } from "./rounds.ts";

/** A round from Season setup, as much as planning needs. */
export type PlanRound = { id: string; name: string; kind: RoundKind; position: number };

/** A night already on the calendar. `date` is its Denver date. */
export type PlanExisting = {
  id: string;
  date: string;
  label: string;
  kind: string;
  roundId: string | null;
  cancelled?: boolean;
};

export type PlanInput = {
  /** The first night, or the first date to look from; moved on to `weekday`. */
  firstDate: string;
  /** 0 = Sunday … 6 = Saturday. Wednesday is 3. */
  weekday: number;
  /** Draw nights this season in all, counting the ones already on the calendar. */
  drawNights: number;
  rounds: PlanRound[];
  existing: PlanExisting[];
  /** Draw nights are named "<drawName> 1", "<drawName> 2", … */
  drawName?: string;
};

/** One night the plan would add. */
export type PlannedNight = {
  /** Stable within one plan, for the editor's rows. */
  key: string;
  date: string;
  label: string;
  kind: NightKind;
  roundId: string | null;
  roundName: string | null;
  roundKind: RoundKind | null;
};

export type SeasonPlan = {
  nights: PlannedNight[];
  /** Draw nights already on the calendar. */
  existingDraws: number;
  /** Scored rounds and finals left out because a night already has them. */
  alreadyPlanned: string[];
};

/** Draw nights are "Night 1", "Night 2", …, the same names the draw gives a night it adds itself. */
export const DEFAULT_DRAW_NAME = "Night";
export const DEFAULT_DRAW_NIGHTS = 4;
/** Most nights one plan can add, so a typo can't fill a year. */
export const MAX_PLANNED_NIGHTS = 40;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date in "YYYY-MM-DD" form. */
export function isYmd(value: string): boolean {
  const m = YMD.exec(value);
  if (!m) return false;
  const t = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return t.getUTCFullYear() === +m[1]! && t.getUTCMonth() === +m[2]! - 1 && t.getUTCDate() === +m[3]!;
}

/** Whole days on from a date, as a plain calendar date (no timezone involved). */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 0 = Sunday. */
export function weekdayOfYmd(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The date itself if it falls on `weekday`, otherwise the next one that does. */
export function alignToWeekday(ymd: string, weekday: number): string {
  return addDaysYmd(ymd, (((weekday - weekdayOfYmd(ymd)) % 7) + 7) % 7);
}

/** "Wed Nov 11", read as a plain date. */
export function shortDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d))
    .toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");
}

const live = (e: PlanExisting) => !e.cancelled;

/** Dates that already have a night on them (cancelled ones don't count). */
function takenDates(existing: PlanExisting[]): Set<string> {
  return new Set(existing.filter(live).map((e) => e.date));
}

/** The draw nights already on the calendar: on a draw round, or a draw-type night with no round. */
export function countDrawNights(existing: PlanExisting[], rounds: PlanRound[]): number {
  const drawRounds = new Set(rounds.filter((r) => r.kind === "draw").map((r) => r.id));
  return existing.filter(
    (e) => live(e) && (e.roundId ? drawRounds.has(e.roundId) : e.kind === "lottery"),
  ).length;
}

/**
 * The season's nights, one a week from the first date: the draw nights
 * first (all on the shared draw round), then one night for each scored round
 * and the final, in Season setup's order. Nights already on the calendar are
 * not added again: their draw nights count towards the total, their rounds
 * are skipped, and their dates are stepped over.
 */
export function planSeason(input: PlanInput): SeasonPlan {
  const rounds = [...input.rounds].sort((a, b) => a.position - b.position);
  const existingDraws = countDrawNights(input.existing, rounds);
  const empty = { nights: [], existingDraws, alreadyPlanned: [] };
  if (!isYmd(input.firstDate) || !Number.isInteger(input.weekday) || input.weekday < 0 || input.weekday > 6) {
    return empty;
  }

  const used = new Set(input.existing.filter(live).map((e) => e.roundId).filter(Boolean));
  const drawRound = rounds.find((r) => r.kind === "draw") ?? null;
  const toAdd = Math.max(0, Math.min(MAX_PLANNED_NIGHTS, Math.floor(input.drawNights || 0)) - existingDraws);
  const drawName = (input.drawName ?? DEFAULT_DRAW_NAME).trim() || DEFAULT_DRAW_NAME;

  type Slot = Omit<PlannedNight, "key" | "date">;
  const draws: Slot[] = Array.from({ length: toAdd }, (_, i) => ({
    label: `${drawName} ${existingDraws + i + 1}`,
    kind: "lottery",
    roundId: drawRound?.id ?? null,
    roundName: drawRound?.name ?? null,
    roundKind: drawRound ? "draw" : null,
  }));

  const slots: Slot[] = [];
  const alreadyPlanned: string[] = [];
  if (!drawRound) slots.push(...draws);
  for (const r of rounds) {
    if (r.kind === "draw") {
      // Every draw night shares the first draw round; a second one adds nothing.
      if (r === drawRound) slots.push(...draws);
      continue;
    }
    if (used.has(r.id)) {
      alreadyPlanned.push(r.name);
      continue;
    }
    slots.push({ label: r.name, kind: nightKindForRound(r.kind), roundId: r.id, roundName: r.name, roundKind: r.kind });
  }

  const taken = takenDates(input.existing);
  let cursor = alignToWeekday(input.firstDate, input.weekday);
  const nights: PlannedNight[] = [];
  for (const [i, slot] of slots.slice(0, MAX_PLANNED_NIGHTS).entries()) {
    while (taken.has(cursor)) cursor = addDaysYmd(cursor, 7);
    nights.push({ key: `plan-${i}`, date: cursor, ...slot });
    cursor = addDaysYmd(cursor, 7);
  }
  return { nights, existingDraws, alreadyPlanned };
}

/** "Skip a week": this night and every one after it move on seven days. */
export function skipWeekFrom(nights: PlannedNight[], index: number): PlannedNight[] {
  return nights.map((n, i) => (i >= index && isYmd(n.date) ? { ...n, date: addDaysYmd(n.date, 7) } : n));
}

/** Doors and start on a Denver date, as UTC instants. Null if anything doesn't parse. */
export function nightTimes(
  date: string,
  doors: string,
  starts: string,
): { startsAt: string; doorsAt: string; startsMs: number } | null {
  if (!isYmd(date)) return null;
  const startsMs = denverLocalToMs(`${date}T${starts}`);
  const doorsMs = denverLocalToMs(`${date}T${doors}`);
  if (startsMs === null || doorsMs === null) return null;
  return { startsAt: new Date(startsMs).toISOString(), doorsAt: new Date(doorsMs).toISOString(), startsMs };
}

/**
 * What's wrong with each planned night, by key. Empty when the list can be
 * created. The server action runs the same checks.
 */
export function planProblems(
  nights: PlannedNight[],
  existing: PlanExisting[],
  today: string,
  planRounds: PlanRound[] = [],
): Map<string, string> {
  const problems = new Map<string, string>();
  // Draw nights come before the rounds: a DJ drawn after Round 1 has missed it.
  const firstRound = firstRoundNight(
    [
      ...existing.filter(live),
      ...nights.map((n) => ({ id: n.key, date: n.date, label: n.label, kind: n.kind, roundId: n.roundId })),
    ],
    planRounds,
  );
  const taken = new Map(existing.filter(live).map((e) => [e.date, e.label]));
  const dates = new Map<string, number>();
  const rounds = new Map<string, number>();
  for (const n of nights) {
    dates.set(n.date, (dates.get(n.date) ?? 0) + 1);
    if (n.roundId && n.roundKind && n.roundKind !== "draw") rounds.set(n.roundId, (rounds.get(n.roundId) ?? 0) + 1);
  }
  const usedRounds = new Map(
    existing.filter((e) => live(e) && e.roundId).map((e) => [e.roundId as string, e.label]),
  );
  for (const n of nights) {
    const say = (why: string) => {
      if (!problems.has(n.key)) problems.set(n.key, why);
    };
    if (!isYmd(n.date)) say("Pick a date.");
    else if (n.date < today) say("That date has passed.");
    else if (taken.has(n.date)) say(`“${taken.get(n.date)}” is already on that date.`);
    else if ((dates.get(n.date) ?? 0) > 1) say("Two nights in this list are on the same date.");
    if (
      firstRound &&
      isYmd(n.date) &&
      n.date > firstRound.date &&
      isDrawNight({ kind: n.kind, roundId: n.roundId }, planRounds)
    ) {
      say(`Draw nights go before the rounds, and “${firstRound.label}” is ${shortDate(firstRound.date)}. Pick an earlier date, or Remove this one.`);
    }
    if (!n.label.trim()) say("Give it a name.");
    if (n.roundId && n.roundKind !== "draw") {
      if (usedRounds.has(n.roundId)) say(`“${usedRounds.get(n.roundId)}” already has ${n.roundName ?? "this round"}.`);
      else if ((rounds.get(n.roundId) ?? 0) > 1) say(`${n.roundName ?? "This round"} is in the list twice: it's for one night only.`);
    }
  }
  return problems;
}

function isDrawNight(n: { kind: string; roundId: string | null }, rounds: PlanRound[]): boolean {
  const round = n.roundId ? rounds.find((r) => r.id === n.roundId) : undefined;
  return round ? round.kind === "draw" : n.kind === "lottery";
}

/** The season's first scored or final night, by date. Null when no round has a night. */
export function firstRoundNight(nights: PlanExisting[], rounds: PlanRound[]): PlanExisting | null {
  const scored = new Set(rounds.filter((r) => r.kind !== "draw").map((r) => r.id));
  return (
    nights
      .filter((n) => n.roundId && scored.has(n.roundId) && isYmd(n.date))
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
  );
}

/**
 * The next name in a numbered run: "Draw Night 3" → "Draw Night 4". The
 * number is one more than the highest already used with the same words, so
 * adding after an early night never repeats a later one. A name without a
 * number stays as it is.
 */
export function nextInSequence(label: string, others: string[] = []): string {
  const m = /^(.*?)(\d+)\s*$/.exec(label.trim());
  if (!m) return label.trim();
  const base = m[1]!;
  let max = Number(m[2]);
  for (const o of others) {
    const om = /^(.*?)(\d+)\s*$/.exec(o.trim());
    if (om && om[1]!.toLowerCase() === base.toLowerCase()) max = Math.max(max, Number(om[2]));
  }
  return `${base}${max + 1}`;
}

/** What "Add the next one" would add after a night, or null when there's nothing to follow it. */
export type NextNight = {
  date: string;
  label: string;
  kind: NightKind;
  roundId: string | null;
  roundName: string | null;
};

/**
 * The night after `night`: the same weekday a week later (or the next free
 * week), with the next name in sequence. A draw night is followed by another
 * draw night on the same shared round; a scored round by the next round in
 * Season setup that has no night yet. Null after the last round.
 */
export function nextNightAfter(
  night: { date: string; label: string; kind: string; roundId: string | null },
  rounds: PlanRound[],
  existing: PlanExisting[],
): NextNight | null {
  if (!isYmd(night.date)) return null;
  const taken = takenDates(existing);
  let date = addDaysYmd(night.date, 7);
  while (taken.has(date)) date = addDaysYmd(date, 7);

  const sorted = [...rounds].sort((a, b) => a.position - b.position);
  const round = night.roundId ? sorted.find((r) => r.id === night.roundId) : undefined;
  const labels = existing.filter(live).map((e) => e.label);
  const kind = (k: string): NightKind =>
    (["lottery", "challenger", "showdown", "showcase", "special"] as const).find((x) => x === k) ?? "showcase";

  if (!round || round.kind === "draw") {
    // No room for another draw night once the rounds have started.
    const firstRound = firstRoundNight(existing.filter(live), sorted);
    if (round && firstRound && date > firstRound.date) return null;
    return {
      date,
      label: nextInSequence(night.label, labels),
      kind: round ? "lottery" : kind(night.kind),
      roundId: round?.id ?? null,
      roundName: round?.name ?? null,
    };
  }

  const used = new Set(existing.filter(live).map((e) => e.roundId).filter(Boolean));
  const next = sorted.find((r) => r.position > round.position && r.kind !== "draw" && !used.has(r.id));
  if (!next) return null;
  return { date, label: next.name, kind: nightKindForRound(next.kind), roundId: next.id, roundName: next.name };
}

/* ------------------------------------------------- the owner's format */

/**
 * Season 2's four stages, as "Plan the season" lays them out:
 *
 *   1. Open Decks nights ("lottery"), named on from the ones already held
 *      ("Night 2", "Night 3", …).
 *   2. Knockouts ("challenger"): every DJ still in plays one battle.
 *   3. Quarter Finals & Semi Finals ("showdown"): judges' points, top N go
 *      through each. Named from the end: the last before the final is the
 *      Semi Finals, the one before it the Quarter Finals.
 *   4. The Final Remix ("special").
 *
 * One night a week on the show night, from the first free date, stepping
 * over dates already taken. Rounds aren't needed to plan: the server makes
 * whatever Season setup is missing when the nights are added.
 */
export type Stage = "open_decks" | "challenger" | "knockout" | "final";

export type FormatInput = {
  firstDate: string;
  /** 0 = Sunday … 6 = Saturday. Wednesday is 3. */
  weekday: number;
  /** More Open Decks nights to add. */
  openDecks: number;
  challengerNights: number;
  /** One per Quarter / Semi Final night: how many go through it. The last one's is the finalists. */
  knockouts: number[];
  final: boolean;
  existing: PlanExisting[];
  /** Open Decks nights already on the calendar, so new ones are named on from them. */
  existingOpenDecks?: number;
  existingChallenger?: number;
  existingKnockouts?: number;
};

export type FormatNight = {
  key: string;
  date: string;
  label: string;
  kind: NightKind;
  stage: Stage;
  /** For a Quarter / Semi Final night: which one (0 first) and how many go through it. */
  knockout?: { index: number; goThrough: number };
};

export const STAGE_KIND: Record<Stage, NightKind> = {
  open_decks: "lottery",
  challenger: "challenger",
  knockout: "showdown",
  final: "special",
};

export const STAGE_WORDS: Record<Stage, string> = {
  open_decks: "Open Decks night",
  challenger: "Knockout night",
  knockout: "Quarter / Semi Final",
  final: "The Final Remix",
};

export const DEFAULT_FINALISTS = 5;
export const MIN_FINALISTS = 4;
export const MAX_FINALISTS = 6;
/** DJs drawn on an Open Decks night when there's nothing to go on. */
export const DEFAULT_DRAWN_PER_NIGHT = 10;

/**
 * The name of the `i`th (0 first) of `total` Quarter / Semi Final nights,
 * counted from the end: the last before the final is the Semi Finals, the one
 * before it the Quarter Finals, any earlier "Finals Round N".
 */
export function pointsNightName(i: number, total: number, existing = 0): string {
  const fromEnd = total - 1 - i;
  return fromEnd === 0 ? "Semi Finals" : fromEnd === 1 ? "Quarter Finals" : `Finals Round ${existing + i + 1}`;
}

/** The plan, in date order, ready to check and tweak. */
export function planFormat(input: FormatInput): FormatNight[] {
  if (!isYmd(input.firstDate) || !Number.isInteger(input.weekday) || input.weekday < 0 || input.weekday > 6) return [];
  const clamp = (n: number) => Math.max(0, Math.min(MAX_PLANNED_NIGHTS, Math.floor(Number(n) || 0)));
  const slots: Omit<FormatNight, "key" | "date">[] = [];
  const od = input.existingOpenDecks ?? 0;
  for (let i = 0; i < clamp(input.openDecks); i++) {
    slots.push({ label: `${DEFAULT_DRAW_NAME} ${od + i + 1}`, kind: "lottery", stage: "open_decks" });
  }
  const ch = input.existingChallenger ?? 0;
  for (let i = 0; i < clamp(input.challengerNights); i++) {
    slots.push({ label: `Knockout Night ${ch + i + 1}`, kind: "challenger", stage: "challenger" });
  }
  const ko = input.existingKnockouts ?? 0;
  const points = input.knockouts.slice(0, MAX_PLANNED_NIGHTS);
  points.forEach((goThrough, i) => {
    slots.push({ label: pointsNightName(i, points.length, ko), kind: "showdown", stage: "knockout", knockout: { index: i, goThrough } });
  });
  if (input.final) slots.push({ label: "The Final Remix", kind: "special", stage: "final" });

  const taken = takenDates(input.existing);
  let cursor = alignToWeekday(input.firstDate, input.weekday);
  return slots.slice(0, MAX_PLANNED_NIGHTS).map((slot, i) => {
    while (taken.has(cursor)) cursor = addDaysYmd(cursor, 7);
    const night = { key: `f-${i}`, date: cursor, ...slot };
    cursor = addDaysYmd(cursor, 7);
    return night;
  });
}

/**
 * Knockout nights to suggest for the DJs expected to be drawn: about 12
 * battles a night at most, and 2 or 3 nights (the owner's range).
 */
export function suggestChallengerNights(expectedDjs: number): number {
  const battles = Math.floor(Math.max(0, expectedDjs) / 2);
  return Math.max(2, Math.min(3, Math.ceil(battles / 12)));
}

/**
 * Quarter / Semi Final nights to suggest, as "how many go through" each: the
 * Knockout night winners (about half the drawn DJs) come down to the
 * finalists. More than 12 winners: Quarter Finals to 12, then Semi Finals to
 * the finalists.
 */
export function suggestKnockouts(expectedDjs: number, finalists: number = DEFAULT_FINALISTS): number[] {
  const winners = Math.ceil(Math.max(0, expectedDjs) / 2);
  return winners > 12 ? [12, finalists] : [finalists];
}

/**
 * What's wrong with each planned night, by key: a date in the past, already
 * taken, or used twice; no name; a "go through" that doesn't narrow the field.
 */
export function formatProblems(nights: FormatNight[], existing: PlanExisting[], today: string): Map<string, string> {
  const problems = new Map<string, string>();
  const taken = new Map(existing.filter(live).map((e) => [e.date, e.label]));
  const count = new Map<string, number>();
  for (const n of nights) count.set(n.date, (count.get(n.date) ?? 0) + 1);
  const knockouts = nights.filter((n) => n.knockout).sort((a, b) => a.knockout!.index - b.knockout!.index);
  for (const n of nights) {
    const say = (why: string) => {
      if (!problems.has(n.key)) problems.set(n.key, why);
    };
    if (!isYmd(n.date)) say("Pick a date.");
    else if (n.date < today) say("That date has passed.");
    else if (taken.has(n.date)) say(`“${taken.get(n.date)}” is already on that date.`);
    else if ((count.get(n.date) ?? 0) > 1) say("Two nights in this list are on the same date.");
    if (!n.label.trim()) say("Give it a name.");
    if (n.knockout) {
      const g = n.knockout.goThrough;
      if (!Number.isInteger(g) || g < 1) say("How many go through? A whole number, like 12.");
      const before = knockouts[knockouts.indexOf(n) - 1];
      if (before && Number.isInteger(g) && g >= before.knockout!.goThrough) {
        say(`Fewer than the ${before.knockout!.goThrough} from ${before.label} should go through.`);
      }
    }
  }
  // The stages in order: no Open Decks night after a Knockout night, and so on.
  const order: Stage[] = ["open_decks", "challenger", "knockout", "final"];
  for (const n of nights) {
    const after = nights.find((m) => order.indexOf(m.stage) > order.indexOf(n.stage) && isYmd(m.date) && isYmd(n.date) && m.date < n.date);
    if (after && !problems.has(n.key)) problems.set(n.key, `This is after “${after.label}”. The stages go in order: Open Decks, Knockouts, Quarter & Semi Finals, The Final Remix.`);
  }
  return problems;
}
