/**
 * Season 2's Knockouts (internally "challenger" nights): one head-to-head
 * battle for every DJ still in.
 *
 * The owner's format, in order:
 *
 *   1. Open Decks nights. Each Wednesday DJs are drawn and fans vote for 72
 *      hours; each night's DJs are ranked only against each other.
 *   2. Knockouts (this file). Every drawn DJ still in gets exactly ONE
 *      battle. Seeded by their Open Decks result: everyone's place on their
 *      own night (all the #1s, then all the #2s, ...), level places by more
 *      votes on their own night, then the earlier night, then a fixed random
 *      draw (the admin can reorder any tie; none blocks). Top plays bottom: seed 1
 *      v N, 2 v N-1, ... meeting in the middle. No byes: an odd field puts
 *      the three lowest seeds in one three-way battle (the judges pick one
 *      winner of the three) and pairs the rest 1 v N-3, 2 v N-4, ... The
 *      battles are split across the Knockout nights in seed order,
 *      and the admin can move any battle or reorder a night. Judges decide
 *      each battle. Winners go on to the Quarter Finals; losers are out once the
 *      night's results are published (and back in if it is unpublished).
 *   3. Quarter Finals & Semi Finals: judges' points, top N go through each
 *      round (rounds.ts).
 *   4. The Final Remix: the last few, judges crown one winner (rounds.ts).
 *
 * Pure functions on plain rows, pinned by s2-challengers.test.ts. The database
 * (migrations 0043_challenger_nights.sql and 0052_knockout_three_way.sql)
 * does the pairing, the moves and
 * publishing again under a lock, as the authority; this file is the same
 * arithmetic for previews, the emails and the tests.
 */

import { denverLocalToMs } from "./denver-time.ts";

/* ----------------------------------------------------- Open Decks nights */

/** A DJ on an Open Decks (draw) night, with what seeding needs. */
export type DrawNightDj = {
  djId: string;
  stageName: string;
  /** 'active' gets a battle; anything else (eliminated, withdrawn) is left out. */
  status: string;
  /** Votes cast for them inside their night's window. */
  votes: number;
  slug?: string | null;
  photoUrl?: string | null;
};

/** One Open Decks night's final result. */
export type DrawNight = {
  eventId: string;
  label: string;
  startsAt: string;
  djs: DrawNightDj[];
};

/** A DJ in the Challenger nights, with their place on their own night. */
export type Candidate = DrawNightDj & {
  eventId: string;
  nightLabel: string;
  nightStartsAt: string;
  /** Place among the night's DJs still in, ties shared (1, 1, 3). */
  place: number;
};

export type Seeded = Candidate & { seed: number };

/** DJs the rules can't separate (same night, same votes), for the admin to order. */
export type TieGroup = {
  key: string;
  nightLabel: string;
  place: number;
  votes: number;
  djs: { djId: string; stageName: string }[];
  /** The admin has put every one of them in order. False: settled by the draw. */
  resolved: boolean;
};

export type Seeding = {
  /** Everyone still in, in seed order. Ties the admin hasn't ordered follow the draw. */
  seeds: Seeded[];
  ties: TieGroup[];
  /** Ties settled by the random draw rather than by the admin. Never blocks anything. */
  unresolved: number;
  /** Why the battles can't be locked as they stand, in plain words. Null when they can. */
  problem: string | null;
};

const byName = (a: { stageName: string; djId: string }, b: { stageName: string; djId: string }) =>
  a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }) || a.djId.localeCompare(b.djId);

/** Places on one night among the DJs still in, by votes, ties shared: 1, 1, 3. */
export function placesOnNight(night: DrawNight): Candidate[] {
  const still = night.djs.filter((d) => d.status === "active");
  return still
    .map((d) => ({
      ...d,
      eventId: night.eventId,
      nightLabel: night.label,
      nightStartsAt: night.startsAt,
      place: 1 + still.filter((o) => o.votes > d.votes).length,
    }))
    .sort((a, b) => a.place - b.place || byName(a, b));
}

/** Same key, same standing by every rule: only the admin can separate them. */
const standingKey = (c: Candidate) => `${c.place}|${c.votes}|${c.nightStartsAt}|${c.eventId}`;

/** Place first, then more votes, then the earlier night. 0 = level by every rule. */
function compareStanding(a: Candidate, b: Candidate): number {
  return (
    a.place - b.place ||
    b.votes - a.votes ||
    a.nightStartsAt.localeCompare(b.nightStartsAt) ||
    a.eventId.localeCompare(b.eventId)
  );
}

/**
 * Everyone still in, in seed order.
 *
 * `order` is the admin's order for ties, a list of DJ ids, earlier = higher
 * seed. A tie the admin has fully ordered goes their way; any other tie is
 * settled by the draw (drawKey): random-looking, favouring no name, and the
 * same every time it is worked out, so the preview is exactly what locks.
 * Ties never block locking. They barely matter anyway: tied DJs sit next to
 * each other in the seeds, so swapping them only swaps their two opponents,
 * who sit next to each other too.
 */
export function seedChallengers(nights: DrawNight[], order: string[] = []): Seeding {
  const rank = new Map<string, number>();
  order.forEach((id, i) => {
    if (!rank.has(id)) rank.set(id, i);
  });
  // A DJ counts once, from their earliest night.
  const seen = new Set<string>();
  const all: Candidate[] = [];
  for (const night of [...nights].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    for (const c of placesOnNight(night)) {
      if (seen.has(c.djId)) continue;
      seen.add(c.djId);
      all.push(c);
    }
  }
  const sorted = [...all].sort((a, b) => compareStanding(a, b) || byName(a, b));

  const ties: TieGroup[] = [];
  const seeds: Seeded[] = [];
  for (let i = 0; i < sorted.length; ) {
    const key = standingKey(sorted[i]!);
    let j = i;
    while (j < sorted.length && standingKey(sorted[j]!) === key) j++;
    const group = sorted.slice(i, j);
    const resolved = group.every((c) => rank.has(c.djId));
    if (group.length > 1) {
      ties.push({
        key,
        nightLabel: group[0]!.nightLabel,
        place: group[0]!.place,
        votes: group[0]!.votes,
        djs: [...group].sort(byName).map((c) => ({ djId: c.djId, stageName: c.stageName })),
        resolved,
      });
    }
    const ordered =
      group.length < 2
        ? group
        : resolved
          ? [...group].sort((a, b) => rank.get(a.djId)! - rank.get(b.djId)!)
          : [...group].sort((a, b) => drawKey(a.djId) - drawKey(b.djId) || a.djId.localeCompare(b.djId));
    for (const c of ordered) seeds.push({ ...c, seed: seeds.length + 1 });
    i = j;
  }

  const unresolved = ties.filter((t) => !t.resolved).length;
  const problem = seeds.length < 2 ? "At least two DJs have to be still in for the Knockouts." : null;
  return { seeds, ties, unresolved, problem };
}

/**
 * The tie-break draw: a fixed shuffle of DJ ids (FNV-1a hash). It favours no
 * name or night and never changes, so the order shown is the order locked.
 */
