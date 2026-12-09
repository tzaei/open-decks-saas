/**
 * How a change to the Knockout battles affects the seeding, in words, so a
 * manager sees it before they save.
 *
 * The battles were set on purpose: top seed plays bottom seed (so every
 * head-to-head's two seeds add up to about the same number), the three-way
 * is the lowest seeds, and the top DJs are spread evenly over the nights.
 * `seedingWarnings` compares the battles before and after a change and says
 * what it would upset. Pure: the same data in, the same words out.
 */

export type SeedDj = { id: string; name: string; seed: number };
export type SeedBattle = { id: string; eventId: string | null; djs: SeedDj[] };
export type SeedNight = { id: string; label: string };

/** How far a head-to-head's seeds can drift from the seeded pairing before it's called lopsided. */
const LOPSIDED = 8;

/** The seeded pairing sum: what a head-to-head's two seeds normally add up to (top v bottom). */
export function pairingSum(battles: SeedBattle[]): number | null {
  const sums = battles.filter((b) => b.djs.length === 2).map((b) => b.djs[0]!.seed + b.djs[1]!.seed).sort((a, b) => a - b);
  if (!sums.length) return null;
  return sums[Math.floor(sums.length / 2)]!;
}

/** The top third of the field by seed: the DJs who were spread over the nights. */
const topCut = (battles: SeedBattle[]) => Math.ceil(battles.reduce((n, b) => n + b.djs.length, 0) / 3);

function topPerNight(battles: SeedBattle[], cut: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of battles) {
    if (!b.eventId) continue;
    out.set(b.eventId, (out.get(b.eventId) ?? 0) + b.djs.filter((d) => d.seed <= cut).length);
  }
  return out;
}

const spreadOf = (m: Map<string, number>) => (m.size ? Math.max(...m.values()) - Math.min(...m.values()) : 0);

/**
 * What a change would do to the seeding, as warnings in plain words (none if
 * it keeps things as fair as they were). `changed` is the battles the change
 * touches, by id.
 */
