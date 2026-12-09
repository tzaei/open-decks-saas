"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";

import { applyOp, isTempBattle, touched, type DraftOp, type DraftState } from "@/lib/knockout-draft";
import { afterSwapDjs, seedingWarnings, type SeedBattle } from "@/lib/knockout-seeding";

import type { ByeSpot, ChangeBattle, ChangeNight, WaitingDj } from "./KnockoutChanges";
import { dropWaiting, holdDj, noShow, placeHeld, swapKnockoutDjs, type ChangeResult } from "./knockout-changes-actions";
import { BTN_PLAIN, BTN_PRIMARY } from "./ui";

/** Where a DJ can be dropped. */
type Target = { kind: "dj"; id: string } | { kind: "waiting" } | { kind: "bye"; battleId: string };
/** One move waiting to be saved, with what it does in words. */
type Step = { op: DraftOp; title: string };
type Option = Step & { key: string; text: string; warn?: string[]; tone?: "out" };
type Where =
  | { kind: "battle"; battle: ChangeBattle; dj: { id: string; name: string; seed: number } }
  | { kind: "waiting"; dj: WaitingDj };

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** One saved move: the same server actions as the change tools below the board. */
function save(op: DraftOp): Promise<ChangeResult> {
  switch (op.kind) {
    case "swap":
      return swapKnockoutDjs(null, fd({ dj_a: op.a, dj_b: op.b }));
    case "pairOut":
      return noShow(null, fd({ dj_id: op.out1, mode: "pair", other_out: op.out2 }));
    case "hold":
      return holdDj(null, fd({ dj_id: op.dj, ...(op.mode ? { opp_mode: op.mode } : {}) }));
    case "out":
      return noShow(null, fd({ dj_id: op.dj, mode: "through" }));
    case "join":
      return placeHeld(null, fd({ dj_id: op.dj, mode: "join", battle_id: op.battleId }));
    case "newBattle":
      return placeHeld(null, fd({ dj_id: op.dj, mode: "pair", other_dj: op.other, event_id: op.eventId }));
    case "bye":
      return placeHeld(null, fd({ dj_id: op.dj, mode: "bye", battle_id: op.battleId }));
    case "drop":
      return dropWaiting(null, fd({ dj_id: op.dj }));
  }
}

/** Reads a drop target off the element under the pointer. */
function targetAt(x: number, y: number): { target: Target | null; night: string | null } {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]");
  const v = el?.dataset.drop ?? "";
  if (v.startsWith("dj:")) return { target: { kind: "dj", id: v.slice(3) }, night: null };
  if (v === "waiting") return { target: { kind: "waiting" }, night: null };
  if (v.startsWith("bye:")) return { target: { kind: "bye", battleId: v.slice(4) }, night: null };
  if (v.startsWith("night:")) return { target: null, night: v.slice(6) };
  return { target: null, night: null };
}

/**
 * The battle board: every battle that can still change, night by night, and
 * the waiting list. Drag a DJ (by the ⠿ handle on a phone) onto another DJ
 * or onto the waiting list, or tap a DJ and then tap where they go, and pick
 * what should happen. Moves only change the board on screen: nothing is
 * saved (and nobody is emailed) until "Save changes", so the manager can
 * try things, undo, and save once it's right.
 */