export function drawKey(djId: string): number {
  let h = 0x811c9dc5;
  for (const ch of `open-decks-s2-tie-draw|${djId}`) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Every tie's DJs in the order they were seeded: what gets saved when the battles lock. */
export function settledTieOrder(seeding: Pick<Seeding, "seeds" | "ties">): string[] {
  const seedOf = new Map(seeding.seeds.map((s) => [s.djId, s.seed]));
  return seeding.ties.flatMap((t) => t.djs.map((d) => d.djId).sort((a, b) => seedOf.get(a)! - seedOf.get(b)!));
}

/**
 * The admin's tie order from the form: a flat list of picks, tie by tie, in
 * the order the ties were shown. A tie whose picks aren't each of its DJs
 * exactly once is dropped (and stays flagged).
 */
export function tieOrderFrom(picks: string[], ties: TieGroup[]): { order: string[]; problems: string[] } {
  const order: string[] = [];
  const problems: string[] = [];
  let i = 0;
  for (const t of ties) {
    const mine = picks.slice(i, i + t.djs.length);
    i += t.djs.length;
    if (mine.every((p) => p === "")) continue;
    const ids = new Set(t.djs.map((d) => d.djId));
    if (mine.length !== t.djs.length || new Set(mine).size !== mine.length || mine.some((p) => !ids.has(p))) {
      problems.push(`Pick each of ${t.djs.map((d) => d.stageName).join(", ")} once.`);
      continue;
    }
    order.push(...mine);
  }
  return { order, problems };
}

/* ------------------------------------------------------------- pairings */

/** One Knockout battle by seed number. `c` is set only on the three-way battle. */
export type Pairing = { position: number; a: number; b: number; c?: number };

/**
 * Top plays bottom, meeting in the middle: 1 v N, 2 v N-1, ... No byes: an
 * odd field puts the three lowest seeds (N-2, N-1, N) in one three-way
 * battle, last, and pairs the rest the same way among seeds 1 to N-3
 * (1 v N-3, 2 v N-4, ...). 73 DJs: 35 battles of two, then #71 v #72 v #73.
 * Fewer than two DJs make no battle. Mirrors challenger_lock in migration 0052.
 */
export function pairSeeds(n: number): Pairing[] {
  if (n < 2) return [];
  const out: Pairing[] = [];
  let lo = 1;
  let hi = n % 2 === 1 ? n - 3 : n;
  while (lo < hi) {
    out.push({ position: out.length + 1, a: lo, b: hi });
    lo++;
    hi--;
  }
  if (n % 2 === 1) out.push({ position: out.length + 1, a: n - 2, b: n - 1, c: n });
  return out;
}

/** How many battles a field of `n` makes: the three-way counts as one, so n/2 rounded down. */
export function battleCount(n: number): number {
  return Math.max(0, Math.floor(n / 2));
}

/** About this many battles a night at most, by the owner's "8 to 12". */
export const MAX_BATTLES_PER_NIGHT = 12;

/**
 * How many Challenger nights to plan for `battles`: as few as keep each night
 * to about 12 battles at most. 19 battles → 2 nights (10 and 9); 30 → 3.
 */
export function suggestNights(battles: number): number {
  return battles <= 0 ? 0 : Math.ceil(battles / MAX_BATTLES_PER_NIGHT);
}

/** `total` battles split over `nights` as evenly as possible, earlier nights taking the extra. */
export function splitSizes(total: number, nights: number): number[] {
  if (nights <= 0) return [];
  const base = Math.floor(total / nights);
  const extra = total % nights;
  return Array.from({ length: nights }, (_, i) => base + (i < extra ? 1 : 0));
}

/* ----------------------------------------------------------- the schedule */

/** Where one battle is: its Challenger night (null = not given one) and its place in that night's order. */
export type Slot = { id: string; eventId: string | null; position: number };

/**
 * The battles (ids in seed order, strongest first) spread across the Knockout
 * nights (ids in date order) so every night gets its share of the top DJs:
 * dealt like cards in a snake, 1 2 3 3 2 1 1 2 3 ..., which also keeps the
 * nights' total strength level. Each night runs strongest first, so it opens
 * with its main event (the three-way, the lowest seeds, comes last). Night sizes
 * differ by at most one. With no nights, every battle stays unscheduled.
 */
export function autoSplit(battleIds: string[], nightIds: string[]): Slot[] {
  if (nightIds.length === 0) return battleIds.map((id, i) => ({ id, eventId: null, position: i + 1 }));
  const n = nightIds.length;
  const perNight: string[][] = nightIds.map(() => []);
  battleIds.forEach((id, i) => {
    const round = Math.floor(i / n);
    const k = i % n;
    perNight[round % 2 === 0 ? k : n - 1 - k]!.push(id);
  });
  const out: Slot[] = [];
  perNight.forEach((ids, night) => {
    // Strongest first: the night opens with its main event.
    ids.forEach((id, p) => out.push({ id, eventId: nightIds[night]!, position: p + 1 }));
  });
  return out;
}

/** One night's battles in their order (null = the unscheduled ones). */
export function nightOrder(layout: Slot[], eventId: string | null): Slot[] {
  return layout.filter((s) => s.eventId === eventId).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

/** Every night numbered 1, 2, 3, ... in its current order, so gaps and repeats never build up. */
export function normalize(layout: Slot[]): Slot[] {
  const nights = [...new Set(layout.map((s) => s.eventId))];
  const pos = new Map<string, number>();
  for (const n of nights) nightOrder(layout, n).forEach((s, i) => pos.set(s.id, i + 1));
  return layout.map((s) => ({ ...s, position: pos.get(s.id)! }));
}

/** Move one battle to another night, at the end of its order. The night it left closes up. */
export function moveBattle(layout: Slot[], id: string, toEventId: string | null): Slot[] {
  const me = layout.find((s) => s.id === id);
  if (!me || me.eventId === toEventId) return normalize(layout);
  const last = Math.max(0, ...layout.filter((s) => s.eventId === toEventId && s.id !== id).map((s) => s.position));
  return normalize(layout.map((s) => (s.id === id ? { ...s, eventId: toEventId, position: last + 1 } : s)));
}

/** Swap one battle with its neighbour on the same night: -1 earlier, +1 later. */
export function shiftBattle(layout: Slot[], id: string, dir: -1 | 1): Slot[] {
  const me = layout.find((s) => s.id === id);
  if (!me) return normalize(layout);
  const night = nightOrder(normalize(layout), me.eventId);
  const i = night.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= night.length) return normalize(layout);
  const swapped = night.map((s) => s.id);
  [swapped[i], swapped[j]] = [swapped[j]!, swapped[i]!];
  const pos = new Map(swapped.map((x, k) => [x, k + 1]));
  return layout.map((s) => (pos.has(s.id) ? { ...s, position: pos.get(s.id)! } : s));
}

/** The battles whose night or place changed between two layouts. */
export function layoutChanges(before: Slot[], after: Slot[]): Slot[] {
  const was = new Map(before.map((s) => [s.id, s]));
  return after.filter((s) => {
    const b = was.get(s.id);
    return !b || b.eventId !== s.eventId || b.position !== s.position;
  });
}

/* ------------------------------------------------------------- results */

/** A judges' total typed on a phone: blank is "not entered". */
export function parseTotal(raw: string): { ok: true; value: number | null } | { ok: false; message: string } {
  const v = raw.trim().replace(",", ".");
  if (v === "") return { ok: true, value: null };
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(v)) {
    return { ok: false, message: "A judges' total is a number, like 27 or 27.5. Leave it blank if you don't have one." };
  }
  return { ok: true, value: Number(v) };
}

export type BattleSide = "a" | "b" | "c";
/**
 * Who wins a battle, from the points. A tie at the top that still needs the
 * judges' pick comes back with `tie`: the score they're level on and who.
 */
export type Decision =
  | { ok: true; winner: BattleSide }
  | { ok: false; problem: string; tie?: { at: number; sides: BattleSide[] } };

/** Points one door ticket earns the DJ named on it, in their Knockout battle. Mirrors challenger_ticket_points(). */
export const TICKET_POINTS = 2;

/** Door tickets for each DJ in a battle (`c` only in the three-way). Absent counts as none. */
export type BattleTickets = { a: number; b: number; c?: number | null };

/** What door tickets are worth: 2 points each. */
export const doorPoints = (tickets: number): number => tickets * TICKET_POINTS;

