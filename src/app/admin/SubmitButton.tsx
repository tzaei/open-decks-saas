"use client";

import { useFormStatus } from "react-dom";

import { BTN_PLAIN, BTN_PRIMARY, BTN_QUIET } from "./ui";

/**
 * A submit button that admits it is working.
 *
 * Server actions post in the background and re-render in place, so a form that
 * saved perfectly looks identical to a form that did nothing. Staff read that
 * as a broken button and click it again. This gives every admin form the same
 * two things: the button says it is saving, and it can't be double-fired while
 * it is.
 */
export function SubmitButton({
  children = "Save",
  pendingLabel,
  tone = "primary",
  className = "",
}: {
  children?: string;
  pendingLabel?: string;
  tone?: "primary" | "quiet";
  className?: string;
}) {
  const { pending } = useFormStatus();
  const look = tone === "primary" ? BTN_PRIMARY : BTN_PLAIN;

  return (
    <button type="submit" disabled={pending} className={`${look} ${className}`}>
      {pending ? (pendingLabel ?? `${children}…`) : children}
    </button>
  );
}

/** A compact inline action — remove, flag, unflag — inside a log row. */
export function InlineSubmit({
  children,
  pendingLabel,
  tone = "quiet",
}: {
  children: string;
  pendingLabel?: string;
  tone?: "quiet" | "warn";
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`${BTN_QUIET} ${tone === "warn" ? "!text-gold" : ""}`}
    >
      {pending ? (pendingLabel ?? "…") : children}
    </button>
  );
}

/** A pill-shaped action inside a list row. */
export function PillSubmit({
  children,
  full = true,
  /** Replaces the pill styling outright, for rows that use square controls. */
  className,
}: {
  children: string;
  full?: boolean;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={
        className
          ? `${className} disabled:opacity-50`
          : `${BTN_PLAIN} ${full ? "w-full !px-3" : "!px-4"}`
      }
    >
      {pending ? "…" : children}
    </button>
  );
}

/**
 * The outcome of the last save, shown next to the button.
 *
 * Confirmation matters more here than in most apps: several of these forms
 * change what the public sees, and "did that take?" is otherwise unanswerable
 * without opening the site in another tab.
 */
export function ActionResultNote({
  result,
}: {
  result: { ok: boolean; message: string } | null;
}) {
  if (!result) return null;
  return (
    <p
      role="status"
      className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}
    >
      {result.message}
    </p>
  );
}
