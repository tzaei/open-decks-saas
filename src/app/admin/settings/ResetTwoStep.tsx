"use client";

import { useActionState } from "react";

import { resetTwoStep } from "./actions";

/** Owner-only: clear someone's authenticator app after a lost phone. */
export function ResetTwoStep({ email }: { email: string }) {
  const [result, run, pending] = useActionState(resetTwoStep, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (!window.confirm(`Reset two-step sign-in for ${email}? They'll set up their app again next time they sign in.`)) e.preventDefault();
      }}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="email" value={email} />
      <button type="submit" disabled={pending} className="text-xs font-semibold text-bone-dim underline underline-offset-4 disabled:opacity-50">
        {pending ? "Resetting…" : "Reset 2FA"}
      </button>
      {result && <span className={`text-xs ${result.ok ? "text-acid" : "text-gold"}`}>{result.message}</span>}
    </form>
  );
}
