"use client";

import { useActionState } from "react";

import type { SetupResult } from "./challenger-actions";

/**
 * One number and a Save button: "How many go through: [12] Save". Big enough
 * to tap on a phone; the keyboard opens on numbers.
 */
export function CountForm({
  action,
  fields = {},
  value,
  label,
  suffix,
  disabled = false,
}: {
  action: (prev: SetupResult, form: FormData) => Promise<SetupResult>;
  fields?: Record<string, string>;
  value: number | null;
  label: string;
  /** Words after the box: "go through". */
  suffix?: string;
  disabled?: boolean;
}) {
  const [result, save, pending] = useActionState<SetupResult, FormData>(action, null);
  return (
    <form action={save} className="flex flex-col gap-1.5">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="flex flex-wrap items-center gap-2 text-[0.9375rem] text-bone">
        <span>{label}</span>
        <input
          name="count"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          defaultValue={value ?? ""}
          disabled={disabled || pending}
          aria-label={label}
          className="min-h-11 w-20 rounded-lg border border-bone/20 bg-basement px-3 text-center text-lg text-bone focus:border-haze focus:outline-none disabled:opacity-50"
        />
        {suffix && <span className="text-bone-dim">{suffix}</span>}
        {!disabled && (
          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-4 text-[0.9375rem] font-medium text-bone hover:border-bone disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        )}
      </label>
      {result && (
        <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
