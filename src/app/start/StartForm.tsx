"use client";

import { useActionState, useState } from "react";

import { Turnstile } from "@/components/Turnstile";
import { MIN_PASSWORD } from "@/lib/venue-signup";
import { startVenue, type StartResult } from "./actions";

const FIELD =
  "min-h-11 w-full rounded-lg border border-bone/20 bg-basement px-4 py-3 text-base text-bone placeholder:text-bone-dim/60 focus:border-gold focus:outline-none";
const LABEL = "text-sm font-semibold text-bone";

export function StartForm({ siteKey }: { siteKey?: string }) {
  const [result, action, pending] = useActionState<StartResult | null, FormData>(startVenue, null);
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  if (result?.ok) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-acid/30 bg-smoke px-6 py-10">
        <p className="text-sm font-semibold text-acid">You&apos;re set up</p>
        <p className="text-2xl font-extrabold text-bone">{result.venueName} is ready</p>
        <p className="leading-relaxed text-bone-dim">
          {result.trialEnds ? <>It&apos;s free until {result.trialEnds}. </> : null}
          Sign in to set up your first season: your look, your nights and sign-ups.
          {result.existingAccount ? " Use the password you already have." : ""} The first time,
          you&apos;ll set up a two-step code on your phone.
        </p>
        <a
          href={result.signInUrl}
          className="inline-flex min-h-12 w-fit items-center rounded-full bg-haze px-8 text-base font-bold text-basement hover:opacity-90"
        >
          Sign in to {result.venueName}
        </a>
      </div>
    );
  }

  return (
    <form
      action={(fd) => {
        if (token) fd.set("cf-turnstile-response", token);
        setResetKey((k) => k + 1);
        return action(fd);
      }}
      className="flex flex-col gap-5"
    >
      {/* Honeypot: people never see it. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />

      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Your venue&apos;s name</span>
        <input id="venue_name" name="venue_name" required maxLength={80} autoComplete="organization" className={FIELD} placeholder="The Blue Room" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Your email</span>
        <input id="email" name="email" type="email" required autoComplete="email" className={FIELD} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Choose a password</span>
        <input
          id="password"
          name="password"
          type="password"
          required
          minLength={MIN_PASSWORD}
          autoComplete="new-password"
          className={FIELD}
        />
        <span className="text-sm text-bone-dim">At least {MIN_PASSWORD} characters.</span>
      </label>

      <Turnstile siteKey={siteKey} onToken={setToken} resetKey={resetKey} />

      {result && !result.ok && (
        <p role="alert" className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-bone">
          {result.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-12 w-fit items-center rounded-full bg-haze px-8 text-base font-bold text-basement hover:opacity-90 disabled:opacity-60"
      >
        {pending ? "Setting up…" : "Start your free week"}
      </button>
      <p className="text-sm text-bone-dim">No card needed. Pay only if you keep it after the first week.</p>
    </form>
  );
}