/** One DJ's side of a battle: judges' total (null = blank), door tickets, and the two added up. */
export type SideScore = {
  side: BattleSide;
  judges: number | null;
  tickets: number;
  /** Door points: 2 a ticket. */
  door: number;
  /** Judges' total plus door points; null while the judges' total is blank. */
  score: number | null;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Each DJ's score in a battle, for display and for deciding it: the judges'
 * total plus 2 points a door ticket. Two sides, or three with `three`.
 */
export function battleScores(
  totals: { a: number | null; b: number | null; c?: number | null },
  tickets: BattleTickets | null | undefined,
  three = false,
): SideScore[] {
  const sides: BattleSide[] = three ? ["a", "b", "c"] : ["a", "b"];
  return sides.map((side) => {
    const judges = totals[side] ?? null;
    const t = Math.max(0, Number(tickets?.[side] ?? 0) || 0);
    const door = doorPoints(t);
    return { side, judges, tickets: t, door, score: judges === null ? null : round2(judges + door) };
  });
}

/** "20 + 6 = 26", or just "20" with no tickets. */
export function scoreSum(s: Pick<SideScore, "judges" | "door" | "score">): string {
  if (s.judges === null) return "";
  return s.door ? `${s.judges} + ${s.door} = ${s.score}` : String(s.judges);
}

/** "3 tickets · +6", "1 ticket · +2", "0 tickets". */
export function ticketLine(tickets: number): string {
  return `${tickets} ticket${tickets === 1 ? "" : "s"}${tickets ? ` · +${doorPoints(tickets)}` : ""}`;
}

/**
 * One DJ's side in words, for the people running the night:
 * "GRVF: judges 20 + door 6 = 26 points", or before the judges' totals
 * "GRVF: 3 tickets · +6 points". `withDoor` writes "+ door 0" too, so every
 * line in a battle with tickets reads the same way.
 */
export function sideWords(name: string, s: SideScore, withDoor = s.door > 0): string {
  if (s.judges === null) return `${name}: ${ticketLine(s.tickets)}${s.tickets ? " points" : ""}`;
  return withDoor ? `${name}: judges ${s.judges} + door ${s.door} = ${s.score} points` : `${name}: judges ${s.judges} points`;
}

/** Every battle is decided on the judges' scores, door tickets added. */
export const SCORES_NEEDED = "Type every judge's score for each DJ, then tap Save scores: the top score wins.";

/**
 * The top points in a battle and who has them; null until every DJ has a
 * score. More than one side means a tie at the top.
 */
export function topScore(sides: Pick<SideScore, "side" | "score">[]): { at: number; sides: BattleSide[] } | null {
  if (sides.length === 0 || sides.some((s) => s.score === null)) return null;
  const at = Math.max(...sides.map((s) => s.score!));
  return { at, sides: sides.filter((s) => s.score === at).map((s) => s.side) };
}

/**
 * Who wins a battle. The judges' totals are required: each DJ's points are
 * their judges' total plus 2 a door ticket, and the single top score wins
 * (a pick the other way is refused). Level at the top, the judges pick: the
 * pick has to be one of the DJs tied on top, and without one the result
 * says who is tied (`tie`).
 *
 * `three` makes it the three-way battle, with the third DJ's total (null =
 * blank). `tickets` are the battle's door tickets (none if absent). Mirrors
 * challenger_set_result (migration 0056), which is the authority.
 */
export function decideBattle(
  scoreA: number | null,
  scoreB: number | null,
  pick: BattleSide | null,
  three?: { scoreC: number | null } | null,
  tickets?: BattleTickets | null,
): Decision {
  const isThree = Boolean(three);
  if (!isThree && pick === "c") return { ok: false, problem: "Pick one of the two DJs in this battle." };
  const sides = battleScores({ a: scoreA, b: scoreB, c: three?.scoreC ?? null }, tickets, isThree);
  const top = topScore(sides);
  if (!top) return { ok: false, problem: SCORES_NEEDED };
  const anyTickets = sides.some((s) => s.tickets > 0);
  const scores = sides
    .map((s) => s.score!)
    .sort((x, y) => y - x)
    .join(" to ");
  const withDoor = anyTickets ? " with door tickets added" : "";
  if (top.sides.length === 1) {
    const winner = top.sides[0]!;
    if (pick && pick !== winner) {
      return { ok: false, problem: `Another DJ has the top score${withDoor} (${scores}). Check the scores and save again.` };
    }
    return { ok: true, winner };
  }
  const tie = { at: top.at, sides: top.sides };
  if (!pick) return { ok: false, problem: `Tied at ${top.at}${withDoor}. Who did the judges pick?`, tie };
  if (!top.sides.includes(pick)) {
    return { ok: false, problem: `Only the DJs tied at the top (${scores}) can win. Pick one of them.`, tie };
  }
  return { ok: true, winner: pick };
}

/* ------------------------------------------------------- judges' scores */

/** A night's judges when nobody has said: 3. Between 1 and 9 (events.knockout_judges). */
export const DEFAULT_JUDGES = 3;
export const MIN_JUDGES = 1;
export const MAX_JUDGES = 9;

/** How many judges a night has, from events.knockout_judges (null or nonsense ⇒ 3). */
export function judgeCount(v: unknown): number {
  const n = Number(v);
  if (v === null || v === undefined || !Number.isInteger(n) || n < MIN_JUDGES || n > MAX_JUDGES) return DEFAULT_JUDGES;
  return n;
}

/** Each judge scores a DJ out of 30 (Season 2 rules). */
export const MAX_JUDGE_SCORE = 30;

/** One judge's score as typed on a phone: blank is "not typed yet". "8,5" reads as 8.5. */
export function parseJudgeScore(raw: string): { ok: true; value: number | null } | { ok: false; message: string } {
  const v = raw.trim().replace(",", ".");
  if (v === "") return { ok: true, value: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return { ok: false, message: "A judge's score is a number, like 24 or 22.5." };
  const n = Number(v);
  if (n > MAX_JUDGE_SCORE) return { ok: false, message: `A judge's score is out of ${MAX_JUDGE_SCORE}.` };
  return { ok: true, value: n };
}

/**
 * Judge boxes as the numbers they mean, so "8,5", "8.50" and "8.5" (or "07"
 * and "7") count as the same thing. What isn't a number stays as typed.
 */
export function sameJudgeValues(x: JudgeSheet, y: JudgeSheet): boolean {
  const norm = (s: JudgeSheet) =>
    JSON.stringify(
      (["a", "b", "c"] as const).map((k) =>
        (s[k] ?? []).map((raw) => {
          const p = parseJudgeScore(raw);
          return p.ok ? (p.value === null ? "" : String(p.value)) : raw.trim();
        }),
      ),
    );
  return norm(x) === norm(y);
}

/** Each judge's score for each DJ in a battle, in judge order (`c` only in the three-way). */
export type JudgeScores = { a: number[]; b: number[]; c?: number[] };

/** Judges' scores added up (to 2 decimals, so 8.5 + 8.7 is 17.2). */
export const sumScores = (scores: number[]): number => round2(scores.reduce((t, x) => t + x, 0));

/**
 * One DJ's judges' total from the boxes as typed, live: null until every
 * judge's box holds a number.
 */
export function typedTotal(values: string[], judges: number): number | null {
  if (values.length < judges) return null;
  const out: number[] = [];
  for (const raw of values.slice(0, judges)) {
    const p = parseJudgeScore(raw);
    if (!p.ok || p.value === null) return null;
    out.push(p.value);
  }
  return sumScores(out);
}

/** The judges' boxes of a battle, as typed: one list of strings per DJ. */
export type JudgeSheet = Partial<Record<BattleSide, string[]>>;

/**
 * Every judge's score for every DJ in a battle, read from the boxes. All of
 * them are needed; the first blank or non-number is reported with its DJ and
 * judge (0-based) so the page can name them.
 */
export function readJudgeSheet(
  sheet: JudgeSheet,
  judges: number,
  three: boolean,
):
  | { ok: true; scores: JudgeScores; totals: { a: number; b: number; c: number | null } }
  | { ok: false; message: string; side: BattleSide; judge: number } {
  const sides: BattleSide[] = three ? ["a", "b", "c"] : ["a", "b"];
  const scores: Partial<Record<BattleSide, number[]>> = {};
  for (const side of sides) {
    const row: number[] = [];
    for (let j = 0; j < judges; j++) {
      const p = parseJudgeScore(sheet[side]?.[j] ?? "");
      if (!p.ok) return { ok: false, message: p.message, side, judge: j };
      if (p.value === null) return { ok: false, message: "Type a score for every judge.", side, judge: j };
      row.push(p.value);
    }
    scores[side] = row;
  }
  const s = scores as JudgeScores;
  return {
    ok: true,
    scores: three ? s : { a: s.a, b: s.b },
    totals: { a: sumScores(s.a), b: sumScores(s.b), c: three ? sumScores(s.c!) : null },
  };
}

/** challenger_battles.judge_scores as stored, or null when it isn't usable. */
export function readStoredJudgeScores(v: unknown): JudgeScores | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const list = (x: unknown): number[] | null =>
    Array.isArray(x) && x.every((n) => typeof n === "number" && Number.isFinite(n)) ? (x as number[]) : null;
  const a = list(o.a);
  const b = list(o.b);
  if (!a || !b) return null;
  const c = o.c === undefined || o.c === null ? null : list(o.c);
  return c ? { a, b, c } : { a, b };
}

/**
 * What goes in one DJ's judge boxes when the page opens. Saved scores fill
 * them, padded with blanks or cut to tonight's judges (`note` "resized": the
 * number of judges changed since). Older battles saved only a total: it goes
 * in Judge 1 and the rest stay blank (`note` "total-only").
 */
export function judgeInputs(
  saved: number[] | null | undefined,
  total: number | null,
  judges: number,
): { values: string[]; note: "resized" | "total-only" | null } {
  const blank = Array.from({ length: judges }, () => "");
  if (saved && saved.length > 0) {
    const values = blank.map((_, i) => (i < saved.length ? String(saved[i]) : ""));
    return { values, note: saved.length === judges ? null : "resized" };
  }
  if (total !== null) {
    blank[0] = String(total);
    return { values: blank, note: judges === 1 ? null : "total-only" };
  }
  return { values: blank, note: null };
}

/* ------------------------------------------------------ publish and undo */

/**
 * A battle as publishing sees it. `c` is the third DJ of the three-way
 * battle. `b` null is a bye from before byes were dropped (migration 0052):
 * still tolerated, never made any more.
 */
export type BattleState = {
  id: string;
  eventId: string | null;
  a: string;
  b: string | null;
  c?: string | null;
  winner: string | null;
  publishedAt: string | null;
  /** 'active' when publish marked a loser out (kept for older reads). */
  loserPrior: string | null;
  /** Each loser publish marked out, and what they were before, so undo puts back exactly that. */
  losersPrior?: Record<string, string> | null;
  /** The winner was the judges' pick in a tie. False flags a tie nobody picked; absent is not checked. */
  winnerPicked?: boolean;
  /** Losers the judges saved (migration 0072): they aren't marked out, and go through. */
  saved?: string[];
  /** Judges' totals and door tickets, when known: publish checks the winner against them again. */
  scoreA?: number | null;
  scoreB?: number | null;
  scoreC?: number | null;
  ticketsA?: number;
  ticketsB?: number;
  ticketsC?: number;
};

type Statuses = Map<string, string>;
export type PublishOutcome =
  | { ok: true; battles: BattleState[]; statuses: Statuses; changed: string[]; through: string[] }
  | { ok: false; problem: string };

/** Everyone in a battle: two DJs, or three in the three-way. */
export const battleDjs = (b: Pick<BattleState, "a" | "b" | "c">): string[] =>
  [b.a, b.b, b.c ?? null].filter((x): x is string => Boolean(x));

const losersOf = (b: BattleState) => battleDjs(b).filter((x) => x !== b.winner);

/**
 * A decided battle checked again, as publish does: door tickets can still be
 * added after the winner was picked, and older battles may have been decided
 * without the judges' scores. Null when it still stands; otherwise what's
 * wrong (no judges' scores saved, or another DJ now has the top score).
 * Mirrors challenger_check_scores (migration 0056).
 */
export function recheckBattle(
  b: Pick<
    BattleState,
    "a" | "b" | "c" | "winner" | "winnerPicked" | "scoreA" | "scoreB" | "scoreC" | "ticketsA" | "ticketsB" | "ticketsC"
  >,
): string | null {
  if (!b.b || !b.winner) return null;
  const three = Boolean(b.c);
  const side: BattleSide | null =
    b.winner === b.a ? "a" : b.winner === b.b ? "b" : three && b.winner === b.c ? "c" : null;
  if (!side) return null;
  const d = decideBattle(b.scoreA ?? null, b.scoreB ?? null, side, three ? { scoreC: b.scoreC ?? null } : null, {
    a: b.ticketsA ?? 0,
    b: b.ticketsB ?? 0,
    c: b.ticketsC ?? 0,
  });
  if (d.ok) {
    if (b.winnerPicked !== false) return null;
    // Level at the top now (a late door ticket or a corrected score), and
    // nobody has picked: the judges have to.
    const open = decideBattle(b.scoreA ?? null, b.scoreB ?? null, null, three ? { scoreC: b.scoreC ?? null } : null, {
      a: b.ticketsA ?? 0,
      b: b.ticketsB ?? 0,
      c: b.ticketsC ?? 0,
    });
    return !open.ok && open.tie ? open.problem : null;
  }
  if (b.scoreA == null || b.scoreB == null || (three && b.scoreC == null)) {
    return "No judges' scores are saved for this battle. Type them in and tap Save scores.";
  }
  return d.problem;
}

/**
 * Publish one Challenger night: every battle on it needs a winner, and every
 * winner still has to stand once door tickets are counted (recheckBattle).
 * Losers still 'active' become 'eliminated' and what they were is kept.
 * Mirrors challenger_publish_night.
 */
export function publishBattleNight(battles: BattleState[], statuses: Statuses, eventId: string, at: string): PublishOutcome {
  const next = battles.map((b) => ({ ...b }));
  const mine = next.filter((b) => b.eventId === eventId && b.b !== null);
  if (mine.length === 0) return { ok: false, problem: "No battles on this night." };
  if (mine.some((b) => b.publishedAt)) return { ok: false, problem: "Already published." };
  const open = mine.filter((b) => !b.winner || !battleDjs(b).includes(b.winner));
  if (open.length) return { ok: false, problem: `Pick a winner for every battle first (${open.length} still to go).` };
  const changedSince = mine.filter((b) => recheckBattle(b) !== null);
  if (changedSince.length) {
    return {
      ok: false,
      problem: `${changedSince.length} battle${changedSince.length === 1 ? " needs" : "s need"} checking first: no judges' scores saved, or door tickets changed the top score since.`,
    };
  }
  const s = new Map(statuses);
  const changed: string[] = [];
  for (const b of mine) {
    const prior: Record<string, string> = {};
    for (const loser of losersOf(b)) {
      if (s.get(loser) === "active") {
        prior[loser] = "active";
        s.set(loser, "eliminated");
        changed.push(loser);
      }
    }
    b.losersPrior = Object.keys(prior).length ? prior : null;
    b.loserPrior = b.losersPrior ? "active" : null;
    b.publishedAt = at;
  }
  return { ok: true, battles: next, statuses: s, changed, through: mine.map((b) => b.winner!) };
}

/**
 * Undo a published night: every loser publish marked out goes back to what
 * they were (only while still 'eliminated': anyone changed by hand since is
 * left alone), and the night's results are private again. The winners picked
 * stay picked. Mirrors challenger_unpublish_night.
 */
export function unpublishBattleNight(battles: BattleState[], statuses: Statuses, eventId: string): PublishOutcome {
  const next = battles.map((b) => ({ ...b }));
  const mine = next.filter((b) => b.eventId === eventId && b.b !== null);
  if (mine.length === 0 || mine.some((b) => !b.publishedAt)) return { ok: false, problem: "This night isn't published." };
  const s = new Map(statuses);
  const changed: string[] = [];
  for (const b of mine) {
    // Before migration 0052 only loserPrior was kept: then it was the one loser's.
    const prior =
      b.losersPrior ??
      (b.loserPrior ? Object.fromEntries(losersOf(b).map((l) => [l, b.loserPrior!])) : {});
    for (const [loser, was] of Object.entries(prior)) {
      if (s.get(loser) === "eliminated") {
        s.set(loser, was);
        changed.push(loser);
      }
    }
    b.loserPrior = null;
    b.losersPrior = null;
    b.publishedAt = null;
  }
  return { ok: true, battles: next, statuses: s, changed, through: [] };
}

/**
 * Who is through to the Quarter Finals so far: the winner of every published
 * battle (one from the three-way too), and a bye row if one is left from
 * before byes were dropped. `waiting` counts battles not published yet.
 */
export function battleWinners(
  battles: (Pick<BattleState, "a" | "b" | "winner" | "publishedAt"> & Partial<Pick<BattleState, "c" | "saved">>)[],
): {
  through: string[];
  waiting: number;
} {
  const through: string[] = [];
  let waiting = 0;
  for (const b of battles) {
    if (b.b === null) through.push(b.a);
    else if (b.publishedAt && b.winner) through.push(b.winner, ...savesOf(b));
    else waiting++;
  }
  return { through, waiting };
}

/* -------------------------------------------------------- judges' saves */

/**
 * The owner's rule, as for the Quarter and Semi Finals (rounds.ts MAX_SAVES):
 * the judges can save up to three DJs who lost on each Knockout night. A saved
 * DJ goes through to the Quarter Finals; the battle's result still stands.
 * The database (migration 0072, challenger_save_dj) enforces it.
 */
export const KNOCKOUT_SAVES_PER_NIGHT = 3;

/**
 * The saves that count on one battle: still in it, and not its winner (a
 * winner changed since, or a DJ moved out, drops off). Mirrors
 * challenger_saves_of.
 */
export function savesOf(b: Partial<Pick<BattleState, "a" | "b" | "c" | "winner" | "saved">>): string[] {
  if (!b.winner || !b.saved?.length) return [];
  const inIt = new Set([b.a, b.b, b.c].filter(Boolean));
  return [...new Set(b.saved)].filter((id) => id !== b.winner && inIt.has(id));
}

/** Saves used on one night. */
export function savesUsed(battles: Pick<BattleState, "a" | "b" | "c" | "winner" | "saved" | "eventId">[], eventId: string): number {
  return battles.filter((b) => b.eventId === eventId && b.b).reduce((n, b) => n + savesOf(b).length, 0);
}

/* -------------------------------------------------------------- emails */

export const BATTLE_KINDS = ["challenger_battle", "challenger_moved", "challenger_reminder", "challenger_result"] as const;
export type BattleKind = (typeof BATTLE_KINDS)[number];

export function isBattleKind(kind: string): kind is BattleKind {
  return (BATTLE_KINDS as readonly string[]).includes(kind);
}

/** One DJ's place in the confirmed Challenger nights, as the emails need it. */
export type Assignment = {
  djId: string;
  /** Their Challenger night; null for a (legacy) bye. */
  eventId: string | null;
  startsAt: string | null;
  doorsAt: string | null;
  /** Null for a (legacy) bye. */
  opponentId: string | null;
  /** The three-way battle only: their other opponent. */
  secondOpponentId?: string | null;
  /**
   * Once the battle's night is published: when, and whether this DJ won.
   * Absent or null while it isn't (or after it is unpublished).
   */
  result?: { publishedAt: string; through: boolean; saved?: boolean } | null;
  /**
   * Off every battle: "out" (marked out, e.g. didn't show) or "waiting" (on
   * the waiting list for a new night). Their email says so.
   */
  standing?: "out" | "waiting" | null;
  /**
   * What "Publish changes" last made final for this DJ (their ref) and when
   * its email is due. A change is never emailed until it's published.
   * Undefined: the older rules, where every change was emailed by itself.
   */
  published?: { ref: string; at: number } | null;
};

/**
 * What a DJ was told, in one string: their night and opponent(s), or "bye".
 * When it differs from what their last email said, they get "Your battle
 * moved". In the three-way the two opponents are sorted, so the same battle
 * always gives the same string whichever side the DJ is on.
 */
export function assignmentRef(a: Pick<Assignment, "eventId" | "opponentId" | "secondOpponentId" | "standing">): string {
  if (a.standing) return a.standing;
  if (!a.opponentId) return "bye";
  const against = a.secondOpponentId ? [a.opponentId, a.secondOpponentId].sort().join("+") : a.opponentId;
  return `${a.eventId ?? "none"}|${against}`;
}

/** A row of the automatic email log, for the battle kinds. */
export type BattleRecorded = { kind: string; seq: number; status: string; attempts?: number | null; ref?: string | null };

export type BattleStage = {
  kind: BattleKind;
  seq: number;
  /** When it is due. */
  at: number;
  /** The last moment it may still go. */
  until: number;
  /** The assignment it is about. */
  ref: string;
  /** Why it is skipped once \`until\` has passed (default BATTLE_SKIP.late). */
  lateReason?: string;
};

/** 10 AM Denver: when the Challenger night reminder goes. */
export const REMINDER_HOUR = 10;

/** The Denver calendar day of an instant, "2026-11-25". */
export function denverDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

/**
 * The reminder for a night: due at 10 AM Denver on its day, good until doors
 * (or the start). Its seq is the date as a number (20261125), so a battle
 * moved to another night gets a reminder for that night too.
 */
export function reminderMoment(startsAt: string, doorsAt: string | null): { seq: number; at: number; until: number } {
  const day = denverDate(startsAt);
  const at = denverLocalToMs(`${day}T${String(REMINDER_HOUR).padStart(2, "0")}:00`) ?? Date.parse(startsAt);
  const doors = doorsAt ? Date.parse(doorsAt) : Number.NaN;
  const until = Number.isFinite(doors) ? Math.min(doors, Date.parse(startsAt)) : Date.parse(startsAt);
  return { seq: Number(day.replaceAll("-", "")), at, until: Math.max(at, until) };
}

/** The result email goes this long after a Knockout night's results are published. */
export const RESULT_DELAY_MS = 3_600_000;
/** How long after it is due the result email may still go. */
export const RESULT_FRESH_MS = 7 * 86_400_000;

/**
 * The result email for a published battle: due an hour after publish, good
 * for 7 days. Always seq 1, so a night unpublished and published again never
 * sends it twice. Null when the publish time can't be read.
 */
export function resultMoment(publishedAt: string): { seq: number; at: number; until: number } | null {
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(published)) return null;
  const at = published + RESULT_DELAY_MS;
  return { seq: 1, at, until: at + RESULT_FRESH_MS };
}

