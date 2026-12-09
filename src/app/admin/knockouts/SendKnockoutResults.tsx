"use client";

import { useActionState, useState } from "react";

import { PillSubmit } from "../SubmitButton";
import {
  sendKnockoutResultsNow,
  type SendKnockoutResultsOutcome,
} from "./results-actions";

/**
 * The one irreversible control on this page.
 *
 * Thirty people are told how their night ended, and two of the four letters
 * say the run is over. There is no unsending that. So it asks once, with an
 * explicit arming step rather than a browser confirm, which is the dialog
 * everybody clicks through, and afterwards it reports what happened per person
 * rather than a count. "28 sent, 2 skipped" with no names is not an answer to
 * "did Goza get theirs".
 */
export function SendKnockoutResults({
  night,
  label,
  waiting,
  blocked,
}: {
  night: 1 | 2;
  label: string;
  /** How many would go if pressed right now. */
  waiting: number;
  /** Why it can't send yet, if it can't. */
  blocked: string | null;
}) {
  const [armed, setArmed] = useState(false);
  const [result, action] = useActionState<SendKnockoutResultsOutcome | null, FormData>(
    sendKnockoutResultsNow,
    null,
  );

  if (blocked) {
    return (
      <p className="text-sm text-gold font-medium">
        {blocked}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {waiting === 0 ? (
        <p className="text-sm text-bone-dim font-medium">
          Everyone with an address has had this letter.
        </p>
      ) : !armed ? (
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setArmed(true)}
            className="rounded-full border border-acid/45 px-5 py-2.5 text-sm text-acid transition-colors hover:bg-acid/10 font-medium"
          >
            Send {waiting} {label} letter{waiting === 1 ? "" : "s"}
          </button>
          <span className="text-sm text-bone-dim">
            Read one of each kind first. Nothing here can be taken back.
          </span>
        </div>
      ) : (
        <form action={action} className="flex flex-wrap items-center gap-4">
          <input type="hidden" name="night" value={night} />
          <PillSubmit className="rounded-full border border-haze bg-haze/10 px-5 py-2.5 text-sm text-haze font-medium">
            {`Yes, send to ${waiting}`}
          </PillSubmit>
          <button
            type="button"
            onClick={() => setArmed(false)}
            className="text-sm text-bone-dim hover:text-bone font-medium"
          >
            Cancel
          </button>
          <span className="text-sm text-bone-dim">
            Anyone who already had theirs is skipped.
          </span>
        </form>
      )}

      {result && (
        <div role="status" className="space-y-1.5 border-t border-bone/10 pt-4 text-sm">
          {result.error ? (
            <p className="text-gold text-sm font-medium">
              {result.error}
            </p>
          ) : (
            <p
              className={`text-sm font-medium ${
                result.ok ? "text-acid" : "text-gold"
              }`}
            >
              {result.sent} sent
            </p>
          )}
          {result.failed.length > 0 && (
            <p className="text-gold">
              Did not go, press again to retry these: {result.failed.join(", ")}
            </p>
          )}
          {result.skipped.length > 0 && (
            <p className="text-bone-dim">Skipped: {result.skipped.join(", ")}</p>
          )}
        </div>
      )}
    </div>
  );
}
