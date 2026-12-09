"use client";

import { useActionState, useState } from "react";

import { publishAllMatches, type MatchResult } from "./actions";

/**
 * Every finished match onto the public bracket at once.
 *
 * The end-of-night control. Managers publish match by match while the room is
 * running, but at two in the morning nobody wants to press sixteen buttons, so
 * this does the lot in one.
 *
 * It arms first. Everything else on this page is private to the booth and
 * reversible in a press; this is the one control that puts results in front of
 * a few hundred people, and it should cost one more deliberate tap than saving
 * a score does.
 *
 * Appears at the top and the bottom of the sheet, because on a night with
 * sixteen match cards the end of the list is a long way from the start and
 * whichever end you finish at should have the button.
 */
export function PublishAll({
  eventId,
  waiting,
  live,
}: {
  eventId: string;
  /** Matches with something entered that are not on the site yet. */
  waiting: number;
  /** Competitors already showing publicly. */
  live: number;
}) {
  const [armed, setArmed] = useState(false);
  const [result, action] = useActionState<MatchResult, FormData>(
    /*
     * The confirm step closes after the action has run, never before.
     *
     * It used to close in the submit button's own click handler, which
     * re-rendered the form out of the page before the browser got to submit
     * it, so pressing "Yes" did nothing at all and said nothing either.
     */
    async (prev: MatchResult, form: FormData) => {
      const outcome = await publishAllMatches(prev, form);
      setArmed(false);
      return outcome;
    },
    null,
  );

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-acid/30 bg-acid/[0.05] px-4 py-3">
      {!armed ? (
        <button
          type="button"
          onClick={() => setArmed(true)}
          disabled={waiting === 0}
          className="min-h-11 rounded-full border border-acid px-5 text-sm font-semibold text-acid transition-colors hover:bg-acid hover:text-basement disabled:opacity-35"
        >
          Submit all to live site
        </button>
      ) : (
        <form action={action} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="event_id" value={eventId} />
          <button
            type="submit"
                        className="min-h-11 rounded-full border border-acid bg-acid px-5 text-sm font-semibold text-basement"
          >
            Yes, publish {waiting}
          </button>
          <button
            type="button"
            onClick={() => setArmed(false)}
            className="text-sm text-bone-dim hover:text-bone font-medium"
          >
            Cancel
          </button>
        </form>
      )}

      <span className="text-sm text-bone-dim font-medium">
        {waiting > 0
          ? `${waiting} scored, waiting to go live`
          : live > 0
            ? "Everything scored is already live"
            : "Nothing entered yet"}
      </span>

      {result && (
        <span
          className={`text-sm font-medium ${
            result.ok ? "text-acid" : "text-haze"
          }`}
        >
          {result.message}
        </span>
      )}
    </div>
  );
}
