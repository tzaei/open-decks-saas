"use client";

import { useOptimistic, useState, useTransition } from "react";

import { MAX_JUDGES, MIN_JUDGES } from "@/lib/s2-challengers";

import { BTN_QUIET } from "../ui";
import { setKnockoutJudges, type BattleResult } from "./challenger-actions";

/**
 * "Judges tonight": how many judges score this Knockout night, one button per number:
 * each battle card gets one box per judge for each DJ. Locked once the
 * night is published. `scored` is how many battles already have scores
 * saved: changing the count then asks first.
 */
export function JudgesStepper({
  eventId,
  judges,
  published,
  scored,
}: {
  eventId: string;
  judges: number;
  published: boolean;
  scored: number;
}) {
  const [shown, setShown] = useOptimistic(judges);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<BattleResult>(null);
  const [open, setOpen] = useState(false);

  function change(to: number) {
    if (to < MIN_JUDGES || to > MAX_JUDGES || to === judges) return;
    if (
      scored > 0 &&
      !window.confirm(
        `${scored} battle${scored === 1 ? " has" : "s have"} scores saved for ${judges} judge${judges === 1 ? "" : "s"}. Change to ${to}? You'll need to check those scores and save them again.`,
      )
    )
      return;
    const form = new FormData();
    form.set("event_id", eventId);
    form.set("judges", String(to));
    startTransition(async () => {
      setShown(to);
      let r: BattleResult;
      try {
        r = await setKnockoutJudges(null, form);
      } catch {
        r = { ok: false, message: "That didn't save. Check the signal and tap again." };
      }
      setResult(r);
      if (r?.ok) setOpen(false);
    });
  }

  const counts = Array.from({ length: MAX_JUDGES - MIN_JUDGES + 1 }, (_, i) => MIN_JUDGES + i);
  // Set and in use (or published): one line with a Change button. Otherwise the numbers, ready to tap.
  const settled = published || scored > 0;
  const showPicker = !published && (open || !settled);
  const label = `${shown} judge${shown === 1 ? "" : "s"}`;
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
        <span id={`judges-${eventId}`} className="text-[0.9375rem] font-semibold text-bone">
          Judges tonight
        </span>
        {showPicker ? (
          <div
            role="radiogroup"
            aria-labelledby={`judges-${eventId}`}
            className="inline-flex flex-wrap justify-center gap-1 rounded-xl bg-bone/[0.06] p-1"
          >
            {counts.map((n) => {
              const on = shown === n;
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`${n} judge${n === 1 ? "" : "s"}`}
                  disabled={pending}
                  onClick={() => change(n)}
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-lg text-lg font-bold tabular-nums transition-colors disabled:cursor-not-allowed ${
                    on ? "bg-haze text-basement" : "text-bone hover:bg-bone/10"
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <span className="rounded-full bg-haze/15 px-3 py-1 text-[0.9375rem] font-bold text-haze">{label}</span>
            {!published && (
              <button type="button" onClick={() => setOpen(true)} className={`${BTN_QUIET} text-sm`}>
                Change
              </button>
            )}
          </>
        )}
        {pending && <span className="text-sm text-bone-dim">Saving…</span>}
      </div>
      {showPicker && !settled && (
        <p className="text-sm text-bone-dim">Tap how many judges are scoring. Each battle gets a score box for every judge.</p>
      )}
      {result && !pending && (
        <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
