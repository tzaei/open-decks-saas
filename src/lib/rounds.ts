/**
 * Season rounds: the rules of each stage, and the arithmetic of a night.
 *
 * Season 2 replaces Season 1's one-code-path-per-night with a list of rounds
 * set up in the admin. Everything that decides an outcome lives here, pure,
 * so it is pinned by tests: totals, what votes are worth, the cut (with its
 * refusals for unscored DJs and ties across the line), and the save limit.
 *
 * Plain data and functions only: imported by server pages, client forms and
 * node:test.
 */

import { denverLocalToMs, isoToDenverLocal } from "./denver-time.ts";

export const ROUND_KINDS = ["draw", "scored", "final"] as const;
export type RoundKind = (typeof ROUND_KINDS)[number];

export const ADVANCE_MODES = ["top_n", "min_score"] as const;
export type AdvanceMode = (typeof ADVANCE_MODES)[number];

export const MAX_JUDGES = 5;

/**
 * The owner's rule: at most three saves on a night, and only once the
 * competition proper starts. Draw nights and the final never have saves.
 * Admin-only: the number is never printed publicly ("at our discretion").
 */
export const MAX_SAVES = 3;

export type RoundRules = {
  name: string;
  kind: RoundKind;
  /** Null on a draw round. */
  judges: number | null;
  judgeMax: number | null;
  /** 0 = no crowd score. */
  crowdMax: number;
  /** 0 = votes don't count. */
  votePointsMax: number;
  advanceMode: AdvanceMode | null;
  advanceCount: number | null;
  minScore: number | null;
  /** Admin-only. Never shown publicly. */
  savesMax: number;
  notes: string | null;
};

export type Round = RoundRules & { id: string; season: number; position: number };

export const ROUND_KIND_LABEL: Record<RoundKind, string> = {
  draw: "Draw nights",
  scored: "Quarter / Semi Final (scored round)",
  final: "The Final Remix",
};

/**
 * The owner's rule: "it's judges only after Open Decks". Fans vote only for
 * the draw nights; from the first scored round to the final, the judges (and
 * a crowd score, if a round has one) decide. Season 2 onwards.
 */
export const JUDGES_ONLY_FROM_SEASON = 2;

/** Plain words for staff wherever a round's online votes would be set. */
export const JUDGES_ONLY_TEXT = "Judges only — fans vote only on draw nights";

/**
 * True when a round of this kind in this season can never count online votes:
 * a scored round or the final from Season 2 on. Season 1 (or no season given)
 * keeps its own rules.
 */
export function isJudgesOnly(kind: RoundKind, season: number | null | undefined): boolean {
  return kind !== "draw" && (season ?? 1) >= JUDGES_ONLY_FROM_SEASON;
}

/**
 * Whether a night run by this round has a fan voting window at all: only when
 * its online votes count for something. Draw nights get theirs from the draw
 * (draw-night.ts), never from the round.
 */
export function roundHasVoting(r: Pick<RoundRules, "kind" | "votePointsMax">): boolean {
  return r.kind !== "draw" && r.votePointsMax > 0;
}

/**
 * The owner's format, as Season setup rounds: Open Decks nights (the draw),
 * the Quarter Finals (top 12) and Semi Finals (the top 5 finalists) and The
 * Final Remix. Knockout nights have no round. Every round after the draws is judges only.
 */