const NOTICE_KINDS = new Set(["challenger_battle", "challenger_moved"]);

/**
 * Every battle email one DJ is owed, worked out from what the log says
 * they were last told.
 *
 *   challenger_battle   once the schedule is confirmed: their night and opponent
 *                     (or the bye)
 *   challenger_moved    whenever their night or opponent changes after that:
 *                     the corrected details, seq 1, 2, ...
 *   challenger_reminder 10 AM on their battle day
 *   challenger_result   an hour after their night's results are published:
 *                     through to the Quarter Finals, or a thank-you
 *
 * A notice is good until their night starts (the bye's has no end). A change
 * is only emailed until 10 AM on the battle day: after that the manager is
 * sorting it out in person, often at the venue, and an email for every swap
 * on the night is noise (the 10 AM reminder already has the day's details).
 * A DJ moved to a later night still hears, since that battle isn't today. A failed
 * last notice is offered again so it can be retried once. Once the battle is
 * published only the result is owed, and only while it stays published.
 */
export function battleStages(a: Assignment, recorded: BattleRecorded[], confirmedAtMs: number): BattleStage[] {
  const ref = assignmentRef(a);
  const stages: BattleStage[] = [];
  if (a.result) {
    // A legacy bye has no result to tell.
    const r = a.opponentId ? resultMoment(a.result.publishedAt) : null;
    // A judges' save is its own letter (seq 2): it still goes if "thank you
    // for playing" already went before the save was made.
    if (r && a.result.saved) stages.push({ kind: "challenger_result", ...r, seq: 2, ref: `${ref}|saved` });
    else if (r) stages.push({ kind: "challenger_result", ...r, ref: `${ref}|${a.result.through ? "through" : "out"}` });
    return stages;
  }
  const startMs = a.startsAt ? Date.parse(a.startsAt) : Number.NaN;
  // A battle with no night can't be told anything useful.
  if (a.opponentId && !Number.isFinite(startMs)) return stages;
  const until = a.opponentId ? startMs : Number.POSITIVE_INFINITY;

  const notices = recorded
    .filter((r) => NOTICE_KINDS.has(r.kind))
    .sort((x, y) => (x.kind === y.kind ? x.seq - y.seq : x.kind === "challenger_battle" ? -1 : 1));
  const last = notices.at(-1);
  if (a.published !== undefined) return publishedStages(a, ref, notices, startMs);
  if (!last) {
    stages.push({ kind: "challenger_battle", seq: 0, at: confirmedAtMs, until, ref });
  } else if ((last.ref ?? null) !== ref) {
    const seq = Math.max(0, ...notices.filter((r) => r.kind === "challenger_moved").map((r) => r.seq)) + 1;
    const sameDay = a.opponentId && a.startsAt ? reminderMoment(a.startsAt, a.doorsAt).at : Number.POSITIVE_INFINITY;
    stages.push(
      sameDay < until
        ? { kind: "challenger_moved", seq, at: confirmedAtMs, until: sameDay, ref, lateReason: BATTLE_SKIP.sameDay }
        : { kind: "challenger_moved", seq, at: confirmedAtMs, until, ref },
    );
  } else if (last.status === "failed") {
    stages.push({ kind: last.kind as BattleKind, seq: last.seq, at: confirmedAtMs, until, ref });
  }

  if (a.opponentId && a.startsAt) {
    const r = reminderMoment(a.startsAt, a.doorsAt);
    stages.push({ kind: "challenger_reminder", seq: r.seq, at: r.at, until: r.until, ref });
  }
  return stages;
}

