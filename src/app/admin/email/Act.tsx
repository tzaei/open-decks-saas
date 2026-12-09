"use client";

import { useActionState } from "react";

import { BTN_PLAIN, BTN_PRIMARY, BTN_WARN } from "./ui";

export type ActResult = { ok: boolean; message: string } | null;

const LOOK = { primary: BTN_PRIMARY, plain: BTN_PLAIN, warn: BTN_WARN } as const;

/**
 * One button that runs one server action and says, in a sentence, what
 * happened. The Email pages' version of the admin ActButton, in sentence case
 * and body-size type. `confirm` asks first, for anything that stops an email
 * or can't be undone in one press.
 */
export function Act({
  action,
  fields,
  label,
  pendingLabel = "One moment…",
  confirm,
  tone = "plain",
  full = false,
}: {
  action: (prev: ActResult, form: FormData) => Promise<ActResult>;
  fields: Record<string, string>;
  label: string;
  pendingLabel?: string;
  confirm?: string;
  tone?: keyof typeof LOOK;
  /** Full width on a phone. */
  full?: boolean;
}) {
  const [result, run, pending] = useActionState(action, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className={`flex flex-col gap-2 ${full ? "w-full sm:w-auto sm:items-start sm:self-start" : "items-start self-start"}`}
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" disabled={pending} className={`${LOOK[tone]} ${full ? "w-full sm:w-auto" : ""}`}>        {pending ? pendingLabel : label}
      </button>
      {result && (
        <p role="status" className={`text-[0.9375rem] leading-snug ${result.ok ? "text-bone" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
