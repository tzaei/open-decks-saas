"use client";

import { useRef, useState, useTransition } from "react";

import { saveScore } from "./actions";

/**
 * One judge's box. Saved when you leave it, so scores go in one at a time as
 * they're called out. Blank is "not scored", never zero.
 */
export function ScoreInput({
  eventId,
  djId,
  field,
  label,
  max,
  initial,
  disabled,
}: {
  eventId: string;
  djId: string;
  field: string;
  label: string;
  max: number;
  initial: number | null;
  disabled?: boolean;
}) {
  const [initialText] = useState(initial === null ? "" : String(initial));
  const saved = useRef(initialText);
  const [state, setState] = useState<{ kind: "idle" | "saving" | "ok" | "error"; text?: string }>({ kind: "idle" });
  const [, startTransition] = useTransition();

  function commit(value: string) {
    const v = value.trim();
    if (v === saved.current) return;
    setState({ kind: "saving" });
    const form = new FormData();
    form.set("event_id", eventId);
    form.set("dj_id", djId);
    form.set("field", field);
    form.set("value", v);
    startTransition(async () => {
      // A dropped connection (bar wifi) throws instead of answering. Say so
      // on the box, so a score that never saved can't look like it did.
      try {
        const r = await saveScore(null, form);
        if (r?.ok) {
          saved.current = v;
          setState({ kind: "ok" });
        } else {
          setState({ kind: "error", text: r?.message ?? "Not saved" });
        }
      } catch (e) {
        setState({
          kind: "error",
          text: `Not saved: ${e instanceof Error && e.message ? e.message : "no connection"}. Tap the box and try again.`,
        });
      }
    });
  }

  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-sm text-bone-dim font-medium">
        {label} <span className="normal-case">/ {max}</span>
      </span>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        defaultValue={initialText}
        disabled={disabled}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        aria-invalid={state.kind === "error"}
        className={`min-h-12 w-full rounded-lg border bg-basement px-2 text-center text-lg text-bone outline-none focus:border-haze disabled:opacity-50 ${
          state.kind === "error" ? "border-gold" : "border-bone/15"
        }`}
      />
      <span
        role="status"
        className={`min-h-4 leading-tight ${state.kind === "error" ? "text-sm text-gold" : "text-sm text-bone-dim"}`}
      >
        {state.kind === "saving" ? "Saving…" : state.kind === "ok" ? "Saved" : state.kind === "error" ? state.text : ""}
      </span>
    </label>
  );
}
