"use client";

import { useActionState } from "react";

import { moveToNight, type ReturnResult } from "./return-to-hat";

/** A night offered in the move panel, ready to show. */
export type MoveChoice = { id: string; label: string; voting: string; votingOpen: boolean };

/**
 * Moving a drawn DJ to another Open Decks night: a guaranteed second shot,
 * for when someone played but couldn't compete properly (they didn't know
 * about voting, life got in the way). The cost is spelled out before anything
 * is pressed: their old votes are cleared, so the new night is a fair start.
 */
export function MoveToNight({
  djId,
  stageName,
  voteCount,
  nights,
  onCancel,
}: {
  djId: string;
  stageName: string;
  voteCount: number;
  nights: MoveChoice[];
  onCancel: () => void;
}) {
  const [result, action, pending] = useActionState<ReturnResult | null, FormData>(moveToNight, null);

  if (result?.ok) {
    return <p className="rounded-lg border border-acid/45 bg-acid/[0.08] px-4 py-2.5 text-sm text-acid">✓ {result.message}</p>;
  }

  if (!nights.length) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-gold/35 bg-gold/[0.05] p-4 text-sm text-bone">
        <p>There&apos;s no later Open Decks night on the Calendar to move {stageName} to. Add one in Calendar first.</p>
        <button type="button" onClick={onCancel} className="self-start text-bone-dim underline underline-offset-4">
          Close
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded-lg border border-haze/35 bg-haze/[0.05] p-4">
      <input type="hidden" name="dj_id" value={djId} />
      <p className="text-sm leading-relaxed text-bone">
        Gives <strong className="font-semibold">{stageName}</strong>{" "}a guaranteed spot on another Open Decks night, with
        that night&apos;s DJs and voting. For someone who played but couldn&apos;t compete properly.
      </p>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold text-bone">Move to</legend>
        {nights.map((n, i) => (
          <label key={n.id} className="flex items-start gap-2.5 rounded-lg border border-bone/15 bg-basement/40 px-3 py-2.5 text-sm">
            <input type="radio" name="event_id" value={n.id} defaultChecked={i === 0} required className="mt-0.5 h-4 w-4 accent-[var(--color-haze)]" />
            <span>
              <span className="block font-semibold text-bone">{n.label}</span>
              <span className="block text-bone-dim">{n.voting}</span>
              {n.votingOpen && <span className="block font-semibold text-gold">Voting is already open: they&apos;d get less time.</span>}
            </span>
          </label>
        ))}
      </fieldset>

      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed text-bone-dim">
        <li>
          {voteCount > 0 ? (
            <>
              Their <strong className="font-semibold text-gold">{voteCount} {voteCount === 1 ? "vote" : "votes"}</strong> from
              before are cleared, so the new night is a fair start.
            </>
          ) : (
            "They have no votes to clear."
          )}
        </li>
        <li>&ldquo;Voting is open&rdquo;, the daily reminders and &ldquo;Voting closed&rdquo; go again for the new night.</li>
        <li>Their profile, photo and signed agreement stay as they are.</li>
        <li>It doesn&apos;t email them about the move: reply to them so they know.</li>
      </ul>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-bone">Why (goes in the activity log)</span>
        <input
          name="reason"
          required
          minLength={3}
          placeholder="e.g. Didn't know about voting, giving a second shot"
          className="min-h-11 rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base text-bone outline-none focus:border-haze"
        />
      </label>

      {result && !result.ok && <p className="text-sm text-gold">{result.message}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-full bg-haze px-5 text-sm font-bold text-basement transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Moving…" : `Move ${stageName}`}
        </button>
        <button type="button" onClick={onCancel} className="min-h-11 rounded-full border border-bone/25 px-5 text-sm text-bone-dim hover:text-bone">
          Cancel
        </button>
      </div>
    </form>
  );
}
