/**
 * The battle board's unsaved changes. Each drag on the board adds one step
 * here; the board shows the battles with every step applied, and nothing is
 * saved until "Save changes" sends the steps, in order, to the same server
 * actions the change tools use. These rules mirror what those actions do in
 * the database, so what's on screen is what saving will make.
 */

export type DraftDj = { id: string; name: string; seed: number };
export type DraftBattle = { id: string; eventId: string; position: number; tickets: number; djs: DraftDj[] };
export type DraftWaiting = { id: string; name: string; seed: number; note: string | null };
export type DraftBye = { battleId: string; eventId: string; dj: DraftDj };
export type DraftState = { battles: DraftBattle[]; waiting: DraftWaiting[]; byes: DraftBye[] };

export type DraftOp =
  /** Two DJs in two battles trade places (each keeps their seed). */
  | { kind: "swap"; a: string; b: string }
  /** out1 and out2 (in two head-to-heads) didn't show: out. Their opponents battle each other. */
  | { kind: "pairOut"; out1: string; out2: string }
  /** Off their battle onto the waiting list. Head to head: the opponent goes through (`through`) or waits too (`hold`). */
  | { kind: "hold"; dj: string; mode: "through" | "hold" | null }
  /** Didn't show: out. Head to head: the opponent goes through. */
  | { kind: "out"; dj: string }
  /** A waiting DJ joins a head-to-head, making a three-way. */
  | { kind: "join"; dj: string; battleId: string }
  /** Two waiting DJs: a new battle at the end of a night. */
  | { kind: "newBattle"; dj: string; other: string; eventId: string; tempId: string }
  /** A waiting DJ battles a DJ who was going straight through. */
  | { kind: "bye"; dj: string; battleId: string }
  /** A waiting DJ is out of the Knockouts (didn't show, disqualified). */
  | { kind: "drop"; dj: string };

/** Battles made on the board and not saved yet: their real id comes when saved. */
export const isTempBattle = (id: string) => id.startsWith("new-");

const bySeed = (a: DraftDj, b: DraftDj) => a.seed - b.seed;
const clone = (s: DraftState): DraftState => ({
  battles: s.battles.map((b) => ({ ...b, djs: [...b.djs] })),
  waiting: [...s.waiting],
  byes: [...s.byes],
});
const battleOf = (s: DraftState, dj: string) => s.battles.find((b) => b.djs.some((d) => d.id === dj));
const lastPosition = (s: DraftState, eventId: string) =>
  Math.max(0, ...s.battles.filter((b) => b.eventId === eventId).map((b) => b.position));
const toWaiting = (d: DraftDj): DraftWaiting => ({ id: d.id, name: d.name, seed: d.seed, note: null });

