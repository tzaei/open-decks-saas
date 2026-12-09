"use client";

import { useActionState, useState } from "react";

import { setInboxForward } from "./actions";

/**
 * Forwarding settings: who gets each new contact-form message by email.
 *
 * One person at a time, picked from the admin accounts (or typed, for someone
 * who isn't one), or nobody. One, because a message sent to two people gets
 * answered twice. Shows who it is now in a sentence, and the picker opens
 * behind "Change", so the page doesn't read as a form to fill in every visit.
 */
export function ForwardForm({ current, admins }: { current: string | null; admins: string[] }) {
  const [result, save, pending] = useActionState(setInboxForward, null);
  const known = current === null || admins.includes(current);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string>(current === null ? "" : known ? current : "other");
  const [other, setOther] = useState(known ? "" : (current ?? ""));

  // After a save, the page reloads with the new setting; close the picker.
  const [seen, setSeen] = useState(result);
  if (result !== seen) {
    setSeen(result);
    if (result?.ok) setOpen(false);
  }

  const option = (value: string, label: string, line?: string) => (
    <label
      key={value || "off"}
      className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors ${
        pick === value ? "border-acid/60 bg-acid/[0.06]" : "border-bone/15 hover:border-bone/35"
      }`}
    >
      <input
        type="radio"
        name="pick"
        value={value}
        checked={pick === value}
        onChange={() => setPick(value)}
        className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-acid)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block break-all text-base font-semibold text-bone">{label}</span>
        {line && <span className="block text-sm leading-snug text-bone-dim">{line}</span>}
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-3">
      {current ? (
        <p className="text-base leading-relaxed text-bone">
          New messages go by email to{" "}
          <span className="rounded-full bg-acid px-2.5 py-0.5 font-semibold text-basement">{current}</span>
          . They answer from their email, and the message is logged here.
        </p>
      ) : (
        <p className="text-base leading-relaxed text-bone">
          Forwarding is <span className="font-semibold">off</span>. New messages wait here in the Inbox to be
          answered.
        </p>
      )}

      {result && !open && (
        <p role="status" className={`text-sm ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center self-start rounded-full border border-bone/25 px-5 text-sm font-semibold text-bone hover:border-bone/50"
        >
          {current ? "Change who gets them" : "Turn on forwarding"}
        </button>
      ) : (
        <form action={save} className="flex flex-col gap-2.5">
          <p className="text-sm font-semibold text-bone">Who should get new messages?</p>
          {admins.map((email) => option(email, email))}
          {option("other", "Someone else", "Type their email address.")}
          {pick === "other" && (
            <input
              name="other_email"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              placeholder="name@taverndenver.com"
              className="min-h-12 rounded-lg border border-bone/15 bg-basement px-4 text-base text-bone outline-none focus:border-acid"
            />
          )}
          {option("", "Nobody, keep them here", "Messages wait in the Inbox to be answered.")}
          <p className="text-sm leading-snug text-bone-dim">
            Only one person, so each message gets answered once.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-11 items-center rounded-full bg-haze px-6 text-sm font-bold text-basement disabled:opacity-60"
            >
              {pending ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={pending}
              className="inline-flex min-h-11 items-center px-2 text-sm text-bone-dim hover:text-bone"
            >
              Cancel
            </button>
            {result && !result.ok && (
              <p role="status" className="text-sm text-gold">
                {result.message}
              </p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
