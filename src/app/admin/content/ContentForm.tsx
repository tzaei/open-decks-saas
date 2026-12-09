"use client";

import { useActionState } from "react";

import { updateCopy } from "../actions";
import { ActionResultNote, SubmitButton } from "../SubmitButton";

/**
 * The wrapper that lets the copy editor confirm itself.
 *
 * The fields are rendered on the server (there are fifty-three of them and
 * they never change shape), so only the form element and its footer need to be
 * a client component.
 */
export function ContentForm({ children }: { children: React.ReactNode }) {
  const [result, action] = useActionState(updateCopy, null);

  return (
    // The bottom padding lets the last field scroll clear of the save bar,
    // and each field keeps a matching scroll margin, so the bar never sits
    // over the box being typed in.
    <form action={action} className="flex flex-col gap-4 pb-2">
      {children}

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-center gap-4 rounded-xl border border-bone/15 bg-basement/95 px-3 py-2 shadow-[0_-12px_24px_-12px_rgba(0,0,0,0.9)] backdrop-blur">
        <SubmitButton pendingLabel="Saving…" className="px-10">
          Save all changes
        </SubmitButton>
        <ActionResultNote result={result} />
      </div>
    </form>
  );
}
