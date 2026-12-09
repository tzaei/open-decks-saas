"use client";

import { useActionState } from "react";

import { setAutoSwitch } from "./auto-actions";

/**
 * On / Off for one automatic email. Owner only. Turning one off asks first,
 * because no DJ gets it until someone turns it back on.
 */
export function AutoSwitch({
  which,
  name,
  on,
  who = "DJ",
}: {
  which: string;
  name: string;
  on: boolean;
  /** Who stops getting it: "DJ", or "voter" for the voter reminder. */
  who?: string;
}) {
  const [result, run, pending] = useActionState(setAutoSwitch, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (on && !window.confirm(`Turn off “${name}”? No ${who} gets it until it's back on.`)) e.preventDefault();
      }}
      className="flex shrink-0 flex-col items-end gap-1"
    >
      <input type="hidden" name="which" value={which} />
      <input type="hidden" name="on" value={on ? "no" : "yes"} />
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        aria-label={`${name}: ${on ? "on" : "off"}`}
        disabled={pending}
        className="inline-flex min-h-12 items-center gap-2.5 rounded-full px-1 text-[0.9375rem] text-bone disabled:opacity-50"
      >
        <span className="w-7 text-right">{pending ? "…" : on ? "On" : "Off"}</span>
        <span
          aria-hidden="true"
          className={`relative inline-block h-7 w-12 rounded-full border transition-colors ${
            on ? "border-acid/60 bg-acid/80" : "border-bone/30 bg-basement"
          }`}
        >
          <span
            className={`absolute top-0.5 h-[1.375rem] w-[1.375rem] rounded-full transition-all ${
              on ? "left-[1.4rem] bg-basement" : "left-0.5 bg-bone-dim"
            }`}
          />
        </span>
      </button>
      {result && !result.ok && <p className="max-w-40 text-right text-[0.9375rem] text-gold">{result.message}</p>}
    </form>
  );
}
