"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import {
  bringBack,
  dropWaiting,
  holdDj,
  moveDjIntoBattle,
  moveWholeNight,
  placeHeld,
  noShow,
  walkInDj,
  rescheduleDj,
  moveKnockoutBattle,
  shiftKnockoutBattle,
  swapKnockoutBattles,
  swapKnockoutDjs,
  type ChangeResult,
} from "./knockout-changes-actions";
import {
  afterDrop,
  afterMoveBattle,
  afterMoveDj,
  afterReschedule,
  afterSwapBattles,
  afterSwapDjs,
  seedingWarnings,
  type SeedBattle,
} from "@/lib/knockout-seeding";

import { BTN_DANGER, BTN_PRIMARY } from "./ui";
import { ProfileLinkBox } from "./djs/ProfileLinkBox";
import { CHANGE_DJ_EVENT } from "./door/KnockoutCheckIn";

export type ChangeNight = { id: string; label: string; day: string };
export type ChangeBattle = {
  id: string;
  eventId: string;
  position: number;
  /** Door tickets in so far: only "Swap two DJs" and "Didn't show up" work then. */
  tickets: number;
  djs: { id: string; name: string; seed: number }[];
};

/** A DJ on the waiting list (or marked out, for "bring back"). */
export type WaitingDj = { id: string; name: string; seed: number; note: string | null };
/** A DJ who's straight through, on a night: a battle can be made for them again. */
export type ByeSpot = { battleId: string; eventId: string; dj: { id: string; name: string; seed: number } };

const SELECT =
  "min-h-12 w-full min-w-0 rounded-lg border border-bone/20 bg-basement px-3 py-2 text-base text-bone focus:border-haze focus:outline-none";

const list = (names: string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * The "Someone can't make it?" box. Three plain tools, each saying in words
 * exactly what will happen before anything is saved, and asking once more
 * before it emails anyone.
 */
export function KnockoutChanges({
  battles,
  all,
  nights,
  waiting = [],
  out = [],
  byes = [],
  confirmed,
  open,
}: {
  /** DJs with no night yet, waiting to be placed. */
  waiting?: WaitingDj[];
  /** DJs marked out who could be brought back. */
  out?: WaitingDj[];
  /** DJs straight through, on a night. */
  byes?: ByeSpot[];
  battles: ChangeBattle[];
  /** Every battle on a night as it stands (for the seeding warnings). */
  all: SeedBattle[];
  nights: ChangeNight[];
  /** The schedule is confirmed: published changes email the DJs. */
  confirmed: boolean;
  open: boolean;
}) {
  const [mode, setMode] = useState<"dj" | "battle">("dj");
  const [who, setWho] = useState("");
  const [tool, setTool] = useState<Tool | "">("");
  /** The waiting-list row that's open, and what for. */
  const [openRow, setOpenRow] = useState<OpenRow | null>(null);
  const box = useRef<HTMLDetailsElement>(null);

  // "Not here? Swap, move or replace…" on the check-in list: open with that DJ picked.
  useEffect(() => {
    const go = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setMode("dj");
      setWho(id);
      setTool("");
      if (box.current) {
        box.current.open = true;
        window.setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
    };
    window.addEventListener(CHANGE_DJ_EVENT, go);
    return () => window.removeEventListener(CHANGE_DJ_EVENT, go);
  }, []);
  // Battles with no door tickets yet: the only ones the bigger changes can touch.
  const quiet = battles.filter((b) => !b.tickets);

  const battle = battles.find((b) => b.djs.some((d) => d.id === who));
  const me = battle?.djs.find((d) => d.id === who);
  const outMe = out.find((o) => o.id === who);
  const whoName = me?.name ?? outMe?.name ?? "";
  const night = battle ? nights.find((n) => n.id === battle.eventId) : null;
  const ticketsIn = Boolean(battle?.tickets);

  /** What can happen to the DJ picked in step 1: only what fits where they are now. */
  const djChoices: { k: Tool; title: string; text: string; off?: string }[] = me
    ? [
        { k: "swap", title: "Swap with another DJ", text: "They trade places with a DJ who agreed to switch. Each keeps their seed." },
        {
          k: "later",
          title: "Play a different night",
          text: "They join a battle on another night (it becomes a three-way).",
          off: ticketsIn ? "Door tickets are in for their battle tonight." : undefined,
        },
        { k: "hold", title: "Can't make it, no date yet", text: "They go on the waiting list until you know when they can play." },
        { k: "noshow", title: "Didn't show up / dropped out", text: "They're out. Their opponent goes through, or a walk-in DJ takes their spot." },
        ...(battle && battle.djs.length === 3
          ? [
              {
                k: "into" as Tool,
                title: "Move into another battle",
                text: "They leave this three-way and join another battle, which becomes the three-way.",
                off: ticketsIn ? "Door tickets are in for their battle tonight." : undefined,
              },
            ]
          : []),
      ]
    : outMe
      ? [{ k: "back", title: "Bring them back", text: "They're back in, on the waiting list, then you put them in a battle." }]
      : [];

  const battleChoices: { k: Tool; title: string; text: string }[] = [
    { k: "move", title: "Swap two battles", text: "Two battles trade nights. Every night keeps the same number of battles." },
    { k: "night", title: "Move a battle to another night", text: "Both DJs move. The nights end up uneven." },
    { k: "order", title: "Change the order on a night", text: "Earlier or later in the night. Nobody is emailed." },
    { k: "whole", title: "A whole night is cancelled", text: "Every battle on it moves to another night." },
  ];

  const pickWho = (v: string) => {
    setWho(v);
    setTool("");
  };
  const props = { all, nights, confirmed };

  return (
    <details ref={box} id="change-the-battles" open={open} className="group scroll-mt-4 rounded-xl border-2 border-gold/50 bg-gold/[0.04]">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-lg font-bold text-bone">Change the battles</span>
            {waiting.length > 0 && (
              <span className="rounded-full bg-gold px-2 py-px text-xs font-bold text-basement">{waiting.length} waiting</span>
            )}
          </span>
          <span className="block text-sm text-bone-dim">Someone can&apos;t make it, wants to swap, or a night changes.</span>
        </span>
        <span aria-hidden="true" className="text-xl text-gold transition-transform group-open:rotate-180">
          ⌄
        </span>
      </summary>

      <div className="flex flex-col gap-6 border-t border-gold/20 px-4 pb-5 pt-4">
        {(waiting.length > 0 || openRow) && (
          <WaitingList
            waiting={waiting}
            open={openRow}
            onOpen={setOpenRow}
            render={(w, act) =>
              act === "place" ? (
                <PlaceTool key={w.id} battles={battles} {...props} waiting={waiting} byes={byes} fixedDj={w.id} />
              ) : (
                <DropWaitingTool key={w.id} waiting={waiting} fixedDj={w.id} confirmed={confirmed} />
              )
            }
          />
        )}

        <section className="flex flex-col gap-4">
          {waiting.length > 0 && <h3 className="text-base font-bold normal-case tracking-normal text-bone [font-family:var(--font-body)]">Something else to change?</h3>}
          {/* What's it about: one DJ, or a battle / a night. */}
          <div role="tablist" aria-label="What's the change about?" className="grid grid-cols-2 gap-1 rounded-xl bg-bone/[0.06] p-1">
            {(
              [
                ["dj", "A DJ"],
                ["battle", "A battle or a night"],
              ] as const
            ).map(([k, title]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={mode === k}
                onClick={() => {
                  setMode(k);
                  setTool("");
                  setWho("");
                }}
                className={`min-h-11 rounded-lg px-3 text-[0.9375rem] font-semibold transition-colors ${
                  mode === k ? "bg-haze text-basement" : "text-bone-dim hover:text-bone"
                }`}
              >
                {title}
              </button>
            ))}
          </div>

        {mode === "dj" && (
          <>
            <Step n={1} title="Which DJ?">
              <select value={who} onChange={(e) => pickWho(e.target.value)} className={SELECT}>
                <option value="">Pick a DJ…</option>
                {nights.map((n) => {
                  const here = battles.filter((b) => b.eventId === n.id);
                  if (!here.length) return null;
                  return (
                    <optgroup key={n.id} label={`${n.label} · ${n.day}`}>
                      {here.flatMap((b) =>
                        b.djs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} (#{d.seed}) vs {list(b.djs.filter((o) => o.id !== d.id).map((o) => o.name))}
                          </option>
                        )),
                      )}
                    </optgroup>
                  );
                })}
                {out.length > 0 && (
                  <optgroup label="Marked out">
                    {out.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} (#{o.seed})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              {me && night && (
                <p className="text-sm text-bone-dim">
                  Now: {night.label} ({night.day}) vs {list(battle!.djs.filter((d) => d.id !== who).map((d) => d.name))}
                  {ticketsIn ? ` · ${battle!.tickets} door tickets in` : ""}
                </p>
              )}
            </Step>

            {who && !whoName && (
              <p className="rounded-lg border border-gold/50 bg-gold/[0.08] px-3 py-2 text-[0.9375rem] text-gold">
                That DJ&apos;s battle already has judges&apos; scores or a result, so it can&apos;t change here. Clear the scores
                on Run the battles first.
              </p>
            )}

            {who && whoName && (
              <Step n={2} title={`What's happening with ${whoName}?`}>
                <Choices choices={djChoices} value={tool} onPick={setTool} />
              </Step>
            )}

            {who && tool && (
              <Step n={3} title="Details">
                {tool === "swap" && <SwapTool key={who} battles={battles} {...props} fixedDj={who} />}
                {tool === "later" && <RescheduleTool key={who} battles={quiet} {...props} fixedDj={who} />}
                {tool === "hold" && <HoldTool key={who} battles={battles} {...props} fixedDj={who} />}
                {tool === "noshow" && <NoShowTool key={who} battles={battles} {...props} fixedDj={who} />}
                {tool === "into" && <MoveDjTool key={who} battles={quiet} {...props} fixedDj={who} />}
                {tool === "back" && <BringBackTool key={who} out={out} fixedDj={who} />}
              </Step>
            )}
          </>
        )}

        {mode === "battle" && (
          <>
            <Step n={1} title="What needs to change?">
              <Choices choices={battleChoices} value={tool} onPick={setTool} />
            </Step>
            {tool && (
              <Step n={2} title="Details">
                {tool === "move" && <MoveTool battles={quiet} {...props} />}
                {tool === "night" && <MoveBattleTool battles={quiet} {...props} />}
                {tool === "order" && <OrderTool battles={battles} {...props} />}
                {tool === "whole" && <WholeNightTool battles={quiet} {...props} />}
              </Step>
            )}
          </>
        )}
        </section>

        <p className="border-t border-bone/10 pt-3 text-sm leading-snug text-bone-dim">
          Battles can change until the judges&apos; scores are in.{confirmed ? " Changes email nobody until you tap Publish changes." : ""}
        </p>
      </div>
    </details>
  );
}