/**
 * The notices once "Publish changes" decides them: nothing about a change
 * goes until it's published, then one email for where the DJ stands now, due
 * when the publish said (an hour after it). A battle's email is good until
 * the battle starts; "you're through", "you're out" and "waiting list" ones
 * for 7 days. The 10 AM reminder only goes for a published battle, so it never
 * tells a DJ about a change nobody has published.
 */
function publishedStages(a: Assignment, ref: string, notices: BattleRecorded[], startMs: number): BattleStage[] {
  const stages: BattleStage[] = [];
  const pub = a.published;
  if (!pub || pub.ref !== ref) return stages;
  const last = notices.at(-1);
  const until = a.opponentId ? startMs : pub.at + RESULT_FRESH_MS;
  if (!last) {
    stages.push({ kind: "challenger_battle", seq: 0, at: pub.at, until, ref });
  } else if ((last.ref ?? null) !== ref) {
    const seq = Math.max(0, ...notices.filter((r) => r.kind === "challenger_moved").map((r) => r.seq)) + 1;
    stages.push({ kind: "challenger_moved", seq, at: pub.at, until, ref });
  } else if (last.status === "failed") {
    stages.push({ kind: last.kind as BattleKind, seq: last.seq, at: pub.at, until, ref });
  }
  if (a.opponentId && a.startsAt) {
    const r = reminderMoment(a.startsAt, a.doorsAt);
    stages.push({ kind: "challenger_reminder", seq: r.seq, at: r.at, until: r.until, ref });
  }
  return stages;
}