/** One step applied, or why it can't be (the battles changed under it). */
export function applyOp(state: DraftState, op: DraftOp): { ok: true; state: DraftState } | { ok: false; problem: string } {
  const s = clone(state);
  const gone = { ok: false as const, problem: "Someone changed these battles since. Undo this move and try again." };
  switch (op.kind) {
    case "swap": {
      const x = battleOf(s, op.a);
      const y = battleOf(s, op.b);
      if (!x || !y || x === y) return gone;
      const da = x.djs.find((d) => d.id === op.a)!;
      const db = y.djs.find((d) => d.id === op.b)!;
      x.djs = x.djs.map((d) => (d.id === op.a ? db : d));
      y.djs = y.djs.map((d) => (d.id === op.b ? da : d));
      return { ok: true, state: s };
    }
    case "pairOut": {
      const x = battleOf(s, op.out1);
      const y = battleOf(s, op.out2);
      if (!x || !y || x === y || x.djs.length !== 2 || y.djs.length !== 2) return gone;
      const k1 = x.djs.find((d) => d.id !== op.out1)!;
      const k2 = y.djs.find((d) => d.id !== op.out2)!;
      x.djs = [k1, k2].sort(bySeed);
      x.tickets += y.tickets;
      s.battles = s.battles.filter((b) => b !== y);
      return { ok: true, state: s };
    }
    case "hold":
    case "out": {
      const x = battleOf(s, op.dj);
      if (!x) return gone;
      const me = x.djs.find((d) => d.id === op.dj)!;
      if (op.kind === "hold") s.waiting.push(toWaiting(me));
      if (x.djs.length === 3) {
        x.djs = x.djs.filter((d) => d.id !== op.dj);
        return { ok: true, state: s };
      }
      const opp = x.djs.find((d) => d.id !== op.dj)!;
      s.battles = s.battles.filter((b) => b !== x);
      if (op.kind === "hold" && op.mode === "hold") s.waiting.push(toWaiting(opp));
      else s.byes.push({ battleId: x.id, eventId: x.eventId, dj: opp });
      return { ok: true, state: s };
    }
    case "join": {
      const w = s.waiting.find((d) => d.id === op.dj);
      const x = s.battles.find((b) => b.id === op.battleId);
      if (!w || !x || x.djs.length !== 2) return gone;
      s.waiting = s.waiting.filter((d) => d.id !== op.dj);
      x.djs = [...x.djs, { id: w.id, name: w.name, seed: w.seed }];
      return { ok: true, state: s };
    }
    case "newBattle": {
      const w1 = s.waiting.find((d) => d.id === op.dj);
      const w2 = s.waiting.find((d) => d.id === op.other);
      if (!w1 || !w2 || w1 === w2) return gone;
      s.waiting = s.waiting.filter((d) => d !== w1 && d !== w2);
      s.battles.push({
        id: op.tempId,
        eventId: op.eventId,
        position: lastPosition(s, op.eventId) + 1,
        tickets: 0,
        djs: [w1, w2].map((d) => ({ id: d.id, name: d.name, seed: d.seed })).sort(bySeed),
      });
      return { ok: true, state: s };
    }
    case "drop": {
      if (!s.waiting.some((d) => d.id === op.dj)) return gone;
      s.waiting = s.waiting.filter((d) => d.id !== op.dj);
      return { ok: true, state: s };
    }
    case "bye": {
      const w = s.waiting.find((d) => d.id === op.dj);
      const bye = s.byes.find((b) => b.battleId === op.battleId);
      if (!w || !bye) return gone;
      s.waiting = s.waiting.filter((d) => d !== w);
      s.byes = s.byes.filter((b) => b !== bye);
      s.battles.push({
        id: bye.battleId,
        eventId: bye.eventId,
        position: lastPosition(s, bye.eventId) + 1,
        tickets: 0,
        djs: [bye.dj, { id: w.id, name: w.name, seed: w.seed }].sort(bySeed),
      });
      return { ok: true, state: s };
    }
  }
}

/**
 * Every step in order. A step that no longer fits (someone else changed the
 * battles meanwhile) is skipped and reported, and the rest still apply.
 */
export function applyOps(base: DraftState, ops: DraftOp[]): { state: DraftState; problems: { index: number; problem: string }[] } {
  let state = base;
  const problems: { index: number; problem: string }[] = [];
  ops.forEach((op, index) => {
    const r = applyOp(state, op);
    if (r.ok) state = r.state;
    else problems.push({ index, problem: r.problem });
  });
  return { state, problems };
}

/** Every DJ a step touches, to mark them "moved, not saved" on the board. */
export function touched(op: DraftOp, before: DraftState): string[] {
  const opp = (dj: string) => before.battles.find((b) => b.djs.some((d) => d.id === dj))?.djs.map((d) => d.id) ?? [dj];
  switch (op.kind) {
    case "swap":
      return [op.a, op.b];
    case "pairOut":
      return [...opp(op.out1), ...opp(op.out2)];
    case "hold":
    case "out":
      return opp(op.dj);
    case "join":
      return [op.dj, ...(before.battles.find((b) => b.id === op.battleId)?.djs.map((d) => d.id) ?? [])];
    case "newBattle":
      return [op.dj, op.other];
    case "drop":
      return [op.dj];
    case "bye":
      return [op.dj, ...(before.byes.find((b) => b.battleId === op.battleId) ? [before.byes.find((b) => b.battleId === op.battleId)!.dj.id] : [])];
  }
}