export const STANDARD_FORMAT: RoundRules[] = [
  {
    name: "Open Decks nights",
    kind: "draw",
    judges: null,
    judgeMax: null,
    crowdMax: 0,
    votePointsMax: 0,
    advanceMode: null,
    advanceCount: null,
    minScore: null,
    savesMax: 0,
    notes: null,
  },
  {
    name: "Quarter Finals",
    kind: "scored",
    judges: 3,
    judgeMax: 10,
    crowdMax: 0,
    votePointsMax: 0,
    advanceMode: "top_n",
    advanceCount: 12,
    minScore: null,
    savesMax: 3,
    notes: null,
  },
  {
    name: "Semi Finals",
    kind: "scored",
    judges: 3,
    judgeMax: 10,
    crowdMax: 0,
    votePointsMax: 0,
    advanceMode: "top_n",
    advanceCount: 5,
    minScore: null,
    savesMax: 3,
    notes: null,
  },
  {
    name: "The Final Remix",
    kind: "final",
    judges: 3,
    judgeMax: 10,
    crowdMax: 0,
    votePointsMax: 0,
    advanceMode: "top_n",
    advanceCount: 1,
    minScore: null,
    savesMax: 0,
    notes: null,
  },
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Round 1 · 3 judges out of 10 · votes worth up to 10 · top 12 go through · up to 3 saves". */
export function summarizeRound(r: RoundRules): string {
  if (r.kind === "draw") return `${r.name} · names drawn from the hat · no scoring`;
  const parts = [r.name];
  parts.push(`${plural(r.judges ?? 0, "judge")} out of ${r.judgeMax ?? 0}`);
  if (r.crowdMax > 0) parts.push(`crowd out of ${r.crowdMax}`);
  parts.push(r.votePointsMax > 0 ? `votes worth up to ${r.votePointsMax}` : "judges only");
  if (r.advanceMode === "min_score") {
    parts.push(`${r.minScore ?? 0}+ ${r.kind === "final" ? "wins" : "goes through"}`);
  } else if (r.kind === "final" && (r.advanceCount ?? 1) === 1) {
    parts.push("top score wins");
  } else {
    parts.push(`top ${r.advanceCount ?? 0} ${r.kind === "final" ? "win" : "go through"}`);
  }
  const saves = savesAllowed(r);
  parts.push(saves > 0 ? `up to ${plural(saves, "save")}` : "no saves");
  return parts.join(" · ");
}

/**
 * A night's name with its round's, said once: "Round 2" on round "Round 2
 * (Semis)" reads "Round 2 (Semis)", not "Round 2 (Round 2 (Semis))". When one
 * name already holds the other, the longer one is used alone; otherwise both,
 * "Night 1 · Semi-final".
 */
export function nightWithRound(nightLabel: string, roundName: string): string {
  const label = nightLabel.trim();
  const name = roundName.trim();
  const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const l = norm(label);
  const r = norm(name);
  if (r.trim() === "") return label;
  if (l.trim() === "") return name;
  if (r.includes(l)) return name;
  if (l.includes(r)) return label;
  return `${label} · ${name}`;
}

/**
 * Scored rounds and the final are one night each: the cut and the saves are
 * per night, so two nights sharing one would each take their own top N and
 * their own saves. Every draw night shares the one "Draw nights" round (no
 * cut, no saves). Mirrors events_round_guard in migration 0038.
 */
export function isOneNightRound(kind: RoundKind): boolean {
  return kind !== "draw";
}

/**
 * A warning when a round's "top N go through" can't cut anybody: N is at
 * least the number of DJs who would be in it. Null when the cut bites, the
 * round isn't top-N, or nobody is known to be in it yet.
 */
export function cutCountWarning(r: Pick<RoundRules, "kind" | "advanceMode" | "advanceCount">, djs: number): string | null {
  if (r.kind === "draw" || r.advanceMode !== "top_n" || r.advanceCount === null || djs <= 0) return null;
  if (r.kind === "final" && r.advanceCount === 1) return null;
  if (r.advanceCount < djs) return null;
  return `Top ${r.advanceCount} go through, but only ${plural(djs, "DJ")} would be in it, so nobody would be cut. Lower the number, or check it once the line-up is known.`;
}

/**
 * How the cut works, in plain words, for the Run the night screen. Only the
 * tie-breaks this round really uses are named.
 */
export function cutRuleText(r: RoundRules): string {
  if (r.kind === "draw") return "Draw nights have no cut.";
  if (r.advanceMode === "min_score") {
    return `Everyone scoring ${r.minScore ?? 0} or more ${r.kind === "final" ? "wins" : "goes through"}.`;
  }
  const n = r.advanceCount ?? 1;
  const head =
    r.kind === "final" && n === 1 ? "Highest total wins." : `The top ${n} ${r.kind === "final" ? "win" : "go through"}.`;
  const breaks = ["judges' total"];
  if (r.crowdMax > 0) breaks.push("crowd score");
  if (r.votePointsMax > 0) breaks.push("online votes");
  const list = breaks.length === 1 ? breaks[0] : `${breaks.slice(0, -1).join(", then ")}, then ${breaks.at(-1)}`;
  return `${head} Ties are broken by ${list}. Still tied? You pick.`;
}

/** The saves line for staff. Fine to say inside the team; the public site never prints the number. */
export function savesHint(r: Pick<RoundRules, "kind" | "savesMax">): string | null {
  const n = savesAllowed(r);
  if (n === 0) return null;
  return `Optional. The judges can bring back DJs who missed the cut: up to ${plural(n, "save")}. Fine to tell staff; never announce the number publicly (publicly it's “at our discretion”).`;
}

/** Saves this round really allows: none on draw nights or in a final, never more than MAX_SAVES. */
export function savesAllowed(r: Pick<RoundRules, "kind" | "savesMax">): number {
  if (r.kind !== "scored") return 0;
  return Math.max(0, Math.min(r.savesMax, MAX_SAVES));
}

/**
 * The rules that decide an outcome. Once any night using the round has
 * scores these are locked; the name and the note stay editable.
 */
export const SCORING_RULES = [
  "kind",
  "judges",
  "judgeMax",
  "crowdMax",
  "votePointsMax",
  "advanceMode",
  "advanceCount",
  "minScore",
  "savesMax",
] as const satisfies readonly (keyof RoundRules)[];

const RULE_LABELS: Record<(typeof SCORING_RULES)[number], string> = {
  kind: "kind of round",
  judges: "number of judges",
  judgeMax: "what each judge scores out of",
  crowdMax: "crowd score",
  votePointsMax: "what votes are worth",
  advanceMode: "how DJs go through",
  advanceCount: "how many go through",
  minScore: "minimum score",
  savesMax: "saves",
};

/** Plain-English names of the scoring rules that differ between two versions of a round. */
export function changedScoringRules(before: RoundRules, after: RoundRules): string[] {
  return SCORING_RULES.filter((k) => (before[k] ?? null) !== (after[k] ?? null)).map((k) => RULE_LABELS[k]);
}

/** The most a DJ can score on the night, votes included. */
export function maxTotal(r: RoundRules): number {
  return (r.judges ?? 0) * (r.judgeMax ?? 0) + r.crowdMax + r.votePointsMax;
}

type Validated = { ok: true; value: RoundRules } | { ok: false; message: string };

/**
 * Raw form strings in, a checked round (or one plain-English problem) out.
 *
 * `season`: from Season 2 a scored round or the final is judges only, so its
 * online votes are worth 0 whatever the form sent (isJudgesOnly). Left out,
 * the round is checked as Season 1 did.
 */
export function validateRound(raw: Record<string, string | undefined>, season?: number | null): Validated {
  const s = (k: string) => (raw[k] ?? "").trim();
  const int = (k: string): number | null => {
    const v = s(k);
    if (v === "") return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : NaN;
  };

  const name = s("name");
  if (!name) return { ok: false, message: "Give the round a name, like “Round 1”." };
  if (name.length > 60) return { ok: false, message: "Keep the name under 60 characters." };
  const kind = s("kind") as RoundKind;
  if (!ROUND_KINDS.includes(kind)) return { ok: false, message: "Pick what kind of round it is." };
  const notes = s("notes") || null;

  if (kind === "draw") {
    return {
      ok: true,
      value: {
        name, kind, judges: null, judgeMax: null, crowdMax: 0, votePointsMax: 0,
        advanceMode: null, advanceCount: null, minScore: null, savesMax: 0, notes,
      },
    };
  }

  const judges = int("judges");
  if (judges === null || !Number.isInteger(judges) || judges < 1 || judges > MAX_JUDGES) {
    return { ok: false, message: `Number of judges must be a whole number from 1 to ${MAX_JUDGES}.` };
  }
  const judgeMax = int("judge_max");
  if (judgeMax === null || !Number.isInteger(judgeMax) || judgeMax < 1 || judgeMax > 1000) {
    return { ok: false, message: "“Each judge scores out of” must be a whole number, 1 or more." };
  }
  const crowdMax = int("crowd_max") ?? 0;
  if (!Number.isInteger(crowdMax) || crowdMax < 0 || crowdMax > 1000) {
    return { ok: false, message: "Crowd score must be a whole number. Use 0 to switch it off." };
  }
  // Judges only from Season 2: whatever the form said, votes are worth nothing.
  const votePointsMax = isJudgesOnly(kind, season) ? 0 : (int("vote_points_max") ?? 0);
  if (!Number.isInteger(votePointsMax) || votePointsMax < 0 || votePointsMax > 1000) {
    return { ok: false, message: "Votes worth must be a whole number. Use 0 if votes don't count." };
  }
  const advanceMode = (s("advance_mode") || "top_n") as AdvanceMode;
  if (!ADVANCE_MODES.includes(advanceMode)) {
    return { ok: false, message: "Pick how DJs go through: top scores or a minimum score." };
  }
  let advanceCount: number | null = null;
  let minScore: number | null = null;
  if (advanceMode === "top_n") {
    advanceCount = int("advance_count");
    if (advanceCount === null || !Number.isInteger(advanceCount) || advanceCount < 1 || advanceCount > 500) {
      return { ok: false, message: "Say how many go through: a whole number, 1 or more." };
    }
  } else {
    const v = s("min_score");
    minScore = v === "" ? NaN : Number(v);
    if (!Number.isFinite(minScore) || minScore < 0) {
      return { ok: false, message: "Give the minimum score to go through (0 or more)." };
    }
    if (minScore > maxTotal({ judges, judgeMax, crowdMax, votePointsMax } as RoundRules)) {
      return { ok: false, message: "That minimum is higher than anyone can score in this round." };
    }
  }
  // A final has no saves, whatever the form said.
  const savesMax = kind === "final" ? 0 : (int("saves_max") ?? 0);
  if (!Number.isInteger(savesMax) || savesMax < 0 || savesMax > MAX_SAVES) {
    return { ok: false, message: `Saves must be a whole number from 0 to ${MAX_SAVES}. Use 0 for no saves.` };
  }

  return {
    ok: true,
    value: {
      name, kind, judges, judgeMax, crowdMax, votePointsMax,
      advanceMode, advanceCount, minScore, savesMax, notes,
    },
  };
}

/* ------------------------------------------------------------ the night */

export type NightRow = {
  djId: string;
  stageName: string;
  /** judge_1..judge_5, blank is null (not zero). */
  judges: (number | null)[];
  crowd: number | null;
  /** Frozen by "Count votes"; null until then. */
  votes: number | null;
  /** Unrounded share of the vote points (display rounds it). */
  votePoints: number | null;
  arrived: boolean;
  noShow: boolean;
  /** Set by calling the cut: true through, false not. Null before. */
  advanced: boolean | null;
  saved: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Here and not a no-show: the DJs who are scored and ranked. */
export const isPlaying = (r: NightRow) => r.arrived && !r.noShow;

/**
 * Votes worth, unrounded: the most-voted DJ in the line-up gets the full
 * amount, the rest in proportion. All zero (or votes off) is zero. Ranking
 * uses this exact value, so two DJs who only look level after rounding are
 * never treated as tied.
 */
export function exactVotePoints(votes: number, maxVotes: number, votePointsMax: number): number {
  if (votePointsMax <= 0 || maxVotes <= 0 || votes <= 0) return 0;
  return (votePointsMax * votes) / maxVotes;
}

/** Votes worth, to one decimal, for showing. */
export function votePoints(votes: number, maxVotes: number, votePointsMax: number): number {
  return round1(exactVotePoints(votes, maxVotes, votePointsMax));
}

/** Unrounded vote points for every DJ, from their frozen counts. */
export function votePointsFor(counts: Map<string, number>, votePointsMax: number): Map<string, number> {
  const max = Math.max(0, ...counts.values());
  return new Map([...counts].map(([id, v]) => [id, exactVotePoints(v, max, votePointsMax)]));
}

/** True when every judge this round uses (and the crowd, if on) has a number. */
export function isScored(row: NightRow, r: RoundRules): boolean {
  const judges = row.judges.slice(0, r.judges ?? 0);
  if (judges.length < (r.judges ?? 0) || judges.some((j) => j === null || j === undefined)) return false;
  if (r.crowdMax > 0 && row.crowd === null) return false;
  return true;
}

/** True when a judge box this round uses, or the crowd box if it's on, has a number. */
export function hasScoresInUse(row: NightRow, r: RoundRules): boolean {
  if (row.judges.slice(0, r.judges ?? 0).some((j) => j !== null && j !== undefined)) return true;
  return r.crowdMax > 0 && row.crowd !== null;
}

/** Any number at all on the row (any judge box, crowd or a vote count). Locks the round's rules. */
export function hasAnyScore(row: Pick<NightRow, "judges" | "crowd" | "votes">): boolean {
  return row.judges.some((j) => j !== null && j !== undefined) || row.crowd !== null || row.votes !== null;
}

const judgeSum = (row: NightRow, r: RoundRules) =>
  row.judges.slice(0, r.judges ?? 0).reduce<number>((a, j) => a + (j ?? 0), 0);

/** Judges + crowd + vote points, to one decimal, for showing. Null while anything is blank. */
export function nightTotal(row: NightRow, r: RoundRules): number | null {
  if (!isScored(row, r)) return null;
  const crowd = r.crowdMax > 0 ? (row.crowd ?? 0) : 0;
  const votes = r.votePointsMax > 0 ? (row.votePoints ?? 0) : 0;
  return round1(judgeSum(row, r) + crowd + votes);
}

/** Checks one typed score. Blank clears it. */
export function checkScore(raw: string, max: number): { ok: true; value: number | null } | { ok: false; message: string } {
  const v = raw.trim();
  if (v === "") return { ok: true, value: null };
  const n = Number(v);
  if (!Number.isInteger(n)) return { ok: false, message: "Scores are whole numbers." };
  if (n < 0 || n > max) return { ok: false, message: `Scores go from 0 to ${max}.` };
  return { ok: true, value: n };
}

export type Ranked = NightRow & {
  /** One decimal, for showing. */
  total: number | null;
  /** Unrounded total the ranking uses. */
  exact: number | null;
  judgeTotal: number;
  crowdScore: number;
  /** Raw votes, the last tie-break; 0 when votes don't count this round. */
  tieVotes: number;
  rank: number | null;
};

const byName = (a: { stageName: string }, b: { stageName: string }) =>
  a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" });

/** Floating-point noise is not a difference: 1/3 + 2/3 and 1 are level. */
const EPS = 1e-9;
const cmp = (a: number, b: number) => (Math.abs(a - b) < EPS ? 0 : b - a);

/**
 * Highest first on the unrounded total, then the tie-breaks in order: judges'
 * total, crowd score, raw vote count. Zero means truly level.
 */
function compareRanked(a: Ranked, b: Ranked): number {
  if (a.exact === null || b.exact === null) return 0;
  return (
    cmp(a.exact, b.exact) ||
    cmp(a.judgeTotal, b.judgeTotal) ||
    cmp(a.crowdScore, b.crowdScore) ||
    cmp(a.tieVotes, b.tieVotes)
  );
}

/**
 * Playing DJs, highest first. Ranked on unrounded totals with tie-breaks
 * (judges, then crowd, then raw votes). DJs still level after every
 * tie-break share a rank (1, 2, 2, 4). Unscored last.
 */
export function rankNight(rows: NightRow[], r: RoundRules): Ranked[] {
  const playing = rows.filter(isPlaying);
  const maxVotes = Math.max(0, ...playing.map((x) => x.votes ?? 0));
  const withTotal: Ranked[] = playing.map((row) => {
    const scored = isScored(row, r);
    const judgeTotal = judgeSum(row, r);
    const crowdScore = r.crowdMax > 0 ? (row.crowd ?? 0) : 0;
    const vp =
      r.votePointsMax <= 0
        ? 0
        : row.votes !== null
          ? exactVotePoints(row.votes, maxVotes, r.votePointsMax)
          : (row.votePoints ?? 0);
    return {
      ...row,
      judgeTotal,
      crowdScore,
      tieVotes: r.votePointsMax > 0 ? (row.votes ?? 0) : 0,
      exact: scored ? judgeTotal + crowdScore + vp : null,
      total: nightTotal(row, r),
      rank: null,
    };
  });
  withTotal.sort((a, b) => {
    if (a.exact === null && b.exact === null) return byName(a, b);
    if (a.exact === null) return 1;
    if (b.exact === null) return -1;
    return compareRanked(a, b) || byName(a, b);
  });
  let lastRank = 0;
  return withTotal.map((row, i) => {
    if (row.exact === null) return row;
    const prev = i > 0 ? withTotal[i - 1]! : null;
    const rank = prev && prev.exact !== null && compareRanked(prev, row) === 0 ? lastRank : i + 1;
    lastRank = rank;
    return { ...row, rank };
  });
}

export type CutTie = {
  /** Everyone level at the line after every tie-break. */
  tied: { djId: string; stageName: string }[];
  /** How many of them go through. */
  places: number;
};

export type CutCall = { through: string[]; problem: string | null; tie: CutTie | null };

/**
 * Who goes through. Refuses rather than guesses: anybody unscored, votes not
 * yet counted, or a tie still level across the line after every tie-break is
 * for a person to settle. A tie is never settled here: it comes back flagged,
 * and only `tiePicks` (the admin's choice of exactly `places` of the tied
 * DJs) lets the cut through. No-shows never go through.
 */
export function callCut(rows: NightRow[], r: RoundRules, tiePicks: string[] = []): CutCall {
  const refuse = (problem: string, tie: CutTie | null = null): CutCall => ({ through: [], problem, tie });
  if (r.kind === "draw") return refuse("Draw nights have no cut.");
  const playing = rows.filter(isPlaying);
  if (playing.length === 0) return refuse("Nobody is checked in as playing.");
  const unscored = playing.filter((row) => !isScored(row, r));
  if (unscored.length > 0) return refuse(`Not scored yet: ${unscored.map((x) => x.stageName).join(", ")}.`);
  if (r.votePointsMax > 0 && playing.some((row) => row.votes === null)) {
    return refuse("Count the votes first, so they're part of the totals.");
  }
  const ranked = rankNight(rows, r);

  if (r.advanceMode === "min_score") {
    const line = r.minScore ?? 0;
    return { through: ranked.filter((x) => (x.exact ?? 0) >= line - EPS).map((x) => x.djId), problem: null, tie: null };
  }

  const places = r.advanceCount ?? 1;
  if (ranked.length <= places) return { through: ranked.map((x) => x.djId), problem: null, tie: null };
  const lastIn = ranked[places - 1]!;
  const firstOut = ranked[places]!;
  if (compareRanked(lastIn, firstOut) !== 0) {
    return { through: ranked.slice(0, places).map((x) => x.djId), problem: null, tie: null };
  }

  // Level across the line after every tie-break: the admin decides.
  const tiedRows = ranked.filter((x) => compareRanked(x, lastIn) === 0);
  const clear = ranked.filter((x) => compareRanked(x, lastIn) < 0);
  const tie: CutTie = {
    tied: tiedRows.map((x) => ({ djId: x.djId, stageName: x.stageName })),
    places: places - clear.length,
  };
  const tiedIds = new Set(tiedRows.map((x) => x.djId));
  const picks = [...new Set(tiePicks)];
  if (picks.length === 0) {
    return refuse(
      `Tied on ${lastIn.total} across the line (judges, crowd and votes all level): ${tie.tied
        .map((x) => x.stageName)
        .join(", ")}. ${tie.places} of them go${tie.places === 1 ? "es" : ""} through. You decide who.`,
      tie,
    );
  }
  if (picks.some((id) => !tiedIds.has(id)) || picks.length !== tie.places) {
    return refuse(`Pick exactly ${tie.places} of the tied DJs to go through.`, tie);
  }
  return { through: [...clear.map((x) => x.djId), ...picks], problem: null, tie };
}

/** Saves: only below the line, only after the cut, never past the limit. */
export function saveProblem(rows: NightRow[], djId: string, r: RoundRules): string | null {
  const allowed = savesAllowed(r);
  if (allowed === 0) return r.kind === "final" ? "A final has no saves." : "This round has no saves.";
  const row = rows.find((x) => x.djId === djId);
  if (!row) return "That DJ isn't in tonight's line-up.";
  if (row.advanced === null) return "Call the cut before using saves.";
  if (row.advanced) return `${row.stageName} is already through.`;
  if (!isPlaying(row)) return `${row.stageName} didn't play tonight, so can't be saved.`;
  if (row.saved) return `${row.stageName} is already saved.`;
  const used = rows.filter((x) => x.saved).length;
  if (used >= allowed) return `All ${allowed} saves are used. Undo one to save somebody else.`;
  return null;
}

/**
 * What the saved call says, for the line at the top of Rank & cut once the
 * cut is called: who is through, in rank order, and how many are below the
 * line. Read from the night's rows, not from the button's reply, so it is
 * still there after the page reloads. Null before the cut is called.
 */
export function cutCalledSummary(rows: NightRow[], r: RoundRules): string | null {
  if (!rows.some((x) => x.advanced !== null)) return null;
  const order = new Map(rankNight(rows, r).map((x, i) => [x.djId, i]));
  const place = (x: NightRow) => order.get(x.djId) ?? Number.MAX_SAFE_INTEGER;
  const through = rows
    .filter((x) => x.advanced === true)
    .sort((a, b) => place(a) - place(b))
    .map((x) => x.stageName);
  const below = rows.filter((x) => x.advanced === false && isPlaying(x)).length;
  const belowText = below > 0 ? ` ${below} below the line.` : "";
  if (through.length === 0) return `Cut called: nobody through.${belowText}`;
  if (r.kind === "final") {
    return `Result called: ${through.join(", ")} ${through.length === 1 ? "wins" : "win"}.${belowText}`;
  }
  return `Cut called: ${through.length} through: ${through.join(", ")}.${belowText}`;
}

/** Out after publish: called below the line and not saved (no-shows included). */
export const isOut = (row: NightRow) => row.advanced === false && !row.saved;

export type StepKey = "lineup" | "checkin" | "score" | "cut" | "saves" | "publish";
export type StepState = {
  key: StepKey;
  label: string;
  done: boolean;
  open: boolean;
  why: string | null;
  /** Something to fix before this step is done, even though the next one has opened. */
  todo: string | null;
};

export const STEP_LABELS: Record<StepKey, string> = {
  lineup: "Line-up",
  checkin: "Check in",
  score: "Score",
  cut: "Rank & cut",
  saves: "Saves",
  publish: "Publish",
};

/**
 * Each step opens only once the one before it is done. A round with no saves
 * (a final, or saves set to 0) has no Saves step at all.
 *
 * `missing` is how many DJs still in this season aren't on the line-up. The
 * line-up isn't done while anyone is missing, but Check in still opens once
 * somebody is on it: a night of the same stage split over two dates has only
 * part of the season on each.
 */
export function nightSteps(rows: NightRow[], r: RoundRules, published: boolean, missing = 0): StepState[] {
  const playing = rows.filter(isPlaying);
  const done: Record<StepKey, boolean> = {
    lineup: rows.length > 0 && missing === 0,
    checkin: rows.length > 0 && rows.every((x) => x.arrived || x.noShow) && playing.length > 0,
    score: playing.length > 0 && playing.every((x) => isScored(x, r)),
    cut: rows.length > 0 && rows.every((x) => x.advanced !== null),
    // Optional, so it never blocks Publish; but it isn't "done" (and folded
    // away) while somebody who played is below the line and a save is left.
    saves:
      published ||
      (rows.length > 0 &&
        rows.every((x) => x.advanced !== null) &&
        (rows.filter((x) => x.saved).length >= savesAllowed(r) ||
          !rows.some((x) => x.advanced === false && isPlaying(x) && !x.saved))),
    publish: published,
  };
  const why: Record<StepKey, string> = {
    lineup: "",
    checkin: "Add the line-up first.",
    score: "Check everyone in (or mark them a no-show) first.",
    cut: "Finish scoring everyone who played first.",
    saves: "Call the cut first.",
    publish: "Call the cut first.",
  };
  const order: StepKey[] =
    savesAllowed(r) > 0
      ? ["lineup", "checkin", "score", "cut", "saves", "publish"]
      : ["lineup", "checkin", "score", "cut", "publish"];
  // What lets the next step open. Only the line-up differs from "done".
  const ready = (key: StepKey) => (key === "lineup" ? rows.length > 0 : key === "saves" ? done.cut : done[key]);
  let blocked = false;
  return order.map((key) => {
    const open = !blocked;
    if (!ready(key)) blocked = true;
    const todo =
      key === "lineup" && rows.length > 0 && missing > 0 && !published
        ? `${plural(missing, "DJ")} still in ${missing === 1 ? "isn't" : "aren't"} on the line-up.`
        : null;
    return { key, label: STEP_LABELS[key], done: done[key], open, why: open ? null : why[key], todo };
  });
}

/* ------------------------------------------------------- vote windows */

export type VoteWindow = { opensMs: number; closesMs: number };

const ymdUtc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/**
 * The default voting window for a scored night: Friday 12:00 to Monday 12:00
 * in Denver, the most recent one that has closed by the time the night
 * starts. A Wednesday night gets the weekend just before it; a Monday-evening
 * night gets that same Monday's noon close. Wall-clock, so across a clock
 * change the window is 71 or 73 hours, but always noon to noon.
 *
 * Only for a round whose votes count (Season 1's way). From Season 2 every
 * round after the draw nights is judges only, so no night is given one.
 */
export function defaultVoteWindow(nightStartMs: number): VoteWindow {
  const local = isoToDenverLocal(nightStartMs) ?? new Date(nightStartMs).toISOString().slice(0, 16);
  const [y, m, d] = local.slice(0, 10).split("-").map(Number) as [number, number, number];
  for (let back = 0; back <= 7; back++) {
    if (new Date(Date.UTC(y, m - 1, d - back)).getUTCDay() !== 1) continue;
    const closesMs = denverLocalToMs(`${ymdUtc(y, m, d - back)}T12:00`)!;
    if (closesMs > nightStartMs) continue;
    const opensMs = denverLocalToMs(`${ymdUtc(y, m, d - back - 3)}T12:00`)!;
    return { opensMs, closesMs };
  }
  // Unreachable: some Monday in the last eight days closed before the night.
  throw new Error("No Monday before the night");
}

/** Longest window staff can set, so a typo in the year can't open voting for months. */
export const MAX_WINDOW_DAYS = 14;

/** Two Denver datetime-local strings in, a checked window (or one plain-English problem) out. */
export function checkVoteWindow(
  opensLocal: string,
  closesLocal: string,
): { ok: true; value: VoteWindow } | { ok: false; message: string } {
  const opensMs = denverLocalToMs(opensLocal);
  const closesMs = denverLocalToMs(closesLocal);
  if (opensMs === null || closesMs === null) {
    return { ok: false, message: "Give both a date and a time for when voting opens and closes." };
  }
  if (closesMs <= opensMs) return { ok: false, message: "Voting has to close after it opens." };
  if (closesMs - opensMs > MAX_WINDOW_DAYS * 86_400_000) {
    return { ok: false, message: `Keep the voting window under ${MAX_WINDOW_DAYS} days.` };
  }
  return { ok: true, value: { opensMs, closesMs } };
}

export type WindowState = "unset" | "upcoming" | "open" | "closed";

/** Where a voting window stands at `nowMs`. Opens inclusive, closes exclusive. */
export function windowState(opens: string | number | null, closes: string | number | null, nowMs: number): WindowState {
  const o = typeof opens === "string" ? Date.parse(opens) : opens;
  const c = typeof closes === "string" ? Date.parse(closes) : closes;
  if (o === null || c === null || !Number.isFinite(o) || !Number.isFinite(c)) return "unset";
  if (nowMs < o) return "upcoming";
  if (nowMs < c) return "open";
  return "closed";
}

/** Is a vote cast at `atMs` inside the window? Opens inclusive, closes exclusive. */
export const inVoteWindow = (atMs: number, w: VoteWindow) => atMs >= w.opensMs && atMs < w.closesMs;
