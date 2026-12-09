"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Staff sign-in: email and password, then a 6-digit code from an
 * authenticator app (two-step sign-in).
 *
 * No sign-up, no magic links, no password-less anything. Accounts exist only
 * because an existing admin created one. The code step is required: the
 * server (getAdminUser) and the database (is_admin) both refuse a session
 * that hasn't passed it, so a stolen password alone opens nothing.
 *
 * First time through, the person sets up their app here: scan the QR code,
 * type the code it shows. After that it's just the code.
 */

type Step =
  | { kind: "checking" }
  | { kind: "password" }
  | { kind: "code"; factorId: string }
  | { kind: "setup"; factorId: string; qr: string; secret: string; uri: string };

// Who is staff depends on the venue (venue_members), which the browser can't
// see. Any signed-in account goes on to the two-step code; the server then
// lets in only this venue's admins (getAdminUser).
const isStaff = (user: { app_metadata?: unknown } | null | undefined) => Boolean(user);

export function SignInForm() {
  const [step, setStep] = useState<Step>({ kind: "checking" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /** After the password: the code if they have an app set up, setup if not. */
  async function secondStep() {
    const supabase = createSupabaseBrowserClient();
    const { data: factors, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    const ready = factors.totp[0];
    if (ready) {
      setStep({ kind: "code", factorId: ready.id });
      return;
    }
    // A setup started and never finished leaves an unverified factor behind;
    // clear it so a fresh QR code can be made.
    for (const f of factors.all) {
      if (f.factor_type === "totp" && f.status !== "verified") {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
    }
    const { data: setup, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Open Decks ${new Date().toISOString().slice(0, 10)}`,
      issuer: "Open Decks",
    });
    if (enrollError) throw enrollError;
    setStep({ kind: "setup", factorId: setup.id, qr: setup.totp.qr_code, secret: setup.totp.secret, uri: setup.totp.uri });
  }

  async function finish() {
    // Leave a line in the activity log. The cookie exists by now, so the
    // server can confirm who this is rather than believing the request.
    await fetch("/api/admin/log-signin", { method: "POST" }).catch(() => {});
    // Full reload so the server sees the session cookie the client just wrote.
    // Back to where they were headed (a link from an email, say), but only
    // ever to an admin page on this site.
    const next = new URLSearchParams(window.location.search).get("next") ?? "";
    window.location.assign(/^\/admin(\/|\?|$)/.test(next) && !next.startsWith("//") ? next : "/admin");
  }

  // Signed in with a password already (an earlier visit, or a session from
  // before two-step sign-in): go straight to the code.
  useEffect(() => {
    let live = true;
    (async () => {
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase.auth.getUser();
      if (!live) return;
      if (!data.user || !isStaff(data.user)) {
        setStep({ kind: "password" });
        return;
      }
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!live) return;
      if (aal?.currentLevel === "aal2") {
        await finish();
        return;
      }
      try {
        await secondStep();
      } catch {
        setStep({ kind: "password" });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  async function onPassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);

    const supabase = createSupabaseBrowserClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      setBusy(false);
      // Deliberately vague: saying which half was wrong tells an attacker
      // whether an address is a real staff account.
      setMessage(
        error.message.toLowerCase().includes("invalid")
          ? "That email and password don't match. Check both and try again."
          : error.message,
      );
      return;
    }

    // Both staff tiers, in step with getAdminUser() and the database's
    // is_admin(). Checking only for "admin" here locked out the superadmin.
    if (!isStaff(data.user)) {
      await supabase.auth.signOut();
      setBusy(false);
      setMessage("That account exists but isn't staff. Ask an admin to invite you from the panel.");
      return;
    }

    try {
      await secondStep();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn't start the code step. Try again.");
    }
    setBusy(false);
  }

  async function onCode(event: React.FormEvent) {
    event.preventDefault();
    if (step.kind !== "code" && step.kind !== "setup") return;
    setBusy(true);
    setMessage(null);
    const supabase = createSupabaseBrowserClient();
    // Phones on iCloud Private Relay or switching wifi/cellular can change
    // address between the two halves of the check, which Supabase refuses
    // as a mismatch. That isn't a wrong code: try again (a code stays valid
    // for its 30 seconds).
    let error: { message: string; code?: string } | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      ({ error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: step.factorId,
        code: code.replace(/\s+/g, ""),
      }));
      const mismatch = error && (error.code === "mfa_ip_address_mismatch" || /ip address/i.test(error.message));
      if (!mismatch) break;
    }
    if (error) {
      setBusy(false);
      setCode("");
      const wrong = /invalid|expired|incorrect/i.test(error.message) || error.code === "mfa_verification_failed";
      setMessage(
        wrong
          ? "That code didn't work. Codes change every 30 seconds: type the one showing now."
          : `Couldn't check the code: ${error.message}. Try again, or turn off iCloud Private Relay for a minute.`,
      );
      return;
    }
    await finish();
  }

  async function startOver() {
    await createSupabaseBrowserClient().auth.signOut();
    setPassword("");
    setCode("");
    setMessage(null);
    setStep({ kind: "password" });
  }

  const field =
    "rounded-lg border border-bone/15 bg-basement px-4 py-3 text-bone outline-none focus:border-haze";
  const button =
    "ring-haze mt-2 rounded-full bg-haze px-8 py-3.5 text-sm font-semibold text-basement disabled:opacity-60";
  const alert = message && (
    <p role="alert" className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm leading-relaxed text-bone">
      {message}
    </p>
  );

  if (step.kind === "checking") {
    return <p className="mt-8 text-sm text-bone-dim">One moment…</p>;
  }

  if (step.kind === "code" || step.kind === "setup") {
    return (
      <form onSubmit={onCode} className="mt-8 flex flex-col gap-4">
        {step.kind === "setup" ? (
          <>
            <p className="text-sm font-semibold text-bone">Set up two-step sign-in (once)</p>
            <p className="text-sm leading-relaxed text-bone-dim">
              <strong className="text-bone">On this phone:</strong> tap the button. Your authenticator app opens with
              Open Decks ready to add. (On iPhone, the Passwords app asks which saved login to put the code on: pick
              your Open Decks / taverndenver.com one, or make a new one.)
            </p>
            <a
              href={step.uri}
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-haze/60 px-6 text-sm font-semibold text-bone"
            >
              Set up on this phone
            </a>
            <p className="text-sm leading-relaxed text-bone-dim">
              <strong className="text-bone">On a computer:</strong> open an authenticator app on your phone (iPhone
              Passwords, Google Authenticator or Microsoft Authenticator) and scan this:
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG data URL from Supabase */}
            <img src={step.qr} alt="QR code for your authenticator app" className="h-44 w-44 self-center rounded-lg bg-white p-2" />
            <div className="flex flex-wrap items-center gap-2 text-xs leading-relaxed text-bone-dim">
              <span>Or enter this key by hand:</span>
              <code className="break-all font-mono text-bone">{step.secret}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(step.secret).then(() => setCopied(true), () => {});
                }}
                className="rounded-full border border-bone/20 px-3 py-1 font-semibold text-bone"
              >
                {copied ? "Copied" : "Copy key"}
              </button>
            </div>
            <p className="text-sm text-bone-dim">Then come back here and type the 6-digit code the app shows:</p>
          </>
        ) : (
          <p className="text-sm leading-relaxed text-bone-dim">
            Open your authenticator app and type the 6-digit code for Open Decks.
          </p>
        )}

        <label htmlFor="admin-code" className="text-sm font-semibold text-bone-dim">
          Code
        </label>
        <input
          id="admin-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className={`${field} text-center font-mono text-2xl tracking-[0.4em]`}
          placeholder="123456"
        />
        {alert}
        <button type="submit" disabled={busy} className={button}>
          {busy ? "Checking…" : step.kind === "setup" ? "Finish setup" : "Sign in"}
        </button>
        <button type="button" onClick={startOver} className="text-sm text-bone-dim underline underline-offset-4">
          Use a different account
        </button>
        <p className="text-sm leading-relaxed text-bone-dim">
          Lost your phone? Ask the Open Decks team to reset your two-step sign-in.
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={onPassword} className="mt-8 flex flex-col gap-4">
      <label htmlFor="admin-email" className="text-sm font-semibold text-bone-dim">
        Email
      </label>
      <input
        id="admin-email"
        type="email"
        required
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={field}
        placeholder="you@tavern.com"
      />

      <label htmlFor="admin-password" className="text-sm font-semibold text-bone-dim">
        Password
      </label>
      <input
        id="admin-password"
        type="password"
        required
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={field}
        placeholder="••••••••••••"
      />

      {alert}

      <button type="submit" disabled={busy} className={button}>
        {busy ? "Signing in…" : "Continue"}
      </button>

      <p className="mt-2 text-sm leading-relaxed text-bone-dim">
        Staff accounts are created by an existing admin. If you don&apos;t have
        one, ask someone who does, there&apos;s no sign-up here.
      </p>
    </form>
  );
}
