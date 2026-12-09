"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";

import {
  battleScores,
  doorPoints,
  judgeInputs,
  readJudgeSheet,
  sameJudgeValues,
  topScore,
  typedTotal,
  parseJudgeScore,
  type BattleSide,
} from "@/lib/s2-challengers";

import { BTN_PLAIN, BTN_PRIMARY, BTN_QUIET, HINT, pill } from "../ui";
import { setBattleResult, type BattleResult } from "./challenger-actions";

/** One DJ in a battle, as the server last saved it. */
export type CardSide = {
  key: BattleSide;
  name: string;
  seed: number | null;
  /** Door tickets for this DJ, counted on the Door sheet. */
  tickets: number;
  /** The judges' total saved, or null. */
  total: number | null;
  /** Each judge's score saved, or null (older battles saved only a total). */
  scores: number[] | null;
  /** When they were checked in at the door tonight (DJ check-in), or null if not yet. */
  arrivedAt?: string | null;
};

const arrivedTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" });

type Values = Partial<Record<BattleSide, string[]>>;

type Status =
  | { kind: "idle" }
  | { kind: "saved"; at: number }
  | { kind: "error"; message: string; tried: string };

const AUTOSAVE_MS = 1500;

const LINE_TONE = { acid: "text-acid", gold: "text-gold", dim: "text-bone-dim" } as const;

