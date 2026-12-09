"use client";

import { useActionState } from "react";

import { callTheCut, type NightResult } from "./actions";

/**
 * "Call the cut". When DJs are still level across the line after every
 * tie-break, it lists them with a tick box each: the admin picks who goes
 * through, and the cut only goes ahead with exactly that many picked.
 */
export function CutForm({
  eventId,
  tie,
}: {
  eventId: string;
  tie: { tied: { djId: string; stageName: string }[]; places: number } | null;
}) {
  const [result, run, pending] = useActionState<NightResult, FormData>(callTheCut, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (tie) {
          const picked = new FormData(e.currentTarget).getAll("tie_pick").length;
          if (picked !== tie.places) {
            e.preventDefault();
            window.alert(`Tick exactly ${tie.places} of the tied DJs.`);
            return;
          }
        }
        const msg = tie
          ? "Call the cut with your tie decision? Scores lock until you clear the call. Nothing is public until you publish."
          : "Call the cut? Scores lock until you clear the call. Nothing is public until you publish.";
        if (!window.confirm(msg)) e.preventDefault();
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="event_id" value={eventId} />
      {tie && (
        <fieldset className="rounded-lg border border-gold/40 bg-gold/[0.06] p-3">
          <legend className="px-1 text-sm font-semibold text-gold">
            Your call: tick {tie.places} to go through
          </legend>
          <ul className="flex flex-col">
            {tie.tied.map((t) => (
              <li key={t.djId}>
                <label className="flex min-h-11 items-center gap-3 text-bone">
                  <input type="checkbox" name="tie_pick" value={t.djId} className="h-5 w-5" />
                  {t.stageName}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 items-center justify-center rounded-full bg-haze px-5 text-sm font-semibold text-basement transition-colors hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Calling…" : tie ? "Call the cut with these" : "Call the cut"}
      </button>
      {result && (
        <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