export function KnockoutBoard({
  battles: baseBattles,
  all,
  nights,
  waiting: baseWaiting,
  byes: baseByes,
  confirmed,
  arrivals = {},
  arrivalsEvent = null,
  startNight = null,
}: {
  battles: ChangeBattle[];
  all: SeedBattle[];
  nights: ChangeNight[];
  waiting: WaitingDj[];
  byes: ByeSpot[];
  confirmed: boolean;
  /** Who's checked in (dj id → time), for the night `arrivalsEvent`. */
  arrivals?: Record<string, string>;
  arrivalsEvent?: string | null;
  /** The night shown first. */
  startNight?: string | null;
}) {
  const router = useRouter();
  const [steps, setSteps] = useState<Step[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ from: string; to: Target } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; over: string | null } | null>(null);
  const [result, setResult] = useState<ChangeResult>(null);
  const [pending, start] = useTransition();
  const sheet = useRef<HTMLDivElement>(null);

  // The board as it will be once saved: every unsaved move applied in order.
  const draft = useMemo(() => {
    let state: DraftState = { battles: baseBattles, waiting: baseWaiting, byes: baseByes };
    const moved = new Set<string>();
    const problems: number[] = [];
    steps.forEach((s, i) => {
      for (const id of touched(s.op, state)) moved.add(id);
      const r = applyOp(state, s.op);
      if (r.ok) state = r.state;
      else problems.push(i);
    });
    return { ...state, moved, problems };
  }, [baseBattles, baseWaiting, baseByes, steps]);
  const { battles, waiting, byes } = draft;

  const shown = nights.filter((n) => battles.some((b) => b.eventId === n.id) || byes.some((b) => b.eventId === n.id));
  const [nightPick, setNight] = useState<string | null>(startNight);
  const night = nightPick && shown.some((n) => n.id === nightPick) ? nightPick : (shown[0]?.id ?? "");

  const where = useMemo(() => {
    const m = new Map<string, Where>();
    for (const b of battles) for (const d of b.djs) m.set(d.id, { kind: "battle", battle: b, dj: d });
    for (const w of waiting) m.set(w.id, { kind: "waiting", dj: w });
    return m;
  }, [battles, waiting]);
  const nightOf = (id: string) => nights.find((n) => n.id === id);
  const nameOf = (id: string | null | undefined) => (id ? (where.get(id)?.dj.name ?? "a DJ") : "");

  // Leaving with unsaved moves asks first.
  useEffect(() => {
    if (!steps.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [steps.length]);

  // A drop (or a second tap) opens the box of choices; move focus into it.
  useEffect(() => {
    if (drop) sheet.current?.querySelector<HTMLElement>("button")?.focus();
  }, [drop]);

  // Dragging: follow the pointer, light up what's under it, scroll near the
  // edges, and hovering a night's tab for a moment opens that night.
  const dragRef = useRef(drag);
  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);
  useEffect(() => {
    if (!drag) return;
    let raf = 0;
    let hoverNight: { id: string; since: number } | null = null;
    const tick = () => {
      const d = dragRef.current;
      if (d) {
        const edge = 72;
        if (d.y < edge) window.scrollBy(0, -Math.ceil((edge - d.y) / 6));
        else if (d.y > window.innerHeight - edge) window.scrollBy(0, Math.ceil((d.y - window.innerHeight + edge) / 6));
        const { night: overNight } = targetAt(d.x, d.y);
        if (overNight) {
          if (hoverNight?.id !== overNight) hoverNight = { id: overNight, since: performance.now() };
          else if (performance.now() - hoverNight.since > 450) setNight(overNight);
        } else hoverNight = null;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (e: PointerEvent) => {
      e.preventDefault();
      const { target, night: n } = targetAt(e.clientX, e.clientY);
      const over = target ? (target.kind === "dj" ? `dj:${target.id}` : target.kind === "bye" ? `bye:${target.battleId}` : "waiting") : n ? `night:${n}` : null;
      setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY, over } : d));
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      const { target } = targetAt(e.clientX, e.clientY);
      if (target && !(target.kind === "dj" && target.id === d.id)) {
        setPicked(null);
        setResult(null);
        setDrop({ from: d.id, to: target });
      }
    };
    const cancel = () => setDrag(null);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    // Only (re)attach when a drag starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(drag)]);

  /** Mouse: drag the whole name. Touch: only the handle, so the page still scrolls. */
  const startDrag = (id: string) => (e: React.PointerEvent) => {
    if (pending || e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const handle = (e.target as HTMLElement).closest("[data-handle]");
    if (e.pointerType !== "mouse" && !handle) return;
    if (handle) e.preventDefault();
    const go = (ev: PointerEvent) => {
      if (handle || Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) {
        stop();
        setDrag({ id, x: ev.clientX, y: ev.clientY, over: null });
      }
    };
    const stop = () => {
      window.removeEventListener("pointermove", go);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", stop);
    if (handle) setDrag({ id, x: sx, y: sy, over: null });
  };

  /** Tap a DJ to pick them, then tap where they go. */
  const tap = (to: Target) => {
    if (pending) return;
    if (to.kind === "dj" && !picked) return setPicked(to.id);
    if (to.kind === "dj" && picked === to.id) return setPicked(null);
    if (!picked) return;
    setResult(null);
    setDrop({ from: picked, to });
    setPicked(null);
  };

  /** A choice from the box: onto the board, not saved yet. */
  const choose = (o: Option) => {
    setSteps((s) => [...s, { op: o.op, title: o.title }]);
    setDrop(null);
    setResult(null);
  };

  /** Save every move in order. Stops at the first that fails and keeps the rest. */
  const saveAll = () =>
    start(async () => {
      const todo = steps;
      for (let i = 0; i < todo.length; i++) {
        let r: ChangeResult;
        try {
          r = await save(todo[i]!.op);
        } catch {
          r = { ok: false, message: "No answer (weak signal?)." };
        }
        if (!r?.ok) {
          setResult({
            ok: false,
            message: `${i ? `Saved ${i} of ${todo.length}. ` : ""}Couldn't save "${todo[i]!.title}": ${r?.message ?? "try again."} The rest aren't saved yet. Undo that move, or reload the page.`,
          });
          router.refresh();
          return;
        }
        // Saved: it's in the real battles now, so it comes off the list.
        setSteps((s) => s.slice(1));
      }
      setResult({
        ok: true,
        message: `Saved ${todo.length === 1 ? "the change" : `all ${todo.length} changes`}.${
          confirmed ? " Nobody is emailed until you tap Publish changes." : ""
        }`,
      });
      router.refresh();
    });

  // ---- What a drop can mean, in words. ----
  const allNow: SeedBattle[] = [
    ...all.filter((b) => !baseBattles.some((x) => x.id === b.id)),
    ...battles.map((b) => ({ id: b.id, eventId: b.eventId, djs: b.djs })),
  ];
  const options: Option[] = [];
  let why = "";
  if (drop) {
    const s = where.get(drop.from);
    const t = drop.to;
    if (!s) why = "That DJ has moved. Close this and try again.";
    else if (s.kind === "battle" && t.kind === "dj") {
      const tw = where.get(t.id);
      if (tw?.kind === "battle" && tw.battle.id === s.battle.id) why = "They're already in the same battle.";
      else if (tw?.kind === "battle") {
        const sOpp = s.battle.djs.filter((d) => d.id !== s.dj.id);
        const tOpp = tw.battle.djs.filter((d) => d.id !== tw.dj.id);
        const sN = nightOf(s.battle.eventId);
        const tN = nightOf(tw.battle.eventId);
        options.push({
          key: "swap",
          op: { kind: "swap", a: s.dj.id, b: tw.dj.id },
          title: `Swap ${s.dj.name} and ${tw.dj.name}`,
          text: `${s.dj.name} plays ${tN?.label ?? ""} (${tN?.day ?? ""}) vs ${names(tOpp.map((d) => d.name))}. ${tw.dj.name} plays ${sN?.label ?? ""} (${sN?.day ?? ""}) vs ${names(sOpp.map((d) => d.name))}. Each keeps their seed.`,
          warn: seedingWarnings(allNow, afterSwapDjs(allNow, s.dj.id, tw.dj.id), [s.battle.id, tw.battle.id], nights),
        });
        if (sOpp.length === 1 && tOpp.length === 1) {
          options.push({
            key: "pair",
            op: { kind: "pairOut", out1: sOpp[0]!.id, out2: tOpp[0]!.id },
            title: `${s.dj.name} battles ${tw.dj.name}: their opponents didn't show`,
            text: `${sOpp[0]!.name} and ${tOpp[0]!.name} are out (didn't show). ${s.dj.name} vs ${tw.dj.name} becomes one battle.`,
            tone: "out",
          });
        }
      } else if (tw?.kind === "waiting") {
        why = `To put ${tw.dj.name} in, drag them from the waiting list onto ${s.dj.name}'s battle instead.`;
      }
    } else if (s.kind === "battle" && t.kind === "waiting") {
      const opp = s.battle.djs.filter((d) => d.id !== s.dj.id);
      if (opp.length === 2) {
        options.push(
          {
            key: "hold",
            op: { kind: "hold", dj: s.dj.id, mode: null },
            title: `${s.dj.name} goes on the waiting list`,
            text: `${names(opp.map((d) => d.name))} play head to head. Place ${s.dj.name} later.`,
          },
          {
            key: "out",
            op: { kind: "out", dj: s.dj.id },
            title: `${s.dj.name} didn't show: out`,
            text: `${names(opp.map((d) => d.name))} play head to head.`,
            tone: "out",
          },
        );
      } else {
        const o = opp[0]!;
        options.push(
          {
            key: "through",
            op: { kind: "hold", dj: s.dj.id, mode: "through" },
            title: `${s.dj.name} waits, ${o.name} goes through for now`,
            text: `${s.dj.name} goes on the waiting list. ${o.name} has no opponent until you drag someone onto them.`,
          },
          {
            key: "both",
            op: { kind: "hold", dj: s.dj.id, mode: "hold" },
            title: `${s.dj.name} and ${o.name} both wait`,
            text: `Both go on the waiting list, and the battle is taken off the night. Pair them with others later.`,
          },
          {
            key: "out",
            op: { kind: "out", dj: s.dj.id },
            title: `${s.dj.name} didn't show: out`,
            text: `${s.dj.name} is out of the Knockouts. ${o.name} goes straight through.`,
            tone: "out",
          },
        );
      }
    } else if (s.kind === "waiting" && t.kind === "dj") {
      const tw = where.get(t.id);
      if (tw?.kind === "waiting") {
        const order = [...shown].sort((a, b) => (a.id === night ? -1 : b.id === night ? 1 : 0));
        for (const n of order) {
          options.push({
            key: `pair-${n.id}`,
            op: { kind: "newBattle", dj: s.dj.id, other: tw.dj.id, eventId: n.id, tempId: `new-${s.dj.id}-${tw.dj.id}` },
            title: `${s.dj.name} vs ${tw.dj.name} on ${n.label} (${n.day})`,
            text: `A new battle at the end of ${n.label}.`,
          });
        }
      } else if (tw?.kind === "battle") {
        if (tw.battle.djs.length === 3) why = "That battle is already a three-way.";
        else if (isTempBattle(tw.battle.id)) why = "That battle isn't saved yet. Tap Save changes first, then add a third DJ.";
        else {
          options.push({
            key: "join",
            op: { kind: "join", dj: s.dj.id, battleId: tw.battle.id },
            title: `${s.dj.name} joins ${names(tw.battle.djs.map((d) => d.name))}`,
            text: `It becomes a three-way battle on ${nightOf(tw.battle.eventId)?.label ?? "that night"}. Only one of the three goes through.`,
          });
        }
      }
    } else if (s.kind === "waiting" && t.kind === "bye") {
      const b = byes.find((x) => x.battleId === t.battleId);
      if (b) {
        options.push({
          key: "bye",
          op: { kind: "bye", dj: s.dj.id, battleId: b.battleId },
          title: `${s.dj.name} battles ${b.dj.name}`,
          text: `${b.dj.name} was going straight through. Now it's ${s.dj.name} vs ${b.dj.name} on ${nightOf(b.eventId)?.label ?? "that night"}.`,
        });
      }
    } else if (s.kind === "waiting" && t.kind === "waiting") {
      options.push({
        key: "drop",
        op: { kind: "drop", dj: s.dj.id },
        title: `${s.dj.name} is out (didn't show or disqualified)`,
        text: `Off the waiting list and out of the Knockouts. You can bring them back from Change the battles.`,
        tone: "out",
      });
    }
    else if (s.kind === "battle" && t.kind === "bye") why = `Drag ${s.dj.name} onto the waiting list first, then onto the straight-through spot.`;
  }

  const pickedName = picked ? nameOf(picked) : "";
  const onNight = battles.filter((b) => b.eventId === night).sort((x, y) => x.position - y.position);
  const byesOnNight = byes.filter((b) => b.eventId === night);
  const lit = (key: string) => drag?.over === key;
  const moving = picked ?? drag?.id ?? null;

  // A plain function, not a component: a component made inside render would
  // remount every pointer move while dragging.
  const chip = ({ id, name, seed, here }: { id: string; name: string; seed: number; here?: boolean }) => {
    const moved = draft.moved.has(id);
    return (
      <button
        key={id}
        type="button"
        data-drop={`dj:${id}`}
        onPointerDown={startDrag(id)}
        onClick={() => !drag && tap({ kind: "dj", id })}
        aria-pressed={picked === id}
        aria-label={`${name}, seed ${seed}${here ? ", checked in" : ""}${moved ? ", moved, not saved yet" : ""}. ${
          picked && picked !== id ? `Tap to choose what happens with ${pickedName} and ${name}.` : "Tap to move."
        }`}
        className={`flex min-h-12 w-full min-w-0 select-none items-center gap-1 rounded-lg border px-1.5 py-1 text-left transition-colors ${
          picked === id || drag?.id === id
            ? "border-haze bg-haze/15"
            : lit(`dj:${id}`)
              ? "border-acid bg-acid/15"
              : moved
                ? "border-dashed border-gold/70 bg-gold/[0.06]"
                : "border-bone/15 bg-basement hover:border-bone/40"
        }`}
      >
        <span
          data-handle
          aria-hidden="true"
          className="flex h-11 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-lg leading-none text-bone-dim"
        >
          ⠿
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-1">
            <span className="shrink-0 text-sm font-semibold text-haze">#{seed}</span>
            <span className="min-w-0 flex-1 truncate font-semibold text-bone">{name}</span>
          </span>
        </span>
        {here && (
          <span className="shrink-0 text-sm font-semibold text-acid">
            ✓<span className="hidden sm:inline"> Here</span>
          </span>
        )}
      </button>
    );
  };

  if (shown.length === 0 && waiting.length === 0 && !steps.length) return null;

  return (
    <section aria-labelledby="board-h" className="flex flex-col gap-3 rounded-2xl border border-bone/12 bg-smoke/30 p-3 sm:p-4">
      <div>
        <h2 id="board-h" className="text-[1.0625rem] font-bold text-bone">
          Battle board: drag to change
        </h2>
        <p className="mt-1 text-sm leading-snug text-bone-dim">
          Drag a DJ by <span aria-hidden="true">⠿</span> onto another DJ, or onto the waiting list. Or tap a DJ, then tap
          where they go. <strong className="text-bone">Nothing changes for real until you tap Save changes</strong>, so try
          things out and undo freely. #13 is a DJ&apos;s seed.
        </p>
      </div>

      <div
        data-drop="waiting"
        className={`rounded-xl border-2 border-dashed p-2.5 transition-colors ${lit("waiting") ? "border-acid bg-acid/15" : "border-bone/20"}`}
      >
        <p className="text-sm font-semibold text-bone">
          Waiting list{waiting.length ? ` (${waiting.length})` : ""}
          <span className="font-normal text-bone-dim">
            {waiting.length ? " · no night yet: drag one onto a DJ or another waiting DJ" : " · nobody waiting"}
          </span>
        </p>
        {waiting.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {waiting.map((w) => (
              <div key={w.id}>{chip({ id: w.id, name: w.name, seed: w.seed })}</div>
            ))}
          </div>
        )}
      </div>

      {shown.length > 1 && (
        <div role="tablist" aria-label="Night" className="flex gap-1.5 overflow-x-auto pb-1">
          {shown.map((n) => (
            <button
              key={n.id}
              type="button"
              role="tab"
              aria-selected={n.id === night}
              data-drop={`night:${n.id}`}
              onClick={() => setNight(n.id)}
              className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors ${
                n.id === night ? "border-haze bg-haze text-basement" : lit(`night:${n.id}`) ? "border-acid text-acid" : "border-bone/25 text-bone"
              }`}
            >
              {n.label} · {n.day}
            </button>
          ))}
        </div>
      )}

      <ol className="flex flex-col gap-2">
        {onNight.map((b, i) => (
          <li key={b.id} className="rounded-xl border border-bone/12 p-2">
            <p className="mb-1.5 text-sm font-semibold text-bone-dim">
              Battle {i + 1}
              {b.djs.length === 3 && " · three-way"}
              {isTempBattle(b.id) && <span className="text-gold"> · new, not saved yet</span>}
            </p>
            <div className={`grid gap-1.5 ${b.djs.length === 3 ? "grid-cols-1" : "grid-cols-2"}`}>
              {b.djs.map((d) =>
                chip({ id: d.id, name: d.name, seed: d.seed, here: arrivalsEvent === b.eventId && Boolean(arrivals[d.id]) }),
              )}
            </div>
          </li>
        ))}
        {byesOnNight.map((b) => (
          <li key={b.battleId}>
            <button
              type="button"
              data-drop={`bye:${b.battleId}`}
              onClick={() => tap({ kind: "bye", battleId: b.battleId })}
              className={`w-full rounded-xl border-2 border-dashed p-2.5 text-left text-sm transition-colors ${
                lit(`bye:${b.battleId}`) ? "border-acid bg-acid/15" : "border-bone/20"
              }`}
            >
              <strong className="text-bone">{b.dj.name}</strong>
              <span className="text-bone-dim"> has no opponent (straight through). Drop a waiting DJ here to give them one.</span>
            </button>
          </li>
        ))}
        {onNight.length === 0 && byesOnNight.length === 0 && <li className="text-sm text-bone-dim">No battles left to change on this night.</li>}
      </ol>
      <p className="text-sm text-bone-dim">Battles with judges&apos; scores in aren&apos;t shown: they can&apos;t change.</p>

      {result && (
        <p role="status" className={`rounded-lg border px-3 py-2 text-[0.9375rem] ${result.ok ? "border-acid/40 text-acid" : "border-gold/40 text-gold"}`}>
          {result.message}
        </p>
      )}

      {/* Room for the bottom bar, so the last battle can still be reached. */}
      {(moving || steps.length > 0) && <div aria-hidden="true" className="h-36" />}

      {/* The bottom bar: who's being moved, or the unsaved moves and Save. */}
      {moving ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-bone/15 bg-panel/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            <p role="status" className="text-[0.9375rem] text-bone">
              Moving <strong>{nameOf(moving)}</strong>: {drag ? "drop on a DJ" : "tap a DJ"}
              , or the bar below. Other nights are in the tabs.
            </p>
            <div className="flex gap-2">
              {where.get(moving) && (
                <button
                  type="button"
                  data-drop="waiting"
                  onClick={() => tap({ kind: "waiting" })}
                  className={`min-h-12 flex-1 rounded-xl border-2 border-dashed px-3 text-left text-[0.9375rem] font-semibold transition-colors ${
                    lit("waiting") ? "border-acid bg-acid/15 text-acid" : "border-haze/60 text-bone"
                  }`}
                >
                  {where.get(moving)?.kind === "waiting"
                    ? "Out: didn't show or disqualified"
                    : "Off their battle: waiting list or didn't show"}
                </button>
              )}
              {picked && (
                <button type="button" onClick={() => setPicked(null)} className={BTN_PLAIN}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        steps.length > 0 && (
          <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-gold/60 bg-panel/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
            <div className="mx-auto flex max-w-3xl flex-col gap-2">
              <details>
                <summary className="cursor-pointer text-[0.9375rem] font-semibold text-gold">
                  {steps.length} change{steps.length === 1 ? "" : "s"} not saved yet
                  <span className="font-normal text-bone-dim"> · see them</span>
                </summary>
                <ol className="mt-1 max-h-32 list-decimal overflow-y-auto pl-5 text-sm text-bone">
                  {steps.map((s, i) => (
                    <li key={i} className={draft.problems.includes(i) ? "text-gold" : ""}>
                      {s.title}
                      {draft.problems.includes(i) && " (doesn't fit any more: undo it)"}
                    </li>
                  ))}
                </ol>
              </details>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={saveAll} className={`${BTN_PRIMARY} flex-1`}>
                  {pending ? "Saving…" : `Save ${steps.length === 1 ? "change" : `${steps.length} changes`}`}
                </button>
                <button type="button" disabled={pending} onClick={() => setSteps((s) => s.slice(0, -1))} className={BTN_PLAIN}>
                  Undo
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => window.confirm("Throw away every change you haven't saved?") && setSteps([])}
                  className={BTN_PLAIN}
                >
                  Discard
                </button>
              </div>
            </div>
          </div>
        )
      )}

      {/* The choices for a drop. */}
      {drop && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setDrop(null)}>
          <div
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-sheet-h"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setDrop(null)}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-bone/15 bg-panel p-4 sm:rounded-2xl"
          >
            <h3 id="board-sheet-h" className="text-[1.0625rem] font-bold text-bone">
              {options.length ? "What should happen?" : "That move doesn't work"}
            </h3>
            {options.length > 0 && <p className="mt-1 text-sm text-bone-dim">Nothing is saved until you tap Save changes.</p>}
            {why && <p className="mt-2 text-[0.9375rem] text-bone-dim">{why}</p>}
            <div className="mt-3 flex flex-col gap-2">
              {options.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() => choose(o)}
                  className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors ${
                    o.tone === "out" ? "border-gold/40 hover:border-gold" : "border-bone/20 hover:border-haze"
                  }`}
                >
                  <span className={`font-semibold ${o.tone === "out" ? "text-gold" : "text-bone"}`}>{o.title}</span>
                  <span className="text-sm leading-snug text-bone-dim">{o.text}</span>
                  {o.warn?.map((w) => (
                    <span key={w} className="text-sm leading-snug text-gold">
                      ⚠ {w}
                    </span>
                  ))}
                </button>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <button type="button" onClick={() => setDrop(null)} className={BTN_PLAIN}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* What's being dragged, under the finger. */}
      {drag && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[120%] rounded-full border border-haze bg-basement px-3 py-1.5 text-sm font-semibold text-bone shadow-lg"
          style={{ left: drag.x, top: drag.y }}
        >
          {nameOf(drag.id)}
        </div>
      )}
    </section>
  );
}