// "8,5" and "8.5" are the same score: compared as numbers, not as typed.
const sameValues = (x: Values, y: Values) => sameJudgeValues(x, y);
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One battle on Run the night: each DJ's column with a box per judge, the
 * points adding up live (judges' total + 2 a door ticket), and Save scores.
 *
 * Nothing typed is lost. Once every box holds a number the card saves itself
 * 1.5 s after typing stops (the same action as Save scores, so the top
 * points win and a tie asks for the judges' pick). Until it's saved, what's
 * typed is kept on this phone (localStorage, per battle and judge count) and
 * brought back if the page reloads, and leaving the page warns first.
 * Published: read only, and never saved again.
 */
export function BattleCard({
  battleId,
  n,
  judges,
  sides,
  winner,
  published,
  problem,
}: {
  battleId: string;
  /** Its place in tonight's running order, from 1. */
  n: number;
  /** How many judges score tonight. */
  judges: number;
  sides: CardSide[];
  winner: BattleSide | null;
  published: boolean;
  /** A winner the saved scores no longer back (door tickets came in since), in words. */
  problem: string | null;
}) {
  const three = sides.length === 3;
  const nameOf = (k: BattleSide) => sides.find((s) => s.key === k)?.name ?? "";
  const filled = Object.fromEntries(sides.map((s) => [s.key, judgeInputs(s.scores, s.total, judges)])) as Record<
    BattleSide,
    ReturnType<typeof judgeInputs>
  >;
  const server: Values = Object.fromEntries(sides.map((s) => [s.key, filled[s.key].values]));
  const serverKey = JSON.stringify(server);
  const notes = sides.map((s) => filled[s.key].note);
  const changedJudges = notes.includes("resized");
  const totalOnly = notes.includes("total-only");

  const [values, setValues] = useState<Values>(server);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [restored, setRestored] = useState(false);
  const [pending, startTransition] = useTransition();
  const [pickResult, setPickResult] = useState<BattleResult>(null);

  /* A new save from the server (ours landing, or another phone's) replaces
     the boxes, unless something newer has been typed here since: then that
     stays and saves over it. Compared during render, the documented way to
     follow a new prop. */
  const [seen, setSeen] = useState(serverKey);
  if (seen !== serverKey) {
    setSeen(serverKey);
    if (sameValues(values, JSON.parse(seen) as Values)) setValues(server);
  }

  const draftKey = `od.knockout.${battleId}.${judges}j`;
  const dirty = !published && !sameValues(values, server);
  const sheet = readJudgeSheet(values, judges, three);
  const complete = sheet.ok;
  const valuesKey = JSON.stringify(values);

  /* eslint-disable react-hooks/set-state-in-effect --
     Reading this phone's backup can only happen after mount: localStorage
     doesn't exist on the server, and reading it during render would make the
     first client render disagree with the server's HTML. Runs once. */
  useEffect(() => {
    if (published) return;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const kept = JSON.parse(raw) as { base?: string; values?: Values };
      const shapeOk =
        kept.values &&
        sides.every((s) => Array.isArray(kept.values![s.key]) && kept.values![s.key]!.length === judges);
      // Only when it was typed over what the server still has: if the server
      // changed since (another phone saved), the backup is older than that.
      if (shapeOk && kept.base === serverKey && !sameValues(kept.values!, server)) {
        setValues(kept.values!);
        setRestored(true);
      } else {
        window.localStorage.removeItem(draftKey);
      }
    } catch {
      // No storage on this phone: the page still works, just without the backup.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Kept on this phone while it differs from the server; gone once it matches.
  useEffect(() => {
    if (published) return;
    try {
      if (dirty) window.localStorage.setItem(draftKey, JSON.stringify({ base: serverKey, values, at: Date.now() }));
      else window.localStorage.removeItem(draftKey);
    } catch {
      /* no storage, no backup */
    }
  }, [dirty, values, serverKey, draftKey, published]);

  // Anything unsaved or still saving: the browser asks before leaving or reloading.
  useEffect(() => {
    if (!dirty && !pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, pending]);

  function save() {
    if (published) return;
    const tried = JSON.stringify(values);
    if (!sheet.ok) {
      const where = judges === 1 ? "the judge" : `Judge ${sheet.judge + 1}`;
      setStatus({
        kind: "error",
        tried,
        message:
          sheet.message === "Type a score for every judge."
            ? `Type a score for every judge: ${nameOf(sheet.side)} has nothing from ${where}.`
            : `${nameOf(sheet.side)}, ${where}: ${sheet.message}`,
      });
      return;
    }
    const form = new FormData();
    form.set("battle_id", battleId);
    form.set("judges", String(judges));
    for (const s of sides) for (const v of values[s.key] ?? []) form.append(s.key, v);
    setPickResult(null);
    startTransition(async () => {
      let r: BattleResult;
      try {
        r = await setBattleResult(null, form);
      } catch {
        r = { ok: false, message: "That didn't save. Check the signal, then tap Save scores." };
      }
      if (r?.ok) {
        try {
          window.localStorage.removeItem(draftKey);
        } catch {
          /* nothing to clear */
        }
        setRestored(false);
        setStatus({ kind: "saved", at: Date.now() });
      } else {
        setStatus({ kind: "error", tried, message: r?.message ?? "That didn't save. Tap Save scores again." });
      }
    });
  }

  function pickOrClear(pick: BattleSide | "clear") {
    const form = new FormData();
    form.set("battle_id", battleId);
    form.set("pick", pick);
    startTransition(async () => {
      let r: BattleResult;
      try {
        r = await setBattleResult(null, form);
      } catch {
        r = { ok: false, message: "That didn't save. Check the signal and tap again." };
      }
      setPickResult(r);
    });
  }

  /* Autosave: every box filled, 1.5 s after the last keystroke. Not the same
     numbers again after they failed (that waits for a change or a tap). */
  const autosave = useEffectEvent(() => save());
  const failedThese = status.kind === "error" && status.tried === valuesKey;
  useEffect(() => {
    if (published || !dirty || !complete || pending || failedThese) return;
    const t = window.setTimeout(() => autosave(), AUTOSAVE_MS);
    return () => window.clearTimeout(t);
  }, [valuesKey, published, dirty, complete, pending, failedThese]);

  /* Door tickets came in after this battle was decided and changed who's on
     top: the saved scores are re-saved as they are, so the winner follows
     the points again without anyone having to notice. Once per change. */
  const ticketsKey = sides.map((s) => s.tickets).join(",");
  const [resavedFor, setResavedFor] = useState<string | null>(null);
  useEffect(() => {
    // Not when the judge count changed since these were saved: re-saving
    // would quietly drop a judge's scores. The card asks for a check instead.
    if (published || dirty || pending || !problem || !complete || changedJudges || resavedFor === ticketsKey) return;
    setResavedFor(ticketsKey); // eslint-disable-line react-hooks/set-state-in-effect -- marks this change as handled
    autosave();
  }, [problem, ticketsKey, published, dirty, pending, complete, changedJudges, resavedFor]);

  // Live points from what's typed, and who's on top.
  const live = sides.map((s) => {
    const judgesTotal = typedTotal(values[s.key] ?? [], judges);
    const door = doorPoints(s.tickets);
    return { side: s.key, judgesTotal, door, score: judgesTotal === null ? null : round2(judgesTotal + door) };
  });
  const liveTop = topScore(live);

  // The saved state: who's tied on top, if the judges still have to pick.
  const saved = battleScores(
    { a: sides[0]?.total ?? null, b: sides[1]?.total ?? null, c: sides[2]?.total ?? null },
    { a: sides[0]?.tickets ?? 0, b: sides[1]?.tickets ?? 0, c: sides[2]?.tickets ?? 0 },
    three,
  );
  const savedTop = topScore(saved);
  const savedIn = savedTop !== null;
  const tie = savedTop && savedTop.sides.length > 1 ? savedTop : null;

  const statusPill = winner ? (
    <span className={pill(problem ? "gold" : published ? "acid" : "haze")}>
      {nameOf(winner)} {published ? "won" : "wins"}
    </span>
  ) : tie ? (
    <span className={pill("gold")}>Tie: pick the winner</span>
  ) : savedIn ? (
    <span className={pill("dim")}>Not decided</span>
  ) : (
    <span className={pill("dim")}>Not scored</span>
  );

  /* A battle that's done (a winner, nothing to check) folds to one line, so a
     finished night reads as a list of results. It opens on a tap, and never
     folds by itself while it's being typed in or saved. */
  const settled = Boolean(winner) && !problem && !changedJudges && !totalOnly;
  const [open, setOpen] = useState(!settled);
  const folded = settled && !open && !dirty && !pending && !restored;

  const anyBad = sides.some((s) => (values[s.key] ?? []).some((v) => v !== "" && !parseJudgeScore(v).ok));

  // One line under Save that says where this battle stands.
  let line: { text: string; tone: "acid" | "gold" | "dim" } | null = null;
  if (!published) {
    if (pending) line = { text: "Saving…", tone: "dim" };
    else if (failedThese && status.kind === "error") line = { text: status.message, tone: "gold" };
    else if (dirty && anyBad) line = { text: "Not saved yet: a score in a gold box isn't a number.", tone: "gold" };
    else if (dirty && !complete)
      line = {
        text: `${restored ? "Brought back what was typed on this phone. " : ""}Not saved yet: fill in every score.`,
        tone: "gold",
      };
    else if (dirty) line = { text: "Saving in a moment…", tone: "dim" };
    else if (tie && !winner) line = { text: "Scores saved ✓ Tied: tap the judges' pick above.", tone: "gold" };
    else if (savedIn && !winner) line = { text: "Scores saved ✓ No winner yet: tap Save scores to decide it.", tone: "gold" };
    else if (status.kind === "saved") line = { text: `Saved ✓ ${clock(status.at)} · private until you tap Publish`, tone: "acid" };
    else if (savedIn) line = { text: "Saved ✓ · private until you tap Publish", tone: "acid" };
  }

  if (folded) {
    return (
      <li className="rounded-xl border border-bone/12 bg-basement/40">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-bone/[0.03]"
        >
          <span className="w-16 shrink-0 text-sm font-semibold text-bone-dim">Battle {n}</span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-[0.9375rem]">
            {sides.map((sd, i) => (
              <span key={sd.key} className="inline-flex items-baseline gap-1">
                {i > 0 && <span className="text-bone-dim">vs</span>}
                <span className={winner === sd.key ? "font-bold text-acid" : "text-bone"}>
                  {winner === sd.key && "✓ "}
                  {sd.name}
                </span>
                <span className="text-sm tabular-nums text-bone-dim">{live[i]?.score ?? "–"}</span>
              </span>
            ))}
          </span>
          <span className="shrink-0 text-sm font-medium text-haze underline underline-offset-2">
            {published ? "See scores" : "Change scores"}
          </span>
        </button>
      </li>
    );
  }

  return (
    <li className="rounded-xl border border-bone/12 bg-basement/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-bone">
          Battle {n}
          {three && <span className="font-normal text-bone-dim"> · three-way</span>}
        </h3>
        <span className="flex items-center gap-2">
          {statusPill}
          {settled && !dirty && !pending && (
            <button type="button" onClick={() => setOpen(false)} className={`${BTN_QUIET} !min-h-9 text-sm`}>
              Fold up
            </button>
          )}
        </span>
      </div>

      {/* Desktop: one row per DJ under one header. A phone: a column each. */}
      <div aria-hidden="true" className={`mt-3 hidden items-end gap-3 px-3 text-xs font-semibold text-bone-dim md:flex ${published ? "" : "md:pr-[10.5rem]"}`}>
        <span className="w-52 shrink-0">DJ</span>
        <span className="flex gap-2">
          {Array.from({ length: judges }, (_, j) => (
            <span key={j} className="w-16 text-center">
              {judges === 1 ? "Judge" : `Judge ${j + 1}`}
            </span>
          ))}
        </span>
        <span className="w-16 text-center">Door tickets</span>
        <span className="ml-auto w-28 text-right">Points</span>
      </div>
      {/* Desktop: the rows, with Save scores in a column on their right. */}
      <div className="md:mt-1 md:flex md:items-stretch md:gap-3">
      <div className={`mt-3 grid min-w-0 gap-2.5 md:mt-0 md:flex-1 md:grid-cols-1 md:gap-1.5 ${three ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`}>
        {sides.map((s, i) => {
          const l = live[i]!;
          // Saved and decided: the winner's column. Otherwise who's ahead on what's typed.
          const decided = Boolean(winner) && !dirty;
          const isWinner = decided && winner === s.key;
          const leading = !decided && liveTop?.sides.length === 1 && liveTop.sides[0] === s.key;
          const tied = !decided && Boolean(liveTop && liveTop.sides.length > 1 && liveTop.sides.includes(s.key));
          const tag = isWinner ? "✓ Winner" : leading ? "Leading" : tied ? "Tied" : null;
          return (
            <div
              key={s.key}
              className={`flex min-w-0 flex-col rounded-lg border p-2.5 md:flex-row md:items-center md:gap-3 md:px-3 md:py-2 ${
                isWinner
                  ? "border-acid/50 bg-acid/[0.06]"
                  : leading
                    ? "border-haze/50 bg-haze/[0.06]"
                    : "border-bone/12"
              }`}
            >
              <div className="min-w-0 md:w-52 md:shrink-0">
                <p className="flex min-w-0 items-baseline gap-1.5">
                  {s.seed !== null && <span className="shrink-0 text-sm font-semibold text-haze">#{s.seed}</span>}
                  <span className="truncate text-base font-bold text-bone">{s.name}</span>
                </p>
                {s.arrivedAt !== undefined && !published && (
                  <p className={`text-sm font-semibold ${s.arrivedAt ? "text-acid" : "text-gold"}`}>
                    {s.arrivedAt ? `✓ Here (${arrivedTime(s.arrivedAt)})` : "Not checked in"}
                  </p>
                )}
                <p className="min-h-6 md:min-h-0">
                  {tag && (
                    <span className={`text-sm font-semibold ${isWinner ? "text-acid" : tied ? "text-gold" : "text-haze"}`}>
                      {tag}
                    </span>
                  )}
                </p>
              </div>

              <div className="mt-1 flex flex-col gap-1.5 md:mt-0 md:flex-row md:gap-2">
                {Array.from({ length: judges }, (_, j) => {
                  const v = values[s.key]?.[j] ?? "";
                  const bad = v !== "" && !parseJudgeScore(v).ok;
                  return (
                    <label key={j} className="flex items-center gap-2 md:w-16">
                      <span className="w-[3.75rem] shrink-0 text-sm text-bone-dim md:sr-only">Judge {j + 1}</span>
                      {published ? (
                        <span className="flex min-h-12 w-full min-w-0 items-center justify-center rounded-lg border border-bone/10 text-xl font-semibold text-bone">
                          {v || "–"}
                        </span>
                      ) : (
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          enterKeyHint="next"
                          aria-label={`${s.name}, Judge ${j + 1}`}
                          aria-invalid={bad || undefined}
                          value={v}
                          onChange={(e) => {
                            const next = e.target.value;
                            setValues((cur) => {
                              const row = [...(cur[s.key] ?? [])];
                              row[j] = next;
                              return { ...cur, [s.key]: row };
                            });
                          }}
                          className={`min-h-12 w-full min-w-0 rounded-lg border bg-basement px-2 text-center text-xl font-semibold text-bone outline-none focus:border-haze ${
                            bad ? "border-gold" : "border-bone/20"
                          }`}
                        />
                      )}
                    </label>
                  );
                })}
              </div>

              {/* Door tickets: always shown, counted on the Door sheet, live. */}
              <div className="mt-1.5 flex items-center gap-2 md:mt-0 md:w-16">
                <span className="w-[3.75rem] shrink-0 text-sm leading-tight text-bone-dim md:sr-only">Door tickets</span>
                <span
                  aria-label={`${s.name}: ${s.tickets} door ticket${s.tickets === 1 ? "" : "s"}, ${l.door} points`}
                  className={`flex min-h-12 w-full min-w-0 flex-col items-center justify-center rounded-lg border leading-tight ${
                    s.tickets > 0 ? "border-acid/40 bg-acid/[0.06]" : "border-bone/10"
                  }`}
                >
                  <span className={`text-xl font-semibold tabular-nums ${s.tickets > 0 ? "text-acid" : "text-bone-dim"}`}>
                    {s.tickets}
                  </span>
                  <span className="text-xs text-bone-dim">+{l.door} pts</span>
                </span>
              </div>

              <div className="md:ml-auto md:w-28 md:text-right">
                <p className="mt-2 text-sm leading-snug text-bone-dim md:mt-0 md:text-xs">
                  Judges {l.judgesTotal ?? "–"} + Door <span className="text-acid">{l.door}</span>
                </p>
                <p className="text-xl font-bold leading-tight text-bone">{l.score ?? "–"} pts</p>
              </div>
            </div>
          );
        })}
      </div>
      {!published && (
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className={`${dirty || !savedIn ? BTN_PRIMARY : BTN_PLAIN} w-36 shrink-0 flex-col self-center !gap-0.5 !rounded-xl !px-3 !py-3 text-center !text-base max-md:!hidden`}
        >
          {pending ? (
            "Saving…"
          ) : (
            <>
              <span>Save scores</span>
              <span className="text-xs font-medium opacity-80">private, not published</span>
            </>
          )}
        </button>
      )}
      </div>

      {!published && (changedJudges || totalOnly) && (
        <p className="mt-2 text-sm leading-snug text-gold">
          {totalOnly
            ? "These scores were saved as one total per DJ, now in Judge 1. Type each judge's score and save again."
            : "The number of judges changed since these were saved. Check the boxes and save again."}
        </p>
      )}
      {problem && winner && !published && <p className="mt-2 text-sm leading-snug text-gold">{problem}</p>}

      {!published && tie && !dirty && (
        <div className="mt-3 rounded-lg border border-gold/40 bg-gold/[0.06] p-3">
          <p className="text-[0.9375rem] font-semibold text-bone">
            Tied at {tie.at}: who did the judges pick?
          </p>
          <div className={`mt-2 grid gap-2 ${tie.sides.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`}>
            {tie.sides.map((k) => (
              <button
                key={k}
                type="button"
                disabled={pending}
                onClick={() => pickOrClear(k)}
                className={`${winner === k ? BTN_PRIMARY : BTN_PLAIN} !min-h-12 w-full !text-base`}
              >
                {winner === k ? `✓ ${nameOf(k)}` : nameOf(k)}
              </button>
            ))}
          </div>
        </div>
      )}

      {!published && (
        <div className="mt-3 flex flex-col gap-1.5 md:mt-2">
          {/* A phone: full width under the DJs. */}
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className={`${dirty || !savedIn ? BTN_PRIMARY : BTN_PLAIN} !min-h-12 w-full !text-base md:!hidden`}
          >
            {pending ? "Saving…" : published ? "Save scores" : "Save scores (private, not published)"}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            {line ? (
              <p role="status" aria-live="polite" className={`text-sm leading-snug ${LINE_TONE[line.tone]}`}>
                {line.text}
              </p>
            ) : (
              <span />
            )}
            {winner && !dirty && (
              <button type="button" disabled={pending} onClick={() => pickOrClear("clear")} className={`${BTN_QUIET} text-sm`}>
                Clear result
              </button>
            )}
          </div>
          {pickResult && !pending && (
            <p role="status" className={`text-sm leading-snug ${pickResult.ok ? "text-acid" : "text-gold"}`}>
              {pickResult.message}
            </p>
          )}
        </div>
      )}
      {published && <p className={`mt-2 ${HINT}`}>Published: these scores can&apos;t be changed unless you undo the publish.</p>}
    </li>
  );
}
