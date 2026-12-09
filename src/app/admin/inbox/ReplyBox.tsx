"use client";

import { useActionState, useState } from "react";
import { replyToMessage, type ReplyResult } from "./actions";

/**
 * Replying with the question still on screen.
 *
 * The old Reply button handed the address to the composer, which meant the
 * message being answered was on the previous page — so whoever was writing
 * either held it in their head or opened a second tab to read it back. It also
 * put a one-to-one reply through a screen built for writing to a group, where
 * the controls that matter are audiences and templates and the risk is sending
 * to fifty people by accident.
 *
 * Closed until asked for, so the inbox still reads as a list.
 */
export function ReplyBox({
  id,
  to,
  name,
}: {
  id: string;
  to: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, submit, pending] = useActionState<ReplyResult | null, FormData>(
    replyToMessage,
    null,
  );

  if (state?.ok) {
    return (
      <p className="mt-3 rounded-lg border border-acid/45 bg-acid/[0.08] px-4 py-2.5 text-sm text-acid">
        ✓ {state.message}
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center rounded-full bg-haze px-5 text-sm font-semibold text-basement transition-opacity hover:opacity-90"
      >
        Reply
      </button>
    );
  }

  return (
    <form action={submit} className="mt-1 w-full">
      <input type="hidden" name="id" value={id} />

      <label className="block text-sm text-bone-dim">
        Replying to {name || to} · {to}
      </label>

      <textarea
        name="body"
        rows={5}
        autoFocus
        placeholder={`Hi${name ? ` ${name.split(" ")[0]}` : ""}, `}
        className="mt-2 w-full rounded-xl border border-bone/20 bg-basement px-4 py-3 text-sm leading-relaxed text-bone outline-none focus:border-haze"
      />

      <p className="mt-1.5 text-sm text-bone-dim">
        Goes out with the OPEN DECKS branding · blank line starts a new paragraph
      </p>

      {state && !state.ok && (
        <p className="mt-2 rounded-lg border border-gold/50 bg-gold/[0.08] px-4 py-2 text-sm text-gold">
          {state.message}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded-full bg-haze px-5 text-sm font-semibold text-basement disabled:opacity-50"
        >
          {pending ? "Sending…" : "Send reply"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-5 text-sm text-bone-dim hover:text-bone disabled:opacity-50 font-medium"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
