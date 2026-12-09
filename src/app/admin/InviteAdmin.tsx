"use client";

import { useState } from "react";

type Created = { email: string; tempPassword: string | null };

/**
 * Invite another admin.
 *
 * The password is shown exactly once, right here, because it is never stored
 * anywhere readable — Supabase keeps only a hash. If this panel is closed
 * before it's copied, the account has to be deleted and remade.
 */
export function InviteAdmin() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);

    const res = await fetch("/api/admin/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    setBusy(false);

    if (!data.ok) {
      setError(data.message ?? "Couldn't create that account.");
      return;
    }
    setCreated({ email: data.email, tempPassword: data.tempPassword });
    setEmail("");
  }

  return (
    <div>
      <h3 className="text-[0.9375rem] text-bone">Invite an admin</h3>
      <p className="mt-0.5 max-w-prose text-sm leading-snug text-bone-dim">
        Creates a staff account with a one-time password to pass along.
      </p>

      <form onSubmit={onSubmit} className="mt-2 flex flex-wrap gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="newstaff@tavern.com"
          className="min-w-0 flex-1 basis-60 min-h-11 rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base text-bone outline-none focus:border-haze"
        />
        <button
          type="submit"
          disabled={busy}
          className="ring-haze min-h-11 rounded-full bg-haze px-6 py-3 text-sm font-semibold text-basement disabled:opacity-60"
        >
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-bone"
        >
          {error}
        </p>
      )}

      {created && created.tempPassword === null && (
        <div className="mt-5 rounded-lg border border-acid/40 bg-acid/5 p-4">
          <p className="text-sm font-semibold text-acid">Added as an admin</p>
          <p className="mt-2 text-sm text-bone">{created.email}</p>
          <p className="mt-3 text-sm leading-relaxed text-bone-dim">
            They already have an Open Decks account, so they sign in at
            /admin/sign-in with the password they already use.
          </p>
        </div>
      )}

      {created && created.tempPassword !== null && (
        <div className="mt-5 rounded-lg border border-acid/40 bg-acid/5 p-4">
          <p className="text-sm font-semibold text-acid">Account created</p>
          <p className="mt-2 text-sm text-bone">{created.email}</p>

          <p className="mt-4 text-sm font-semibold text-bone-dim">
            One-time password, copy it now
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="flex-1 break-all rounded border border-bone/15 bg-basement px-3 py-2 font-mono text-sm text-bone">
              {created.tempPassword}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(created.tempPassword ?? "");
                setCopied(true);
              }}
              className="rounded-full border border-bone/25 px-4 py-2 text-sm text-bone hover:border-gold hover:text-gold font-medium"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-bone-dim">
            This is shown once and isn&apos;t recoverable, only a hash is
            stored. Send it to them however you like, and have them sign in at
            /admin/sign-in.
          </p>
        </div>
      )}
    </div>
  );
}