export const BATTLE_SKIP = {
  late: "Not sent: too late by the time the hourly check ran",
  sameDay: "Not sent: changed on the day of the battle (no emails for changes on the day)",
  off: "Not sent: this email is switched off",
  noEmail: "Not sent: no email address on file",
} as const;

export type BattleDecision = { stage: BattleStage; action: "send" | "retry" | "skip"; reason?: string };

/**
 * What to do for one DJ now. Each due stage goes once: sent if still fresh
 * and switched on, otherwise recorded as skipped (so it is never tried again
 * and the log says why). A failed send is tried once more.
 */
export function battleDecisions(
  stages: BattleStage[],
  recorded: BattleRecorded[],
  nowMs: number,
  isOn: (kind: BattleKind) => boolean = () => true,
): BattleDecision[] {
  const out: BattleDecision[] = [];
  for (const stage of stages) {
    if (stage.at > nowMs) continue;
    const rec = recorded.find((r) => r.kind === stage.kind && r.seq === stage.seq);
    const fresh = nowMs <= stage.until;
    if (!rec) {
      if (!fresh) out.push({ stage, action: "skip", reason: stage.lateReason ?? BATTLE_SKIP.late });
      else if (!isOn(stage.kind)) out.push({ stage, action: "skip", reason: BATTLE_SKIP.off });
      else out.push({ stage, action: "send" });
    } else if (rec.status === "failed" && (rec.attempts ?? 1) < 2 && fresh && isOn(stage.kind)) {
      out.push({ stage, action: "retry" });
    }
  }
  return out;
}

export type BattlePlannedState = "scheduled" | "due" | "skipped" | "off" | "paused";

/** What is still to come for one DJ, for "Coming up". */
export function battlePlanned(
  stages: BattleStage[],
  recorded: BattleRecorded[],
  nowMs: number,
  settings: { paused: boolean; on: Record<BattleKind, boolean> },
): { stage: BattleStage; state: BattlePlannedState }[] {
  const out: { stage: BattleStage; state: BattlePlannedState }[] = [];
  for (const d of battleDecisions(stages, recorded, nowMs, (k) => settings.on[k])) {
    if (d.action === "send" || d.action === "retry") out.push({ stage: d.stage, state: settings.paused ? "paused" : "due" });
  }
  for (const stage of stages) {
    if (stage.at <= nowMs) continue;
    const rec = recorded.find((r) => r.kind === stage.kind && r.seq === stage.seq);
    if (rec && rec.status !== "skipped") continue;
    out.push({
      stage,
      state: rec?.status === "skipped" ? "skipped" : settings.paused ? "paused" : !settings.on[stage.kind] ? "off" : "scheduled",
    });
  }
  return out;
}

/* ------------------------------------------------------- the public view */

/** A row of the public_challenger_battles view (migration 0043; the c_ columns from 0052). */
export type PublicBattleRow = {
  season: number;
  locked_at: string;
  confirmed: boolean;
  battle_id: string;
  position: number;
  is_bye: boolean;
  event_id: string | null;
  event_label: string | null;
  event_starts_at: string | null;
  event_doors_at: string | null;
  seed_a: number;
  a_id: string;
  a_slug: string | null;
  a_name: string | null;
  a_photo_url: string | null;
  a_has_press_photo?: boolean | null;
  a_default_photo_id?: string | null;
  seed_b: number | null;
  b_id: string | null;
  b_slug: string | null;
  b_name: string | null;
  b_photo_url: string | null;
  b_has_press_photo?: boolean | null;
  b_default_photo_id?: string | null;
  winner_id: string | null;
  published_at: string | null;
  /** The three-way battle's third DJ; null (or absent before migration 0052) on every other battle. */
  seed_c?: number | null;
  c_id?: string | null;
  c_slug?: string | null;
  c_name?: string | null;
  c_photo_url?: string | null;
  c_has_press_photo?: boolean | null;
  c_default_photo_id?: string | null;
  /**
   * Judges' totals and door tickets (migration 0054): set only once the
   * battle's night is published, null before (and absent before 0054).
   */
  score_a?: number | string | null;
  score_b?: number | string | null;
  score_c?: number | string | null;
  tickets_a?: number | null;
  tickets_b?: number | null;
  tickets_c?: number | null;
  /** The judges' saves (migration 0072): published battles only; absent before it. */
  saved_ids?: string[] | null;
};

export type BattleDj = {
  id: string;
  slug: string;
  name: string;
  seed: number;
  photoUrl: string | null;
  hasPressPhoto: boolean;
  defaultPhotoId: string | null;
  /** Their judges' total, once the battle's night is published (null before, or when none was entered). */
  judges?: number | null;
  /** Their door tickets, once published (null before). */
  tickets?: number | null;
};

