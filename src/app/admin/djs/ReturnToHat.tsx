"use client";

import { useActionState } from "react";

import { returnToHat, type ReturnResult } from "./return-to-hat";
import { ActionResultNote, SubmitButton } from "../SubmitButton";

/**
 * The control for undoing a draw.
 *
 * Opened from the status menu on the roster row, and it asks for a reason
 * before it will do anything. This removes votes and takes somebody off a
 * published board — the sort of thing that should take a deliberate second
 * step, and that whoever reads the log next month should find explained rather
 * than inferred.
 *
 * Its own visibility belongs to the row, not to it: the row is what opened it,
 * so the row is what closes it. A second collapsed state in here would mean
 * choosing "Back in the hat" from the menu showed you a button that says "back
 * in the hat", which is a step that does nothing.
 */
export function ReturnToHat({
  djId,
  stageName,
  voteCount,
  onCancel,
  returnTo,
}: {
  djId: string;
  stageName: string;
  /** Shown before the button is pressed, so the cost is visible up front. */
  voteCount: number;
  onCancel: () => void;
  /** Page to land on afterwards, with the result shown there. */
  returnTo?: string;
}) {
  const [result, action] = useActionState<ReturnResult | null, FormData>(
    returnToHat,
    null,
  );

  if (result?.ok) {
    return (
      <p className="rounded-lg border border-acid/45 bg-acid/[0.08] px-4 py-2.5 text-sm text-acid">
        ✓ {result.message}
      </p>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded-lg border border-gold/35 bg-gold/[0.05] p-4">
      <input type="hidden" name="dj_id" value={djId} />
      {returnTo && <input type="hidden" name="return_to" value={returnTo} />}

      <p className="text-sm leading-relaxed text-bone">
        This takes <strong className="font-semibold">{stageName}</strong> off
        the board and puts their entry back in the hat, so they can be drawn on
        a later night.
      </p>

      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed text-bone-dim">
        <li>
          {voteCount > 0 ? (
            <>
              Their{" "}
              <strong className="font-semibold text-gold">
                {voteCount} {voteCount === 1 ? "vote" : "votes"}
              </strong>{" "}
              are removed. Carrying them into a new week would be a head start
              over everyone drawn alongside them.
            </>
          ) : (
            "They have no votes to remove."
          )}
        </li>
        <li>
          Their profile, photo and links are kept, so being drawn again restores
          the page they already have.
        </li>
        <li>Their signed agreement stays exactly as it is. They do not sign again.</li>
      </ul>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm text-bone-dim font-medium">
          Why
        </span>
        <input
          name="reason"
          required
          minLength={3}
          maxLength={200}
          placeholder="Gear failure and a family emergency, agreed a re-draw"
          className="min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base text-bone outline-none focus:border-haze"
        />
      </label>

      {result && !result.ok && (
        <p className="rounded-lg border border-gold/50 bg-gold/[0.08] px-3 py-2 text-sm text-gold">
          {result.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Returning…">Put back in the hat</SubmitButton>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-4 text-sm text-bone-dim hover:text-bone font-medium"
        >
          Cancel
        </button>
        <ActionResultNote result={null} />
      </div>
    </form>
  );
}
