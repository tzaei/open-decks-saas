"use client";

import { useActionState } from "react";

import { submitContact, type ContactResult } from "../contact/actions";

const FIELD =
  "min-h-12 w-full rounded-lg border border-bone/20 bg-basement px-4 py-3 text-bone placeholder:text-bone-dim/60 focus:border-amber focus:outline-none";
const LABEL = "text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-bone-dim";

/**
 * A venue asking about OPEN DECKS. Goes into the same contact box as every
 * other message (Admin → Inbox), tagged "venue" so it stands out.
 */
export function VenueForm() {
  const [result, action, pending] = useActionState<ContactResult | null, FormData>(submitContact, null);

  if (result?.ok) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber/40 bg-smoke px-6 py-14 text-center">
        <p className="label-mono text-amber">Sent</p>
        <p className="text-3xl font-extrabold uppercase [font-stretch:72%]">Thanks, we&apos;ll be in touch</p>
        <p className="max-w-prose leading-relaxed text-bone-dim">
          We reply by email, usually within two working days.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="topic" value="venue" />
      {/* Honeypot: people never see it, bots fill it. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Your name</span>
          <input name="name" autoComplete="name" required className={FIELD} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Email</span>
          <input name="email" type="email" autoComplete="email" required className={FIELD} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Venue</span>
          <input name="venue" autoComplete="organization" required className={FIELD} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>City</span>
          <input name="city" autoComplete="address-level2" className={FIELD} />
        </label>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Anything we should know?</span>
        <textarea
          name="body"
          rows={4}
          placeholder="Your room, the night you're thinking of, when you'd want to start."
          className={FIELD}
        />
      </label>

      {result && !result.ok && (
        <p role="alert" className="text-sm font-semibold text-haze">
          {result.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="neon-button inline-flex min-h-14 items-center justify-center self-start rounded-full bg-transparent px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%] disabled:opacity-60"
      >
        {pending ? "Sending…" : "Talk to us"}
      </button>
    </form>
  );
}