export type PublicBattle = {
  id: string;
  position: number;
  a: BattleDj;
  /** Null for a (legacy) bye. */
  b: BattleDj | null;
  /** The third DJ of the three-way battle; null on every other battle. */
  c: BattleDj | null;
  /** Only once published (a legacy bye's is its one DJ). */
  winnerId: string | null;
  /** Losers the judges saved: through to the Quarter Finals too. Published only. */
  savedIds?: string[];
};

export type PublicBattleNight = { id: string; label: string; startsAt: string; doorsAt: string | null; battles: PublicBattle[] };

export type PublicChallengers = {
  lockedAt: string;
  /** The nights are confirmed and public. Before that only the pairings show. */
  confirmed: boolean;
  /** A bye from before byes were dropped (migration 0052). Never made any more. */
  bye: PublicBattle | null;
  /** Everyone straight through without a battle: a legacy bye, or a walkover when their opponent was rescheduled. */
  byes?: PublicBattle[];
  nights: PublicBattleNight[];
  /** Battles with no night shown yet (before the schedule is confirmed). */
  unscheduled: PublicBattle[];
  /** Everyone in it, for profiles. */
  size: number;
};

/** A number from the view (numeric can arrive as a string), or null. */
const viewNum = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function sideOf(r: PublicBattleRow, s: BattleSide): BattleDj | null {
  const pick = <T>(a: T, b: T, c: T) => (s === "a" ? a : s === "b" ? b : c);
  const id = pick(r.a_id, r.b_id, r.c_id ?? null);
  const seed = pick<number | null | undefined>(r.seed_a, r.seed_b, r.seed_c);
  if (!id || seed == null) return null;
  // Scores only for a published battle, whatever the row carries.
  const published = Boolean(r.published_at);
  return {
    id,
    slug: pick(r.a_slug, r.b_slug, r.c_slug ?? null) ?? "",
    name: pick(r.a_name, r.b_name, r.c_name ?? null) ?? "TBD",
    seed,
    photoUrl: pick(r.a_photo_url, r.b_photo_url, r.c_photo_url ?? null) ?? null,
    hasPressPhoto: Boolean(pick(r.a_has_press_photo, r.b_has_press_photo, r.c_has_press_photo)),
    defaultPhotoId: pick(r.a_default_photo_id, r.b_default_photo_id, r.c_default_photo_id) ?? null,
    judges: published ? viewNum(pick(r.score_a, r.score_b, r.score_c)) : null,
    tickets: published ? viewNum(pick(r.tickets_a, r.tickets_b, r.tickets_c)) : null,
  };
}

