"use client";

import { useActionState } from "react";

import { updateCopy } from "../actions";
import { ActionResultNote, SubmitButton } from "../SubmitButton";

/**
 * Changing the words of an automatic email, right where that email is listed.
 *
 * Only the fields the Season 2 email actually uses are passed in. The
 * Season 1 sign-up letter had a dozen editable lines; the Season 2 receipt is
 * the approved design and takes only its subject from here, so offering the
 * other boxes would be offering edits that change nothing.
 */

export type EditableField = {
  key: string;
  label: string;
  value: string;
  current: string;
  edited: boolean;
  multiline?: boolean;
  hint?: string;
};

export type EditableEmail = {
  /** "Sign-up email" — the group name from the copy store. */
  group: string;
  /** What it is and when it fires, in a sentence. */
  when: string;
  fields: EditableField[];
};

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base text-bone outline-none focus:border-haze";

export function AutomaticEditor({ fields }: { fields: EditableField[] }) {
  const [result, action] = useActionState(updateCopy, null);
  if (fields.length === 0) return null;

  return (
    <form action={action} className="flex flex-col gap-4">
      {fields.map((field) => (
        <label key={field.key} className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-bone">
            {field.label}
            {field.edited && (
              <span className="rounded-full bg-haze/15 px-2 py-0.5 text-sm font-normal text-haze">changed</span>
            )}
          </span>
          {field.multiline ? (
            <textarea
              name={`copy:${field.key}`}
              defaultValue={field.current}
              rows={3}
              className={`${input} leading-relaxed`}
            />
          ) : (
            <input type="text" name={`copy:${field.key}`} defaultValue={field.current} className={input} />
          )}
          {field.hint && <span className="text-sm leading-relaxed text-bone-dim">{field.hint}</span>}
        </label>
      ))}
      <p className="text-sm leading-relaxed text-bone-dim">
        Applies to the next one that goes out. Clear the box to put the original wording back.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
        <ActionResultNote result={result} />
      </div>
    </form>
  );
}