export function seedingWarnings(before: SeedBattle[], after: SeedBattle[], changed: string[], nights: SeedNight[]): string[] {
  const out: string[] = [];
  const sum = pairingSum(before);
  const label = (id: string | null) => nights.find((n) => n.id === id)?.label ?? "that night";

  // 1. Lopsided head-to-heads: the seeds no longer add up to the seeded pairing.
  if (sum !== null) {
    for (const b of after.filter((x) => changed.includes(x.id) && x.djs.length === 2)) {
      const [x, y] = [...b.djs].sort((p, q) => p.seed - q.seed) as [SeedDj, SeedDj];
      const was = before.find((o) => o.id === b.id);
      const wasOff = was && was.djs.length === 2 ? Math.abs(was.djs[0]!.seed + was.djs[1]!.seed - sum) : 0;
      const off = x.seed + y.seed - sum;
      if (Math.abs(off) > LOPSIDED && Math.abs(off) > wasOff) {
        const normally = Math.max(1, sum - x.seed);
        out.push(
          `${x.name} (#${x.seed}) would face ${y.name} (#${y.seed}). Seeded, #${x.seed} plays around #${normally}: this battle is ${
            off > 0 ? "easier" : "harder"
          } for ${x.name} than the seeding says.`,
        );
      }
    }
  }

  // 2. A top seed in a three-way, which is meant for the lowest seeds.
  const cut = topCut(before);
  for (const b of after.filter((x) => changed.includes(x.id) && x.djs.length === 3)) {
    const top = b.djs.filter((d) => d.seed <= cut);
    if (top.length) {
      out.push(
        `${top.map((d) => `${d.name} (#${d.seed})`).join(" and ")} would be in a three-way, where only one of three goes through. Three-ways are normally for the lowest seeds.`,
      );
    }
  }

  // 3. The top DJs no longer spread evenly over the nights.
  const pre = topPerNight(before, cut);
  const post = topPerNight(after, cut);
  if (spreadOf(post) > spreadOf(pre) && spreadOf(post) >= 2) {
    const most = [...post.entries()].sort((a, b) => b[1] - a[1])[0]!;
    const least = [...post.entries()].sort((a, b) => a[1] - b[1])[0]!;
    out.push(
      `${label(most[0])} would have ${most[1]} of the top ${cut} seeds and ${label(least[0])} only ${least[1]}. The top DJs were spread evenly over the nights.`,
    );
  }

  // 4. The nights no longer have the same number of battles.
  const count = (bs: SeedBattle[]) => {
    const m = new Map<string, number>();
    for (const b of bs) if (b.eventId) m.set(b.eventId, (m.get(b.eventId) ?? 0) + 1);
    return m;
  };
  if (spreadOf(count(after)) > spreadOf(count(before))) {
    out.push("The nights would no longer have the same number of battles.");
  }
  return out;
}

/* ------------------------------------------------ what each change does */

const clone = (bs: SeedBattle[]) => bs.map((b) => ({ ...b, djs: [...b.djs] }));

/** Two DJs trade places. */
export function afterSwapDjs(bs: SeedBattle[], a: string, b: string): SeedBattle[] {
  const out = clone(bs);
  const x = out.find((o) => o.djs.some((d) => d.id === a));
  const y = out.find((o) => o.djs.some((d) => d.id === b));
  if (!x || !y || x === y) return out;
  const da = x.djs.find((d) => d.id === a)!;
  const db = y.djs.find((d) => d.id === b)!;
  x.djs = x.djs.map((d) => (d.id === a ? db : d));
  y.djs = y.djs.map((d) => (d.id === b ? da : d));
  return out;
}

/** Two battles trade nights. */
export function afterSwapBattles(bs: SeedBattle[], x: string, y: string): SeedBattle[] {
  const out = clone(bs);
  const bx = out.find((o) => o.id === x);
  const by = out.find((o) => o.id === y);
  if (!bx || !by) return out;
  [bx.eventId, by.eventId] = [by.eventId, bx.eventId];
  return out;
}

/** One DJ leaves their battle and joins another. */
export function afterMoveDj(bs: SeedBattle[], dj: string, target: string): SeedBattle[] {
  const out = clone(bs);
  const from = out.find((o) => o.djs.some((d) => d.id === dj));
  const to = out.find((o) => o.id === target);
  if (!from || !to || from === to) return out;
  const me = from.djs.find((d) => d.id === dj)!;
  from.djs = from.djs.filter((d) => d.id !== dj);
  to.djs = [...to.djs, me];
  return out;
}

/** A battle moves to another night. */
export function afterMoveBattle(bs: SeedBattle[], id: string, eventId: string): SeedBattle[] {
  return clone(bs).map((b) => (b.id === id ? { ...b, eventId } : b));
}

/** One DJ leaves a three-way (and the competition). */
export function afterDrop(bs: SeedBattle[], dj: string): SeedBattle[] {
  return clone(bs).map((b) => ({ ...b, djs: b.djs.filter((d) => d.id !== dj) }));
}

/**
 * A DJ is rescheduled into another battle (a three-way). Their old opponent
 * gets `fill` in their place (moved out of a three-way), or plays nobody (a
 * walkover: their battle is left with one DJ).
 */
export function afterReschedule(bs: SeedBattle[], dj: string, target: string, fill: string | null): SeedBattle[] {
  const out = clone(bs);
  const from = out.find((o) => o.djs.some((d) => d.id === dj));
  const to = out.find((o) => o.id === target);
  if (!from || !to || from === to) return out;
  const me = from.djs.find((d) => d.id === dj)!;
  if (fill) {
    const f = out.find((o) => o.djs.some((d) => d.id === fill));
    const filler = f?.djs.find((d) => d.id === fill);
    if (f && filler && f !== from) {
      f.djs = f.djs.filter((d) => d.id !== fill);
      from.djs = from.djs.map((d) => (d.id === dj ? filler : d));
    } else {
      from.djs = from.djs.filter((d) => d.id !== dj);
    }
  } else {
    from.djs = from.djs.filter((d) => d.id !== dj);
  }
  to.djs = [...to.djs, me];
  return out;
}