/** The view's rows as nights of battles, in date and battle order. Null with no rows. */
export function buildPublicChallengers(rows: PublicBattleRow[]): PublicChallengers | null {
  if (rows.length === 0) return null;
  const confirmed = rows.some((r) => r.confirmed);
  const battle = (r: PublicBattleRow): PublicBattle => ({
    id: r.battle_id,
    position: r.position,
    a: sideOf(r, "a")!,
    b: r.is_bye ? null : sideOf(r, "b"),
    c: r.is_bye ? null : sideOf(r, "c"),
    winnerId: r.is_bye ? r.a_id : r.published_at ? r.winner_id : null,
    savedIds: !r.is_bye && r.published_at && r.winner_id ? (r.saved_ids ?? []).filter((id) => id !== r.winner_id) : [],
  });
  const byeRow = rows.find((r) => r.is_bye);
  const played = rows.filter((r) => !r.is_bye);
  const nights = new Map<string, PublicBattleNight>();
  const unscheduled: PublicBattle[] = [];
  for (const r of [...played].sort((x, y) => x.position - y.position || x.seed_a - y.seed_a)) {
    if (confirmed && r.event_id && r.event_label && r.event_starts_at) {
      const n = nights.get(r.event_id) ?? {
        id: r.event_id,
        label: r.event_label,
        startsAt: r.event_starts_at,
        doorsAt: r.event_doors_at,
        battles: [],
      };
      n.battles.push(battle(r));
      nights.set(r.event_id, n);
    } else {
      unscheduled.push(battle(r));
    }
  }
  unscheduled.sort((x, y) => x.a.seed - y.a.seed);
  return {
    lockedAt: rows[0]!.locked_at,
    confirmed,
    bye: byeRow ? battle(byeRow) : null,
    byes: rows.filter((r) => r.is_bye).map(battle),
    nights: [...nights.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    unscheduled,
    size: rows.reduce((n, r) => n + (r.is_bye ? 1 : r.c_id ? 3 : 2), 0),
  };
}

/** Everyone in a public battle: two DJs, or three in the three-way. */
export const publicBattleDjs = (b: PublicBattle): BattleDj[] => [b.a, b.b, b.c].filter((x): x is BattleDj => x !== null);

/** "A and B": names joined for a line. */
const andList = (names: string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** A whole number, or up to two decimals ("27.5"), never float noise. */
const points = (n: number): string => String(Math.round(n * 100) / 100);

/**
 * A DJ's final points in a published battle: judges' total plus 2 a door
 * ticket. Null before publish, or when no judges' total was entered.
 */
export function djPoints(dj: Pick<BattleDj, "judges" | "tickets">): number | null {
  if (dj.judges === null || dj.judges === undefined) return null;
  return Math.round((dj.judges + doorPoints(Math.max(0, dj.tickets ?? 0))) * 100) / 100;
}

/** A published Knockout result, as the card on a DJ's profile reads it. */
export type KnockoutResult = {
  /** "Knockout Night 1 · Wed, Dec 2". */
  header: string;
  /** "Beat JDAWG · through to the Quarter Finals", "Out in the Knockouts · lost to GRVF", ... */
  outcome: string;
  /** They won: through to the Quarter Finals. */
  through: boolean;
  /** They lost, and the judges saved them: through to the Quarter Finals too. */
  saved?: boolean;
  /**
   * Every DJ in the battle, winner first: "GRVF: judges 20 + 3 door tickets (+6) =
   * 26 points", or "JDAWG: judges 22 points" with no tickets. Empty when the
   * judges' totals weren't entered (the tap decided it).
   */
  scores: string[];
  /** The same, as table rows (winner first). Empty when no totals were entered. */
  rows: ScoreRow[];
};

/** One DJ's points in a published battle, as a table row. */
export type ScoreRow = {
  name: string;
  judges: number;
  tickets: number;
  door: number;
  total: number;
  won: boolean;
  /** This is the DJ whose profile it is. */
  me: boolean;
  /** Lost, but saved by the judges. */
  saved: boolean;
};

/**
 * The result card for one DJ in a published battle. Null before the battle's
 * night is published (no winner shown yet) or when they aren't in it: scores
 * never show before publish.
 */
export function knockoutResult(
  b: PublicBattle,
  night: Pick<PublicBattleNight, "label" | "startsAt"> | null,
  djId: string,
  dateOf: (iso: string) => string,
): KnockoutResult | null {
  if (!b.winnerId || !b.b) return null;
  const everyone = publicBattleDjs(b);
  const me = everyone.find((d) => d.id === djId);
  const winner = everyone.find((d) => d.id === b.winnerId);
  if (!me || !winner) return null;
  const others = everyone.filter((d) => d.id !== djId);
  const three = everyone.length > 2;
  const through = winner.id === djId;
  const saved = !through && (b.savedIds ?? []).includes(djId);
  const outcome = saved
    ? `Lost to ${winner.name} · saved by the judges, through to the Quarter Finals`
    : three
      ? through
        ? `Won the three-way battle against ${andList(others.map((o) => o.name))}`
        : `Lost the three-way battle to ${winner.name}`
      : through
        ? `Beat ${others[0]!.name} · through to the Quarter Finals`
        : `Out in the Knockouts · lost to ${winner.name}`;
  // Winner first, then the rest in seed order.
  const order = [winner, ...everyone.filter((d) => d.id !== winner.id).sort((x, y) => x.seed - y.seed)];
  const scores = order.every((d) => d.judges !== null && d.judges !== undefined)
    ? order.map((d) => {
        const door = doorPoints(Math.max(0, d.tickets ?? 0));
        return door
          ? `${d.name}: judges ${points(d.judges!)} + ${d.tickets} door ticket${d.tickets === 1 ? "" : "s"} (+${points(door)}) = ${points(djPoints(d)!)} points`
          : `${d.name}: judges ${points(d.judges!)} points`;
      })
    : [];
  const rows: ScoreRow[] = scores.length
    ? order.map((d) => {
        const tickets = Math.max(0, d.tickets ?? 0);
        return {
          name: d.name,
          judges: d.judges!,
          tickets,
          door: doorPoints(tickets),
          total: djPoints(d)!,
          won: d.id === winner.id,
          me: d.id === djId,
          saved: d.id !== winner.id && (b.savedIds ?? []).includes(d.id),
        };
      })
    : [];
  return {
    header: night ? `${night.label} · ${dateOf(night.startsAt)}` : "Knockouts",
    outcome,
    through,
    ...(saved ? { saved } : {}),
    scores,
    rows,
  };
}

/** What a DJ's profile shows for the Knockouts: their seed, one line, and the result card once published. */
export type KnockoutProfile = { seed: number; line: string; result?: KnockoutResult };

/**
 * A DJ's Knockout night line for their profile: their seed, and their battle
 * ("Wed, Nov 25 · vs #29 KALEIDO", or "Wed, Dec 16 · three-way vs #72 X and
 * #73 Y"), or how it went once published, with the result card (`result`).
 * Null when they aren't in the Knockouts.
 */
export function challengerLine(
  k: PublicChallengers,
  djId: string,
  dateOf: (iso: string) => string,
): KnockoutProfile | null {
  const bye = (k.byes ?? (k.bye ? [k.bye] : [])).find((b) => b.a.id === djId);
  if (bye) {
    return { seed: bye.a.seed, line: "Straight through to the Quarter Finals" };
  }
  const all = [...k.nights.flatMap((n) => n.battles.map((b) => ({ b, night: n as PublicBattleNight | null }))), ...k.unscheduled.map((b) => ({ b, night: null }))];
  const hit = all.find(({ b }) => publicBattleDjs(b).some((d) => d.id === djId));
  if (!hit) return null;
  const everyone = publicBattleDjs(hit.b);
  const me = everyone.find((d) => d.id === djId)!;
  const others = everyone.filter((d) => d.id !== djId);
  const result = knockoutResult(hit.b, hit.night, djId, dateOf);
  if (result) return { seed: me.seed, line: result.outcome, result };
  const against = `${others.length > 1 ? "three-way " : ""}vs ${andList(others.map((o) => `#${o.seed} ${o.name}`))}`;
  return {
    seed: me.seed,
    line: `${hit.night ? `${dateOf(hit.night.startsAt)} · ` : ""}${against}${hit.night ? "" : " · night to be confirmed"}`,
  };
}

/* ------------------------------------------------- the staff-only preview */

/** One DJ in a previewed battle. */
export type PreviewSide = {
  id: string;
  seed: number;
  name: string;
  slug: string | null;
  photoUrl: string | null;
  hasPressPhoto?: boolean;
  defaultPhotoId?: string | null;
};

/** A battle for the front-page preview: simulated, or a real locked one. */
export type PreviewBattle = {
  id: string;
  eventId: string | null;
  position: number;
  a: PreviewSide;
  /** Null only for a legacy bye. */
  b: PreviewSide | null;
  c?: PreviewSide | null;
  /** Real locked battles only: shown once publishedAt is set, as the public view does. */
  winnerId?: string | null;
  publishedAt?: string | null;
  scoreA?: number | null;
  scoreB?: number | null;
  scoreC?: number | null;
  ticketsA?: number;
  ticketsB?: number;
  ticketsC?: number;
  /** The judges' saves; shown once published, as the public view does. */
  saved?: string[];
};

/**
 * The battles as if they were locked now: everyone seeded (ties by the draw),
 * paired top against bottom (the three-way at the bottom), and dealt across
 * `nightIds` (date order) the way "Spread the battles" does. Nothing decided.
 */
export function simulateBattles(seeds: Seeded[], nightIds: string[]): PreviewBattle[] {
  const bySeed = new Map(seeds.map((s) => [s.seed, s]));
  const side = (n: number): PreviewSide => {
    const s = bySeed.get(n)!;
    return { id: s.djId, seed: s.seed, name: s.stageName, slug: s.slug ?? null, photoUrl: s.photoUrl ?? null };
  };
  const pairs = pairSeeds(seeds.length);
  const id = (p: Pairing) => `preview-${p.position}`;
  const slots = new Map(autoSplit(pairs.map(id), nightIds).map((s) => [s.id, s]));
  return pairs.map((p) => ({
    id: id(p),
    eventId: slots.get(id(p))!.eventId,
    position: slots.get(id(p))!.position,
    a: side(p.a),
    b: side(p.b),
    c: p.c === undefined ? null : side(p.c),
  }));
}

/**
 * Preview battles as rows of public_challenger_battles, confirmed: the same
 * rows buildPublicChallengers turns into the front page's Knockouts. A night
 * not in `nights` (hidden, cancelled, gone) shows no night, as the view does.
 * Winners, totals and tickets only for a published battle.
 */
export function previewRows(
  battles: PreviewBattle[],
  nights: { id: string; label: string; startsAt: string; doorsAt: string | null }[],
  opts: { season: number; lockedAt: string },
): PublicBattleRow[] {
  const nightById = new Map(nights.map((n) => [n.id, n]));
  const anyNight = battles.some((b) => b.eventId && nightById.has(b.eventId));
  return battles.map((b) => {
    const night = b.eventId ? (nightById.get(b.eventId) ?? null) : null;
    const pub = b.b ? (b.publishedAt ?? null) : null;
    const s = (x: PreviewSide | null | undefined) => ({
      id: x?.id ?? null,
      slug: x?.slug ?? null,
      name: x?.name ?? null,
      photo: x?.photoUrl ?? null,
      press: x ? Boolean(x.hasPressPhoto) : null,
      def: x?.defaultPhotoId ?? null,
    });
    const [a, bb, c] = [s(b.a), s(b.b), s(b.c)];
    return {
      season: opts.season,
      locked_at: opts.lockedAt,
      confirmed: anyNight,
      battle_id: b.id,
      position: b.position,
      is_bye: b.b === null,
      event_id: night?.id ?? null,
      event_label: night?.label ?? null,
      event_starts_at: night?.startsAt ?? null,
      event_doors_at: night?.doorsAt ?? null,
      seed_a: b.a.seed,
      a_id: b.a.id,
      a_slug: a.slug,
      a_name: a.name,
      a_photo_url: a.photo,
      a_has_press_photo: a.press,
      a_default_photo_id: a.def,
      seed_b: b.b?.seed ?? null,
      b_id: bb.id,
      b_slug: bb.slug,
      b_name: bb.name,
      b_photo_url: bb.photo,
      b_has_press_photo: bb.press,
      b_default_photo_id: bb.def,
      winner_id: b.b === null ? b.a.id : pub ? (b.winnerId ?? null) : null,
      published_at: pub,
      seed_c: b.c?.seed ?? null,
      c_id: c.id,
      c_slug: c.slug,
      c_name: c.name,
      c_photo_url: c.photo,
      c_has_press_photo: c.press,
      c_default_photo_id: c.def,
      score_a: pub ? (b.scoreA ?? null) : null,
      score_b: pub ? (b.scoreB ?? null) : null,
      score_c: pub ? (b.scoreC ?? null) : null,
      tickets_a: pub ? (b.ticketsA ?? 0) : null,
      tickets_b: pub ? (b.ticketsB ?? 0) : null,
      tickets_c: pub && b.c ? (b.ticketsC ?? 0) : null,
      saved_ids: pub && b.winnerId ? savesOf({ a: b.a.id, b: b.b?.id ?? null, c: b.c?.id ?? null, winner: b.winnerId, saved: b.saved }) : [],
    };
  });
}
