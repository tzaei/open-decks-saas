"use client";

import { useActionState, useState } from "react";

import { submitContact, type ContactResult } from "./actions";

const FIELD =
  "min-h-11 w-full rounded-lg border border-bone/20 bg-basement px-4 py-3 text-bone placeholder:text-bone-dim/60 focus:border-gold focus:outline-none";
const LABEL = "font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim";

export function ContactForm() {
  const [result, action, pending] = useActionState<ContactResult | null, FormData>(
    submitContact,
    null,
  );
  const [topic, setTopic] = useState("question");

  if (result?.ok) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-acid/30 bg-smoke px-6 py-14 text-center">
        <p className="label-mono text-acid">Sent</p>
        <p className="font-display text-2xl font-extrabold uppercase text-bone">
          We&apos;ve got it
        </p>
        <p className="max-w-prose leading-relaxed text-bone-dim">
          Replies come from the OPEN DECKS team by email, keep an eye on the
          address you gave, including the junk folder.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      {/* Honeypot: humans never see it, bots can't resist it. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Your name</span>
          <input name="name" className={FIELD} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Email, where we reply</span>
          <input name="email" type="email" required className={FIELD} />
        </label>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>What&apos;s it about?</span>
        <select
          name="topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          className={FIELD}
        >
          <option value="question">A question about OPEN DECKS</option>
          <option value="edit">I&apos;m a competitor, something on my page needs changing</option>
          <option value="other">Something else</option>
        </select>
      </label>

      {topic === "edit" && (
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Your DJ name</span>
          <input
            name="dj_name"
            placeholder="As it appears on the site"
            className={FIELD}
          />
        </label>
      )}

      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Message</span>
        <textarea
          name="body"
          rows={6}
          required
          placeholder={
            topic === "edit"
              ? "What needs changing, a photo, a bio line, a link?"
              : "What do you want to know?"
          }
          className={`${FIELD} resize-y leading-relaxed`}
        />
      </label>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-haze px-7 py-3.5 font-mono text-xs font-bold uppercase tracking-[0.2em] text-basement disabled:opacity-50"
        >
          {pending ? "Sending…" : "Send it"}
        </button>
        {result && !result.ok && (
          <p
            role="alert"
            className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-bone"
          >
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}
