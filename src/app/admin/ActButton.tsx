"use client";

import { useActionState } from "react";

import { BTN_DANGER, BTN_PLAIN, BTN_PRIMARY, BTN_QUIET } from "./ui";

export type ActResult = { ok: boolean; message: string } | null;

const TONES = {
  primary: BTN_PRIMARY,
  plain: BTN_PLAIN,
  danger: BTN_DANGER,
  quiet: BTN_QUIET,
} as const;

/**
 * One button that runs one server action and says what happened.
 *
 * Fields ride along as hidden inputs. `confirm` asks first, for anything that
 * changes what the public sees or can't be undone in one press. Every size is
 * at least 44px tall, so it can be hit on a phone in a dark room.
 */
export function ActButton({
  action,
  fields,
  label,
  pendingLabel = "…",
  confirm,
  tone = "plain",
  small = false,
  big = false,
}: {
  action: (prev: ActResult, form: FormData) => Promise<ActResult>;
  fields: Record<string, string>;
  label: string;
  pendingLabel?: string;
  confirm?: string;
  tone?: keyof typeof TONES;
  small?: boolean;
  /** A main action on a phone in a dark room: 48px tall, larger text. */
  big?: boolean;
}) {
  const [result, run, pending] = useActionState(action, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="flex flex-col gap-1.5"
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button
        type="submit"
        disabled={pending}
        className={`${TONES[tone]} ${small ? "!px-3.5" : ""} ${big ? "!min-h-12 w-full !text-base" : ""}`}
      >
        {pending ? pendingLabel : label}
      </button>
      {result && (
        <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
