"use client";

import { useActionState } from "react";

import { saveVoteWindow, type NightResult } from "./actions";

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze disabled:opacity-50";

/**
 * A scored night's voting window, in Denver time. Lives on the Voting page's
 * timeline, with every other window of the season. Saving it also sets the
 * public voting window of the DJs on that night's line-up, so it asks first;
 * with no line-up yet only the night's window is saved, and each DJ gets it
 * when added to the line-up in Run the night.
 */
export function VoteWindowForm({
  eventId,
  nightLabel,
  opens,
  closes,
  lineup,
  disabled,
}: {
  eventId: string;
  nightLabel: string;
  /** Denver datetime-local values ("2026-11-06T12:00"). */
  opens: string;
  closes: string;
  /** How many DJs are on the night's line-up: the ones whose public window a save sets. */
  lineup: number;
  disabled?: boolean;
}) {
  const [result, run, pending] = useActionState<NightResult, FormData>(saveVoteWindow, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        const ok = window.confirm(
          lineup > 0
            ? `Save this voting window for ${nightLabel}? It also becomes the public voting window of the ${lineup} DJ${
                lineup === 1 ? "" : "s"
              } on its line-up, replacing whatever window they had.`
            : `Save this voting window for ${nightLabel}? Nobody is on its line-up yet, so no DJ changes now: each one gets this window when they're added to the line-up in Run the night.`,
        );
        if (!ok) e.preventDefault();
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      <input type="hidden" name="event_id" value={eventId} />
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className="text-sm text-bone-dim font-medium">Voting opens (Denver)</span>
        <input type="datetime-local" name="opens" required defaultValue={opens} disabled={disabled} className={input} />
      </label>
      <label className="flex min-w-0 flex-col gap-1.5">
        <span className="text-sm text-bone-dim font-medium">Voting closes (Denver)</span>
        <input type="datetime-local" name="closes" required defaultValue={closes} disabled={disabled} className={input} />
      </label>
      {!disabled && (
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-11 items-center justify-center self-start rounded-full border border-bone/25 px-5 text-sm font-semibold text-bone transition-colors hover:border-bone disabled:opacity-50"
          >
            {pending ? "Saving…" : lineup > 0 ? `Save for the night and its ${lineup} DJs` : "Save for the night"}
          </button>
          {result && (
            <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
              {result.message}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
