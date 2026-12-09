"use client";

import { useActionState } from "react";

import type { AutoResult } from "./auto-actions";
import { BTN_PLAIN } from "./ui";

/** "Send the last call [2] hours before voting closes." Owner only. */
export function FinalHoursForm({
  action,
  hours,
  min,
  max,
}: {
  action: (prev: AutoResult, form: FormData) => Promise<AutoResult>;
  hours: number;
  min: number;
  max: number;
}) {
  const [result, run, pending] = useActionState(action, null);
  return (
    <form action={run} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-base text-bone">
        <label htmlFor="final-hours">Send the last call</label>
        <select
          id="final-hours"
          name="hours"
          defaultValue={String(hours)}
          className="min-h-12 rounded-xl border border-bone/25 bg-basement px-3 text-base text-bone"
        >
          {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? "hour" : "hours"}
            </option>
          ))}
        </select>
        <span>before voting closes.</span>
        <button type="submit" disabled={pending} className={BTN_PLAIN}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {result && (
        <p role="status" className={`text-[0.9375rem] leading-snug ${result.ok ? "text-bone" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
