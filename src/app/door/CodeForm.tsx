"use client";

import { useActionState } from "react";

import { claimDoorCode, type ClaimResult } from "./actions";

/** "Set up this iPad": type the code from the manager's screen. */
export function CodeForm({ initial = "" }: { initial?: string }) {
  const [result, claim, pending] = useActionState<ClaimResult, FormData>(claimDoorCode, null);
  return (
    <form action={claim} className="flex flex-col gap-3">
      <label className="flex flex-col gap-2">
        <span className="text-base font-semibold text-bone">Setup code</span>
        <input
          name="code"
          required
          autoFocus={!initial}
          defaultValue={initial}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={12}
          placeholder="K7QM-4TZP"
          className="min-h-16 rounded-xl border-2 border-bone/25 bg-basement px-4 text-center font-mono text-3xl font-bold uppercase tracking-[0.12em] text-bone outline-none focus:border-haze"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="min-h-14 rounded-xl bg-haze px-5 text-lg font-bold text-basement disabled:opacity-50"
      >
        {pending ? "Checking…" : "Set up"}
      </button>
      {result && (
        <p role="alert" className="rounded-lg border border-gold/50 bg-gold/[0.08] px-3 py-2 text-base text-gold">
          {result.message}
        </p>
      )}
    </form>
  );
}