type OpenRow = { dj: WaitingDj; act: "place" | "out" };

/**
 * Who's waiting for a new night: one row each, with Place and Out right there.
 * The chosen one opens under its row. A DJ just placed or marked out stays in
 * the list (greyed) until another row opens, so the result can be read.
 */
function WaitingList({
  waiting,
  open,
  onOpen,
  render,
}: {
  waiting: WaitingDj[];
  open: OpenRow | null;
  onOpen: (o: OpenRow | null) => void;
  render: (w: WaitingDj, act: OpenRow["act"]) => React.ReactNode;
}) {
  const gone = open && !waiting.some((w) => w.id === open.dj.id) ? open.dj : null;
  const rows = gone ? [...waiting, gone].sort((x, y) => x.seed - y.seed) : waiting;
  const btn = (on: boolean, tone: "place" | "out") =>
    `inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-semibold transition-colors ${
      tone === "place"
        ? on
          ? "border-haze bg-haze text-basement"
          : "border-haze/60 text-haze hover:bg-haze/10"
        : on
          ? "border-gold bg-gold text-basement"
          : "border-gold/40 text-gold hover:bg-gold/10"
    }`;
  return (
    <section className="overflow-hidden rounded-xl border border-gold/40 bg-gold/[0.05]">
      <div className="px-4 pb-2 pt-3">
        <h3 className="text-base font-bold normal-case tracking-normal text-gold [font-family:var(--font-body)]">
          Waiting for a new night{waiting.length ? ` (${waiting.length})` : ""}
        </h3>
        <p className="text-sm text-bone-dim">
          {waiting.length ? "Put each one in a battle, or mark them out." : "Everyone's placed."}
        </p>
      </div>
      <ul className="divide-y divide-bone/10 border-t border-bone/10">
        {rows.map((w) => {
          const here = open?.dj.id === w.id ? open.act : null;
          const done = w === gone;
          return (
            <li key={w.id} className={here ? "bg-basement/40" : ""}>
              <div className={`flex min-h-14 items-center gap-3 px-4 py-2 ${done ? "opacity-60" : ""}`}>
                <span className="w-9 shrink-0 text-sm font-semibold tabular-nums text-bone-dim">#{w.seed}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.9375rem] font-semibold text-bone">{w.name}</span>
                  {w.note && <span className="block text-sm leading-snug text-bone-dim">{w.note}</span>}
                </span>
                {!done && (
                  <span className="flex shrink-0 gap-2">
                    {(["place", "out"] as const).map((act) => (
                      <button
                        key={act}
                        type="button"
                        aria-expanded={here === act}
                        onClick={() => onOpen(here === act ? null : { dj: w, act })}
                        className={btn(here === act, act)}
                      >
                        {act === "place" ? "Place" : "Out"}
                      </button>
                    ))}
                  </span>
                )}
              </div>
              {here && <div className="px-4 pb-4 pt-1 sm:pl-16">{render(w, here)}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One numbered step of the box. */
function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-base font-bold text-bone">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-haze text-sm font-black text-basement">
          {n}
        </span>
        {title}
      </h3>
      <div className="flex flex-col gap-3 sm:pl-9">{children}</div>
    </section>
  );
}

/** Big tappable choices with a line each; a greyed one says why. */
function Choices({
  choices,
  value,
  onPick,
}: {
  choices: { k: Tool; title: string; text: string; off?: string }[];
  value: Tool | "";
  onPick: (k: Tool) => void;
}) {
  return (
    <div role="radiogroup" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {choices.map((c) => (
        <button
          key={c.k}
          type="button"
          role="radio"
          aria-checked={value === c.k}
          disabled={Boolean(c.off)}
          onClick={() => onPick(c.k)}
          className={`flex min-h-16 flex-col items-start justify-center rounded-xl border-2 px-3.5 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-45 ${
            value === c.k ? "border-haze bg-haze/15" : "border-bone/20 hover:border-bone/40"
          }`}
        >
          <span className="text-base font-bold text-bone">{c.title}</span>
          <span className="text-sm leading-snug text-bone-dim">{c.off ?? c.text}</span>
        </button>
      ))}
    </div>
  );
}

type ToolProps = {
  battles: ChangeBattle[];
  all: SeedBattle[];
  nights: ChangeNight[];
  confirmed: boolean;
  /** The DJ picked in step 1: the tool skips its own "who" question. */
  fixedDj?: string;
};
type Tool = "noshow" | "later" | "hold" | "back" | "whole" | "swap" | "move" | "into" | "night" | "order" | "three";

/** Every DJ, night by night, with who they play: "Jay Nin9s (#10) vs DialloDj". */
function DjSelect({
  hidden,
  battles,
  nights,
  value,
  onChange,
  label,
  exclude,
}: {
  hidden?: boolean;
  battles: ChangeBattle[];
  nights: ChangeNight[];
  value: string;
  onChange: (v: string) => void;
  label: string;
  exclude?: string;
}) {
  if (hidden) return null;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[0.9375rem] font-semibold text-bone">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        <option value="">Pick a DJ…</option>
        {nights.map((n) => {
          const here = battles.filter((b) => b.eventId === n.id);
          if (!here.length) return null;
          return (
            <optgroup key={n.id} label={`${n.label} · ${n.day}`}>
              {here.flatMap((b) =>
                b.djs
                  .filter((d) => d.id !== exclude)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} (#{d.seed}) vs {list(b.djs.filter((o) => o.id !== d.id).map((o) => o.name))}
                    </option>
                  )),
              )}
            </optgroup>
          );
        })}
      </select>
    </label>
  );
}

/** The seeding warnings, in a gold box above the button. */
function SeedingWarning({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <div role="alert" className="rounded-lg border-2 border-gold/70 bg-gold/[0.1] px-3 py-2.5 text-[0.9375rem] leading-snug text-bone">
      <p className="font-bold text-gold">⚠ This changes the seeding</p>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className="mt-1.5 text-sm text-bone-dim">
        The battles were seeded on purpose: top seed v bottom seed, the top DJs shared out over the nights. Go ahead only if
        that&apos;s what you mean to do.
      </p>
    </div>
  );
}

/** The warnings for the "are you sure" popup. */
const warnText = (w: string[]) => (w.length ? `\n\n⚠ THIS CHANGES THE SEEDING:\n- ${w.join("\n- ")}` : "");

function Outcome({ result, pending }: { result: ChangeResult; pending: boolean }) {
  if (!pending && !result) return null;
  return (
    <p
      role="status"
      className={`rounded-lg border px-3 py-2 text-[0.9375rem] leading-snug ${
        pending ? "border-bone/20 text-bone-dim" : result?.ok ? "border-acid/50 bg-acid/[0.08] text-acid" : "border-gold/50 bg-gold/[0.08] text-gold"
      }`}
    >
      {pending ? "Saving…" : result?.ok ? `✓ ${result.message}` : result?.message}
    </p>
  );
}

function SwapTool({ battles, all, nights, confirmed, fixedDj }: ToolProps) {
  const [aPicked, setAPicked] = useState("");
  const a = fixedDj ?? aPicked;
  const setA = (v: string) => {
    if (!fixedDj) setAPicked(v);
  };
  const [b, setB] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(swapKnockoutDjs, null);
  const where = (id: string) => {
    const battle = battles.find((x) => x.djs.some((d) => d.id === id));
    if (!battle) return null;
    const dj = battle.djs.find((d) => d.id === id)!;
    const night = nights.find((n) => n.id === battle.eventId);
    return { battle, dj, night, others: battle.djs.filter((d) => d.id !== id) };
  };
  const x = a ? where(a) : null;
  const y = b ? where(b) : null;
  const same = Boolean(x && y && x.battle.id === y.battle.id);
  const ready = Boolean(x && y && !same);
  const summary = ready
    ? `${x!.dj.name} will play ${y!.night?.label} (${y!.night?.day}) against ${list(y!.others.map((o) => o.name))}. ${y!.dj.name} will play ${x!.night?.label} (${x!.night?.day}) against ${list(x!.others.map((o) => o.name))}.`
    : "";
  const warnings = ready ? seedingWarnings(all, afterSwapDjs(all, a, b), [x!.battle.id, y!.battle.id], nights) : [];

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`${summary}${warnText(warnings)}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}\n\nSwap them?`)) return;
        save(fd);
        setA("");
        setB("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        For two DJs who agreed to trade nights. Each keeps their own seed; their opponents stay where they are.
      </p>
      <input type="hidden" name="dj_a" value={a} />
      <input type="hidden" name="dj_b" value={b} />
      <DjSelect hidden={Boolean(fixedDj)} battles={battles} nights={nights} value={a} onChange={setA} label="Who can't make their night?" />
      <DjSelect battles={battles} nights={nights} value={b} onChange={setB} label="Who are they swapping with?" exclude={a} />
      {same && <p className="text-[0.9375rem] text-gold">Those two are already in the same battle. Pick someone from another battle.</p>}
      {ready && (
        <div className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">
          <p className="font-semibold">After the swap:</p>
          <p>
            <strong>{x!.dj.name}</strong> plays <strong>{y!.night?.label}</strong> ({y!.night?.day}) vs {list(y!.others.map((o) => o.name))}.
          </p>
          <p>
            <strong>{y!.dj.name}</strong> plays <strong>{x!.night?.label}</strong> ({x!.night?.day}) vs {list(x!.others.map((o) => o.name))}.
          </p>
          {confirmed && <p className="mt-1 text-sm text-bone-dim">Nobody is emailed until you tap Publish changes.</p>}
        </div>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Swapping…" : "Swap them"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

function MoveTool({ battles, all, nights, confirmed }: ToolProps) {
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(swapKnockoutBattles, null);
  const bx = battles.find((b) => b.id === x);
  const by = battles.find((b) => b.id === y);
  const nx = bx ? nights.find((n) => n.id === bx.eventId) : null;
  const ny = by ? nights.find((n) => n.id === by.eventId) : null;
  const ready = Boolean(bx && by && bx.eventId !== by.eventId);
  const what = (b?: ChangeBattle) => (b ? b.djs.map((d) => d.name).join(" vs ") : "");
  const warnings = ready ? seedingWarnings(all, afterSwapBattles(all, x, y), [x, y], nights) : [];

  const picker = (value: string, onChange: (v: string) => void, label: string, exceptNight?: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-[0.9375rem] font-semibold text-bone">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        <option value="">Pick a battle…</option>
        {nights
          .filter((n) => n.id !== exceptNight)
          .map((n) => {
            const here = battles.filter((b) => b.eventId === n.id);
            if (!here.length) return null;
            return (
              <optgroup key={n.id} label={`${n.label} · ${n.day}`}>
                {here.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.djs.map((d) => `${d.name} (#${d.seed})`).join(" vs ")}
                  </option>
                ))}
              </optgroup>
            );
          })}
      </select>
    </label>
  );

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (
          !window.confirm(
            `${what(bx)} moves to ${ny?.label} (${ny?.day}).\n${what(by)} moves to ${nx?.label} (${nx?.day}).${warnText(warnings)}${
              confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""
            }\n\nSwap them?`,
          )
        )
          return;
        save(fd);
        setX("");
        setY("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        For when a whole battle needs another night. It trades places with a battle on that night, so every night keeps
        the same number of battles.
      </p>
      <input type="hidden" name="battle_a" value={x} />
      <input type="hidden" name="battle_b" value={y} />
      {picker(x, (v) => { setX(v); setY(""); }, "1. Which battle needs another night?")}
      {picker(y, setY, "2. Trade places with which battle?", bx?.eventId)}
      {ready && (
        <div className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">
          <p className="font-semibold">After the swap:</p>
          <p>
            <strong>{what(bx)}</strong> plays <strong>{ny?.label}</strong> ({ny?.day}).
          </p>
          <p>
            <strong>{what(by)}</strong> plays <strong>{nx?.label}</strong> ({nx?.day}).
          </p>
          {confirmed && <p className="mt-1 text-sm text-bone-dim">Nobody is emailed until you tap Publish changes.</p>}
        </div>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Swapping…" : "Swap the battles"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** Battles grouped by night, for a picker. */
function BattleOptions({ battles, nights, except, onlyHeadToHead }: { battles: ChangeBattle[]; nights: ChangeNight[]; except?: string; onlyHeadToHead?: boolean }) {
  return (
    <>
      {nights.map((n) => {
        const here = battles.filter((b) => b.eventId === n.id && b.id !== except && (!onlyHeadToHead || b.djs.length === 2));
        if (!here.length) return null;
        return (
          <optgroup key={n.id} label={`${n.label} · ${n.day}`}>
            {here.map((b) => (
              <option key={b.id} value={b.id}>
                {b.djs.map((d) => `${d.name} (#${d.seed})`).join(" vs ")}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

/** One DJ from a three-way joins another battle, making it the three-way. */
function MoveDjTool({ battles, all, nights, confirmed, fixedDj }: ToolProps) {
  const [djPicked, setDjPicked] = useState("");
  const dj = fixedDj ?? djPicked;
  const setDj = (v: string) => {
    if (!fixedDj) setDjPicked(v);
  };
  const [to, setTo] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(moveDjIntoBattle, null);
  const threes = battles.filter((b) => b.djs.length === 3);
  const from = threes.find((b) => b.djs.some((d) => d.id === dj));
  const me = from?.djs.find((d) => d.id === dj);
  const target = battles.find((b) => b.id === to);
  const night = target ? nights.find((n) => n.id === target.eventId) : null;
  const ready = Boolean(me && target && from && target.id !== from.id);
  const left = from ? from.djs.filter((d) => d.id !== dj).map((d) => d.name) : [];
  const warnings = ready ? seedingWarnings(all, afterMoveDj(all, dj, to), [from!.id, to], nights) : [];

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (
          !window.confirm(
            `${me!.name} joins ${target!.djs.map((d) => d.name).join(" vs ")} on ${night?.label} (${night?.day}), making it a three-way.\n${list(left)} play head to head.${warnText(warnings)}${
              confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""
            }\n\nMove them?`,
          )
        )
          return;
        save(fd);
        setDj("");
        setTo("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        Takes one DJ out of a three-way and adds them to another battle, which becomes the three-way. To move someone out of
        a head-to-head, swap them into the three-way first.
      </p>
      <input type="hidden" name="dj_id" value={dj} />
      <input type="hidden" name="battle_id" value={to} />
      {!fixedDj && (
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold text-bone">Who&apos;s moving?</span>
          <select value={dj} onChange={(e) => setDj(e.target.value)} className={SELECT}>
            <option value="">Pick a DJ from a three-way…</option>
            {threes.map((b) => {
              const n = nights.find((x) => x.id === b.eventId);
              return (
                <optgroup key={b.id} label={`${n?.label ?? ""} · ${b.djs.map((d) => d.name).join(" vs ")}`}>
                  {b.djs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} (#{d.seed})
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-[0.9375rem] font-semibold text-bone">Into which battle?</span>
        <select value={to} onChange={(e) => setTo(e.target.value)} disabled={!dj} className={SELECT}>
          <option value="">Pick a battle…</option>
          <BattleOptions battles={battles} nights={nights} except={from?.id} onlyHeadToHead />
        </select>
      </label>
      {ready && (
        <div className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">
          <p>
            <strong>{me!.name}</strong> joins <strong>{target!.djs.map((d) => d.name).join(" vs ")}</strong> on {night?.label} ({night?.day}):
            a three-way.
          </p>
          <p>
            <strong>{list(left)}</strong> play head to head.
          </p>
        </div>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Moving…" : "Move them"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** A whole battle to another night, without a trade (the nights end up uneven). */
function MoveBattleTool({ battles, all, nights, confirmed }: ToolProps) {
  const [id, setId] = useState("");
  const [to, setTo] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(moveKnockoutBattle, null);
  const battle = battles.find((b) => b.id === id);
  const from = battle ? nights.find((n) => n.id === battle.eventId) : null;
  const target = nights.find((n) => n.id === to);
  const ready = Boolean(battle && target && battle.eventId !== to);
  const what = battle ? battle.djs.map((d) => d.name).join(" vs ") : "";
  const count = (nightId?: string) => all.filter((b) => b.eventId === nightId).length;
  const warnings = ready ? seedingWarnings(all, afterMoveBattle(all, id, to), [id], nights) : [];

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`Move ${what} from ${from?.label} to ${target?.label} (${target?.day})? The nights won't be even any more.${warnText(warnings)}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}`)) return;
        save(fd);
        setId("");
        setTo("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        Moves one battle without trading it for another, so one night ends up with an extra battle. To keep the nights even,
        use Swap two battles instead.
      </p>
      <input type="hidden" name="battle_id" value={id} />
      <input type="hidden" name="event_id" value={to} />
      <label className="flex flex-col gap-1">
        <span className="text-[0.9375rem] font-semibold text-bone">Which battle?</span>
        <select value={id} onChange={(e) => setId(e.target.value)} className={SELECT}>
          <option value="">Pick a battle…</option>
          <BattleOptions battles={battles} nights={nights} />
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[0.9375rem] font-semibold text-bone">Move it to</span>
        <select value={to} onChange={(e) => setTo(e.target.value)} disabled={!id} className={SELECT}>
          <option value="">Pick a night…</option>
          {nights
            .filter((n) => n.id !== battle?.eventId)
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.label} · {n.day}
              </option>
            ))}
        </select>
      </label>
      {ready && (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">
          <strong>{what}</strong> moves to <strong>{target?.label}</strong> ({target?.day}). {from?.label} will have{" "}
          {count(from?.id) - 1} battles and {target?.label} {count(target?.id) + 1}.
        </p>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Moving…" : "Move the battle"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** The running order on one night: each battle can go one place earlier or later. */
function OrderTool({ battles, nights }: ToolProps) {
  const [nightId, setNightId] = useState(nights[0]?.id ?? "");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(shiftKnockoutBattle, null);
  const here = battles.filter((b) => b.eventId === nightId).sort((x, y) => x.position - y.position);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-snug text-bone-dim">
        The order battles are played on the night. Nobody is emailed: the time they arrive doesn&apos;t change.
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-[0.9375rem] font-semibold text-bone">Which night?</span>
        <select value={nightId} onChange={(e) => setNightId(e.target.value)} className={SELECT}>
          {nights.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label} · {n.day}
            </option>
          ))}
        </select>
      </label>
      <ol className="flex flex-col divide-y divide-bone/10 rounded-lg border border-bone/15">
        {here.map((b, i) => (
          <li key={b.id} className="flex items-center gap-2 px-3 py-2">
            <span className="w-6 shrink-0 text-sm font-semibold text-bone-dim">{i + 1}</span>
            <span className="min-w-0 flex-1 text-[0.9375rem] text-bone">{b.djs.map((d) => d.name).join(" vs ")}</span>
            {(["up", "down"] as const).map((dir) => (
              <form key={dir} action={save}>
                <input type="hidden" name="battle_id" value={b.id} />
                <input type="hidden" name="dir" value={dir} />
                <button
                  type="submit"
                  disabled={pending || (dir === "up" ? i === 0 : i === here.length - 1)}
                  aria-label={`${dir === "up" ? "Earlier" : "Later"}: ${b.djs.map((d) => d.name).join(" vs ")}`}
                  className="min-h-10 min-w-10 rounded-lg border border-bone/20 text-base text-bone disabled:opacity-30"
                >
                  {dir === "up" ? "↑" : "↓"}
                </button>
              </form>
            ))}
          </li>
        ))}
      </ol>
      <Outcome result={result} pending={pending} />
    </div>
  );
}

/**
 * A DJ who can't make their night plays another night instead: they join a
 * battle there (a three-way). If they leave a head-to-head, their opponent
 * gets someone from a three-way in their place, or goes straight through.
 */
function RescheduleTool({ battles, all, nights, confirmed, fixedDj }: ToolProps) {
  const [djPicked, setDjPicked] = useState("");
  const dj = fixedDj ?? djPicked;
  const setDj = (v: string) => {
    if (!fixedDj) setDjPicked(v);
  };
  const [night, setNight] = useState("");
  const [to, setTo] = useState("");
  const [opp, setOpp] = useState<"" | "fill" | "through">("");
  const [fill, setFill] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(rescheduleDj, null);

  const from = battles.find((b) => b.djs.some((d) => d.id === dj));
  const me = from?.djs.find((d) => d.id === dj);
  const fromNight = from ? nights.find((n) => n.id === from.eventId) : null;
  const others = from ? from.djs.filter((d) => d.id !== dj) : [];
  const headToHead = Boolean(from && from.djs.length === 2);
  const opponent = headToHead ? others[0]! : null;
  const target = battles.find((b) => b.id === to);
  const toNight = nights.find((n) => n.id === night);
  const fillers = battles
    .filter((b) => b.djs.length === 3 && b.id !== from?.id && b.id !== to)
    .flatMap((b) => b.djs.map((d) => ({ ...d, battle: b })));
  const filler = fillers.find((d) => d.id === fill);
  const oppReady = !headToHead || opp === "through" || (opp === "fill" && Boolean(filler));
  const ready = Boolean(me && target && oppReady);
  const warnings = ready ? seedingWarnings(all, afterReschedule(all, dj, to, opp === "fill" ? fill : null), [from!.id, to, ...(filler ? [filler.battle.id] : [])], nights) : [];

  const reset = () => {
    setNight("");
    setTo("");
    setOpp("");
    setFill("");
  };
  const lines = ready
    ? [
        `${me!.name} plays ${toNight?.label} (${toNight?.day}) in a three-way with ${list(target!.djs.map((d) => d.name))}.`,
        ...(opponent
          ? [
              opp === "fill"
                ? `${filler!.name} takes their place against ${opponent.name} on ${fromNight?.label} (${fromNight?.day}).`
                : `${opponent.name} goes straight through to the Quarter Finals, with no battle.`,
            ]
          : [`${list(others.map((o) => o.name))} play head to head on ${fromNight?.label}.`]),
      ]
    : [];

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`${lines.join("\n")}${warnText(warnings)}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}\n\nReschedule them?`)) return;
        save(fd);
        setDj("");
        reset();
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        For a DJ who can&apos;t make their night: they play another night instead, as the third DJ in a battle there.
      </p>
      <input type="hidden" name="dj_id" value={dj} />
      <input type="hidden" name="battle_id" value={to} />
      <input type="hidden" name="fill_dj" value={opp === "fill" ? fill : ""} />
      <input type="hidden" name="walkover" value={opp === "through" ? "yes" : ""} />

      <DjSelect
        hidden={Boolean(fixedDj)}
        battles={battles}
        nights={nights}
        value={dj}
        onChange={(v) => {
          setDj(v);
          reset();
        }}
        label="Who can't make their night?"
      />

      {me && (
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold text-bone">Which night instead?</span>
          <select
            value={night}
            onChange={(e) => {
              setNight(e.target.value);
              setTo("");
            }}
            className={SELECT}
          >
            <option value="">Pick a night…</option>
            {nights
              .filter((n) => n.id !== from?.eventId)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label} · {n.day}
                </option>
              ))}
          </select>
        </label>
      )}

      {me && night && (
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold text-bone">Which battle do they join? (it becomes a three-way)</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={SELECT}>
            <option value="">Pick a battle…</option>
            {battles
              .filter((b) => b.eventId === night && b.djs.length === 2)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.djs.map((d) => `${d.name} (#${d.seed})`).join(" vs ")}
                </option>
              ))}
          </select>
        </label>
      )}

      {me && to && opponent && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[0.9375rem] font-semibold text-bone">
            4. What about {opponent.name}, who was going to battle them?
          </legend>
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${opp === "fill" ? "border-haze bg-haze/[0.08]" : "border-bone/20"} ${fillers.length ? "" : "opacity-50"}`}>
            <input type="radio" name="opp_choice" disabled={!fillers.length} checked={opp === "fill"} onChange={() => setOpp("fill")} className="mt-1" />
            <span className="text-[0.9375rem] text-bone">
              Someone from a three-way takes their place
              {!fillers.length && <span className="block text-sm text-bone-dim">There isn&apos;t a three-way to take someone from.</span>}
            </span>
          </label>
          {opp === "fill" && (
            <select value={fill} onChange={(e) => setFill(e.target.value)} className={SELECT}>
              <option value="">Pick who takes their place…</option>
              {fillers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} (#{d.seed}) · now in {d.battle.djs.map((x) => x.name).join(" vs ")}
                </option>
              ))}
            </select>
          )}
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${opp === "through" ? "border-haze bg-haze/[0.08]" : "border-bone/20"}`}>
            <input type="radio" name="opp_choice" checked={opp === "through"} onChange={() => setOpp("through")} className="mt-1" />
            <span className="text-[0.9375rem] text-bone">{opponent.name} goes straight through to the Quarter Finals (no battle)</span>
          </label>
        </fieldset>
      )}

      {ready && (
        <div className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">
          <p className="font-semibold">After this:</p>
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
          {confirmed && <p className="mt-1 text-sm text-bone-dim">Nobody is emailed until you tap Publish changes.</p>}
        </div>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Rescheduling…" : "Reschedule them"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/**
 * On the night: a DJ didn't show up. They're out; their opponent goes
 * straight through, or battles in another battle tonight (a three-way).
 */
function NoShowTool({ battles, all, nights, confirmed, fixedDj }: ToolProps) {
  const [djPicked, setDjPicked] = useState("");
  const dj = fixedDj ?? djPicked;
  const setDj = (v: string) => {
    if (!fixedDj) setDjPicked(v);
  };
  const [mode, setMode] = useState<"" | "through" | "join" | "two" | "walkin" | "pair">("");
  const [to, setTo] = useState("");
  const [pairOut, setPairOut] = useState("");
  const [walkName, setWalkName] = useState("");
  const [nsResult, save, nsPending] = useActionState<ChangeResult, FormData>(noShow, null);
  const [wiResult, saveWalkIn, wiPending] = useActionState<ChangeResult, FormData>(walkInDj, null);
  const [last, setLast] = useState<"ns" | "wi">("ns");
  const result = last === "wi" ? wiResult : nsResult;
  const pending = nsPending || wiPending;
  const walkIn = mode === "walkin";
  const walkLabel = walkName.replace(/\s+/g, " ").trim();
  const from = battles.find((b) => b.djs.some((d) => d.id === dj));
  const me = from?.djs.find((d) => d.id === dj);
  const rest = from ? from.djs.filter((d) => d.id !== dj) : [];
  const three = Boolean(from && from.djs.length === 3);
  const opponent = !three ? rest[0] : null;
  const night = from ? nights.find((n) => n.id === from.eventId) : null;
  const target = battles.find((b) => b.id === to);
  // "Pair up": the other no-show, from another head-to-head; their opponent battles ours.
  const pairBattle = battles.find((b) => b.id !== from?.id && b.djs.length === 2 && b.djs.some((d) => d.id === pairOut));
  const pairGone = pairBattle?.djs.find((d) => d.id === pairOut);
  const pairKeep = pairBattle?.djs.find((d) => d.id !== pairOut);
  const pair = mode === "pair";
  const ready = Boolean(
    me &&
      (walkIn
        ? walkLabel.length > 0
        : three
          ? mode === "two"
          : mode === "through" || (mode === "join" && target) || (pair && pairKeep)),
  );
  const after = !ready || walkIn || pair
    ? all
    : three || mode === "through"
      ? afterDrop(all, dj)
      : afterMoveDj(afterDrop(all, dj), opponent!.id, to);
  const warnings = ready && !walkIn && !pair ? seedingWarnings(all, after, [from!.id, ...(target ? [target.id] : [])], nights) : [];
  const line = !ready
    ? ""
    : walkIn
      ? `${me!.name} is out. ${walkLabel} (walk-in) takes their place against ${list(rest.map((r) => r.name))}, and is checked in.`
      : pair
      ? `${me!.name} and ${pairGone!.name} are out (neither showed). ${opponent!.name} battles ${pairKeep!.name} instead.`
      : three
      ? `${me!.name} is out. ${list(rest.map((r) => r.name))} play head to head.`
      : mode === "through"
        ? `${me!.name} is out. ${opponent!.name} goes straight through to the Quarter Finals.`
        : `${me!.name} is out. ${opponent!.name} joins ${target!.djs.map((d) => d.name).join(" vs ")}: a three-way.`;

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`${line}${warnText(warnings)}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}\n\nSave this?`)) return;
        if (walkIn) {
          setLast("wi");
          saveWalkIn(fd);
        } else {
          setLast("ns");
          save(fd);
        }
        setDj("");
        setMode("");
        setTo("");
        setPairOut("");
        setWalkName("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        For tonight, when a DJ isn&apos;t here to play. They&apos;re out of the competition. (If they can play another night
        instead, use Reschedule.)
      </p>
      <input type="hidden" name="dj_id" value={dj} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="battle_id" value={to} />
      <input type="hidden" name="walk_in_name" value={walkIn ? walkLabel : ""} />
      <input type="hidden" name="other_out" value={pair ? pairOut : ""} />
      <DjSelect
        hidden={Boolean(fixedDj)}
        battles={battles}
        nights={nights}
        value={dj}
        onChange={(v) => {
          setDj(v);
          setMode("");
          setTo("");
        }}
        label="Who didn't show up?"
      />
      {me && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[0.9375rem] font-semibold text-bone">What happens now?</legend>
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${walkIn ? "border-haze bg-haze/[0.08]" : "border-bone/20"}`}>
            <input type="radio" name="ns_mode" checked={walkIn} onChange={() => setMode("walkin")} className="mt-1" />
            <span className="text-[0.9375rem] text-bone">
              <strong>A walk-in DJ takes {me.name}&apos;s spot</strong>
              <span className="block text-sm text-bone-dim">Someone here tonight who isn&apos;t signed up. Just type their DJ name.</span>
            </span>
          </label>
          {walkIn && (
            <input
              value={walkName}
              onChange={(e) => setWalkName(e.target.value)}
              maxLength={60}
              placeholder="Walk-in DJ's name"
              aria-label="Walk-in DJ's name"
              className="min-h-12 rounded-xl border border-haze bg-basement px-3 text-base text-bone outline-none"
            />
          )}
          {three && (
            <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${mode === "two" ? "border-haze bg-haze/[0.08]" : "border-bone/20"}`}>
              <input type="radio" name="ns_mode" checked={mode === "two"} onChange={() => setMode("two")} className="mt-1" />
              <span className="text-[0.9375rem] text-bone">{list(rest.map((r) => r.name))} play head to head</span>
            </label>
          )}
        </fieldset>
      )}
      {me && opponent && (
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">What happens to {opponent.name}?</legend>
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${pair ? "border-haze bg-haze/[0.08]" : "border-bone/20"}`}>
            <input type="radio" name="ns_mode" checked={pair} onChange={() => setMode("pair")} className="mt-1" />
            <span className="text-[0.9375rem] text-bone">
              <strong>{opponent.name} battles another DJ whose opponent didn&apos;t show either</strong>
              <span className="block text-sm text-bone-dim">Two half-empty battles become one full battle.</span>
            </span>
          </label>
          {pair && (
            <select value={pairOut} onChange={(e) => setPairOut(e.target.value)} aria-label="Who else didn't show up?" className={SELECT}>
              <option value="">Who else didn&apos;t show up?</option>
              {[...nights]
                .sort((x, y) => (x.id === night?.id ? -1 : y.id === night?.id ? 1 : 0))
                .map((n) => {
                  const here = battles.filter((b) => b.eventId === n.id && b.id !== from?.id && b.djs.length === 2);
                  if (!here.length) return null;
                  return (
                    <optgroup key={n.id} label={`${n.label} · ${n.day}${n.id === night?.id ? " (same night)" : ""}`}>
                      {here.flatMap((b) =>
                        b.djs.map((d) => {
                          const keep = b.djs.find((o) => o.id !== d.id)!;
                          return (
                            <option key={d.id} value={d.id}>
                              {d.name} didn&apos;t show → {opponent.name} vs {keep.name}
                            </option>
                          );
                        }),
                      )}
                    </optgroup>
                  );
                })}
            </select>
          )}
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${mode === "through" ? "border-haze bg-haze/[0.08]" : "border-bone/20"}`}>
            <input type="radio" name="ns_mode" checked={mode === "through"} onChange={() => setMode("through")} className="mt-1" />
            <span className="text-[0.9375rem] text-bone">{opponent.name} goes straight through to the Quarter Finals</span>
          </label>
          <label className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${mode === "join" ? "border-haze bg-haze/[0.08]" : "border-bone/20"}`}>
            <input type="radio" name="ns_mode" checked={mode === "join"} onChange={() => setMode("join")} className="mt-1" />
            <span className="text-[0.9375rem] text-bone">{opponent.name} still battles: they join another battle (a three-way)</span>
          </label>
          {mode === "join" && (
            <select value={to} onChange={(e) => setTo(e.target.value)} className={SELECT}>
              <option value="">Pick the battle they join…</option>
              {nights.map((n) => {
                const here = battles.filter((b) => b.eventId === n.id && b.id !== from?.id && b.djs.length === 2);
                if (!here.length) return null;
                return (
                  <optgroup key={n.id} label={`${n.label} · ${n.day}${n.id === night?.id ? " (same night)" : ""}`}>
                    {here.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.djs.map((d) => `${d.name} (#${d.seed})`).join(" vs ")}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          )}
        </fieldset>
      )}
      {ready && (
        <p className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">{line}</p>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Saving…" : "Save"}
      </button>
      <Outcome result={result} pending={pending} />
      {!pending && result?.ok && result.profile && <ProfileLinkBox link={result.profile.link} name={result.profile.name} />}
    </form>
  );
}

/** Can't make it and no new night yet: onto the waiting list. */
function HoldTool({ battles, nights, confirmed, fixedDj }: ToolProps) {
  const [djPicked, setDjPicked] = useState("");
  const dj = fixedDj ?? djPicked;
  const setDj = (v: string) => {
    if (!fixedDj) setDjPicked(v);
  };
  const [opp, setOpp] = useState<"" | "fill" | "through" | "hold">("");
  const [fill, setFill] = useState("");
  const [note, setNote] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(holdDj, null);
  const from = battles.find((b) => b.djs.some((d) => d.id === dj));
  const me = from?.djs.find((d) => d.id === dj);
  const rest = from ? from.djs.filter((d) => d.id !== dj) : [];
  const opponent = from && from.djs.length === 2 ? rest[0]! : null;
  const fillers = battles.filter((b) => b.djs.length === 3 && b.id !== from?.id).flatMap((b) => b.djs.map((d) => ({ ...d, battle: b })));
  const filler = fillers.find((d) => d.id === fill);
  const ready = Boolean(me && (!opponent || opp === "through" || opp === "hold" || (opp === "fill" && filler)));
  const line = !ready
    ? ""
    : `${me!.name} goes on the waiting list. ${
        !opponent
          ? `${list(rest.map((r) => r.name))} play head to head.`
          : opp === "fill"
            ? `${filler!.name} takes their place against ${opponent.name}.`
            : opp === "through"
              ? `${opponent.name} goes straight through for now (you can still give them a battle later).`
              : `${opponent.name} goes on the waiting list too, and their battle is taken off the night.`
      }`;

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`${line}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}\n\nSave this?`)) return;
        save(fd);
        setDj("");
        setOpp("");
        setFill("");
        setNote("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        For a DJ who can&apos;t make their night and doesn&apos;t know when they can play yet. They stay in the competition, on a
        waiting list, until you place them in a battle.
      </p>
      <input type="hidden" name="dj_id" value={dj} />
      <input type="hidden" name="opp_mode" value={opp} />
      <input type="hidden" name="fill_dj" value={opp === "fill" ? fill : ""} />
      <DjSelect hidden={Boolean(fixedDj)} battles={battles} nights={nights} value={dj} onChange={(v) => { setDj(v); setOpp(""); setFill(""); }} label="Who can't make it?" />
      {me && (
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold text-bone">A note for later (optional)</span>
          <input name="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. away until Dec 14" className={SELECT} />
        </label>
      )}
      {me && opponent && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[0.9375rem] font-semibold text-bone">What about {opponent.name}?</legend>
          {(
            [
              ["fill", "Someone from a three-way takes their place", fillers.length === 0],
              ["through", `${opponent.name} goes straight through for now`, false],
              ["hold", `${opponent.name} goes on the waiting list too`, false],
            ] as const
          ).map(([k, label, off]) => (
            <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${opp === k ? "border-haze bg-haze/[0.08]" : "border-bone/20"} ${off ? "opacity-50" : ""}`}>
              <input type="radio" name="hold_mode" disabled={off} checked={opp === k} onChange={() => setOpp(k)} className="mt-1" />
              <span className="text-[0.9375rem] text-bone">{label}</span>
            </label>
          ))}
          {opp === "fill" && (
            <select value={fill} onChange={(e) => setFill(e.target.value)} className={SELECT}>
              <option value="">Pick who takes their place…</option>
              {fillers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} (#{d.seed}) · now in {d.battle.djs.map((x) => x.name).join(" vs ")}
                </option>
              ))}
            </select>
          )}
        </fieldset>
      )}
      {ready && <p className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">{line}</p>}
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Saving…" : "Put them on the waiting list"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** Put a waiting DJ into a battle. */
function PlaceTool({
  battles,
  all,
  nights,
  confirmed,
  waiting,
  byes,
  fixedDj,
}: ToolProps & { waiting: WaitingDj[]; byes: ByeSpot[] }) {
  const [djPicked, setDjPicked] = useState("");
  const dj = fixedDj ?? djPicked;
  const setDj = (v: string) => {
    if (!fixedDj) setDjPicked(v);
  };
  const [mode, setMode] = useState<"" | "join" | "pair" | "bye">("");
  const [to, setTo] = useState("");
  const [other, setOther] = useState("");
  const [night, setNight] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(placeHeld, null);
  if (!waiting.length && !result) {
    return <p className="text-[0.9375rem] text-bone-dim">Nobody is waiting for a new night.</p>;
  }
  const me = waiting.find((w) => w.id === dj);
  const target = battles.find((b) => b.id === to);
  const partner = waiting.find((w) => w.id === other);
  const bye = byes.find((b) => b.battleId === to);
  const pairNight = nights.find((n) => n.id === night);
  const ready = Boolean(me && ((mode === "join" && target) || (mode === "pair" && partner && pairNight) || (mode === "bye" && bye)));
  const meSeed = me ? { id: me.id, name: me.name, seed: me.seed } : null;
  const after: SeedBattle[] = !ready
    ? all
    : mode === "join"
      ? all.map((b) => (b.id === to ? { ...b, djs: [...b.djs, meSeed!] } : b))
      : mode === "bye"
        ? [...all, { id: to, eventId: bye!.eventId, djs: [bye!.dj, meSeed!] }]
        : [...all, { id: "new", eventId: night, djs: [meSeed!, { id: partner!.id, name: partner!.name, seed: partner!.seed }] }];
  const before: SeedBattle[] = mode === "bye" || mode === "pair" ? all : all;
  const warnings = ready ? seedingWarnings(before, after, [mode === "pair" ? "new" : to], nights) : [];
  const line = !ready
    ? ""
    : mode === "join"
      ? `${me!.name} joins ${target!.djs.map((d) => d.name).join(" vs ")}: a three-way.`
      : mode === "bye"
        ? `${me!.name} battles ${bye!.dj.name}, who was going straight through.`
        : `New battle on ${pairNight!.label} (${pairNight!.day}): ${me!.name} vs ${partner!.name}.`;

  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`${line}${warnText(warnings)}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}\n\nSave this?`)) return;
        save(fd);
        setDj("");
        setMode("");
        setTo("");
        setOther("");
        setNight("");
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="dj_id" value={dj} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="battle_id" value={mode === "pair" ? "" : to} />
      <input type="hidden" name="other_dj" value={mode === "pair" ? other : ""} />
      <input type="hidden" name="event_id" value={mode === "pair" ? night : ""} />
      {!fixedDj && (
        <label className="flex flex-col gap-1">
          <span className="text-[0.9375rem] font-semibold text-bone">Who are you placing?</span>
          <select value={dj} onChange={(e) => { setDj(e.target.value); setMode(""); setTo(""); setOther(""); setNight(""); }} className={SELECT}>
            <option value="">Pick from the waiting list…</option>
            {waiting.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} (#{w.seed}){w.note ? ` · ${w.note}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {me && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[0.9375rem] font-semibold text-bone">Where do they go?</legend>
          {(
            [
              ["pair", "A new battle against someone else who's waiting", waiting.length < 2],
              ["bye", "Against a DJ who was going straight through", byes.length === 0],
              ["join", "Into an existing battle (makes it a three-way)", false],
            ] as const
          ).map(([k, label, off]) => (
            <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${mode === k ? "border-haze bg-haze/[0.08]" : "border-bone/20"} ${off ? "opacity-50" : ""}`}>
              <input type="radio" name="place_mode" disabled={off} checked={mode === k} onChange={() => { setMode(k); setTo(""); }} className="mt-1" />
              <span className="text-[0.9375rem] text-bone">{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {me && mode === "pair" && (
        <>
          <select value={other} onChange={(e) => setOther(e.target.value)} className={SELECT}>
            <option value="">Against who?</option>
            {waiting
              .filter((w) => w.id !== dj)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} (#{w.seed})
                </option>
              ))}
          </select>
          <select value={night} onChange={(e) => setNight(e.target.value)} className={SELECT}>
            <option value="">On which night?</option>
            {nights.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label} · {n.day}
              </option>
            ))}
          </select>
        </>
      )}
      {me && mode === "bye" && (
        <select value={to} onChange={(e) => setTo(e.target.value)} className={SELECT}>
          <option value="">Who do they battle?</option>
          {byes.map((b) => {
            const n = nights.find((x) => x.id === b.eventId);
            return (
              <option key={b.battleId} value={b.battleId}>
                {b.dj.name} (#{b.dj.seed}) · {n?.label} · {n?.day}
              </option>
            );
          })}
        </select>
      )}
      {me && mode === "join" && (
        <select value={to} onChange={(e) => setTo(e.target.value)} className={SELECT}>
          <option value="">Which battle?</option>
          {nights.map((n) => {
            const here = battles.filter((b) => b.eventId === n.id && b.djs.length === 2);
            if (!here.length) return null;
            return (
              <optgroup key={n.id} label={`${n.label} · ${n.day}`}>
                {here.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.djs.map((d) => `${d.name} (#${d.seed})`).join(" vs ")}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      )}
      {ready && <p className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">{line}</p>}
      <SeedingWarning warnings={warnings} />
      {(me || !fixedDj) && (
        <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
          {pending ? "Saving…" : "Place them"}
        </button>
      )}
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** A DJ marked out (a no-show) got back in touch: back in, onto the waiting list. */
function BringBackTool({ out, fixedDj }: { out: WaitingDj[]; fixedDj?: string }) {
  const [djPicked, setDjPicked] = useState("");
  const dj = fixedDj ?? djPicked;
  const setDj = (v: string) => {
    if (!fixedDj) setDjPicked(v);
  };
  const [note, setNote] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(bringBack, null);
  if (!out.length) return <p className="text-[0.9375rem] text-bone-dim">Nobody has been marked out of the Knockouts.</p>;
  const me = out.find((o) => o.id === dj);
  return (
    <form
      action={(fd) => {
        if (!me) return;
        if (!window.confirm(`Bring ${me.name} back into the competition? They go on the waiting list until you place them in a battle.`)) return;
        save(fd);
        setDj("");
        setNote("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        For a DJ who was marked as a no-show or dropped out, and got back in touch. They go on the waiting list; then place
        them in a battle.
      </p>
      <input type="hidden" name="dj_id" value={dj} />
      {!fixedDj && (
        <select value={dj} onChange={(e) => setDj(e.target.value)} className={SELECT}>
          <option value="">Who&apos;s back?</option>
          {out.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} (#{o.seed})
            </option>
          ))}
        </select>
      )}
      {me && <input name="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="A note (optional), e.g. free Dec 16" className={SELECT} />}
      <button type="submit" disabled={!me || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Saving…" : "Bring them back"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** A DJ on the waiting list is out of the Knockouts (didn't show, disqualified). */
function DropWaitingTool({ waiting, fixedDj, confirmed }: { waiting: WaitingDj[]; fixedDj: string; confirmed: boolean }) {
  const [result, save, pending] = useActionState<ChangeResult, FormData>(dropWaiting, null);
  const me = waiting.find((w) => w.id === fixedDj);
  if (!me && !result) return null;
  return (
    <form
      action={(fd) => {
        if (!me) return;
        const mail = confirmed ? "\n\nThey're told they're out once you tap Publish changes." : "";
        if (!window.confirm(`${me.name} is out of the Knockouts?${mail}\n\nYou can bring them back later.`)) return;
        save(fd);
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="dj_id" value={fixedDj} />
      {me && (
        <p className="text-sm leading-snug text-bone-dim">
          For a no-show or a disqualification. {me.name} comes off the waiting list and out of the Knockouts.
          {confirmed ? " They're told when you tap Publish changes." : ""} You can bring them back later.
        </p>
      )}
      {me && (
        <button type="submit" disabled={pending} className={`${BTN_DANGER} !min-h-12 w-full !text-base`}>
          {pending ? "Saving…" : `Mark ${me.name} out`}
        </button>
      )}
      <Outcome result={result} pending={pending} />
    </form>
  );
}

/** A whole night is cancelled: every battle on it (not started) moves to another night. */
function WholeNightTool({ battles, all, nights, confirmed }: ToolProps) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(moveWholeNight, null);
  const moving = battles.filter((b) => b.eventId === from);
  const fromN = nights.find((n) => n.id === from);
  const toN = nights.find((n) => n.id === to);
  const ready = Boolean(fromN && toN && from !== to && moving.length);
  const after = ready ? all.map((b) => (moving.some((m) => m.id === b.id) ? { ...b, eventId: to } : b)) : all;
  const warnings = ready ? seedingWarnings(all, after, moving.map((m) => m.id), nights) : [];
  return (
    <form
      action={(fd) => {
        if (!ready) return;
        if (!window.confirm(`Move all ${moving.length} battles from ${fromN!.label} to ${toN!.label} (${toN!.day})?${warnText(warnings)}${confirmed ? "\n\nNobody is emailed until you tap Publish changes." : ""}`)) return;
        save(fd);
        setFrom("");
        setTo("");
      }}
      className="flex flex-col gap-3"
    >
      <p className="text-sm leading-snug text-bone-dim">
        If a night can&apos;t go ahead: every battle on it moves to another night. Battles that have started stay put. To add a
        new night, add it in the Calendar first.
      </p>
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <select value={from} onChange={(e) => setFrom(e.target.value)} className={SELECT}>
        <option value="">Which night is cancelled?</option>
        {nights.map((n) => (
          <option key={n.id} value={n.id}>
            {n.label} · {n.day}
          </option>
        ))}
      </select>
      <select value={to} onChange={(e) => setTo(e.target.value)} disabled={!from} className={SELECT}>
        <option value="">Move its battles to…</option>
        {nights
          .filter((n) => n.id !== from)
          .map((n) => (
            <option key={n.id} value={n.id}>
              {n.label} · {n.day}
            </option>
          ))}
      </select>
      {ready && (
        <p className="rounded-lg border border-haze/40 bg-haze/[0.06] px-3 py-2.5 text-[0.9375rem] leading-relaxed text-bone">
          All <strong>{moving.length}</strong> battles on {fromN!.label} move to <strong>{toN!.label}</strong> ({toN!.day}).
        </p>
      )}
      <SeedingWarning warnings={warnings} />
      <button type="submit" disabled={!ready || pending} className={`${BTN_PRIMARY} !min-h-12 w-full !text-base disabled:opacity-40`}>
        {pending ? "Moving…" : "Move the whole night"}
      </button>
      <Outcome result={result} pending={pending} />
    </form>
  );
}
