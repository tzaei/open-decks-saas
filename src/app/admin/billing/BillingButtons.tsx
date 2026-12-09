"use client";

import { useActionState } from "react";

import { markPaid, notReceived, reportPaid, saveStripeSecret, setupCashAppCheck, undoPaid, type BillingResult } from "./actions";

const BTN = "inline-flex min-h-11 items-center rounded-full px-5 text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-50";

function Act({
  action,
  label,
  pendingLabel,
  tone,
  confirm,
}: {
  action: (prev: BillingResult | null, form: FormData) => Promise<BillingResult>;
  label: string;
  pendingLabel: string;
  tone: "primary" | "quiet";
  confirm?: string;
}) {
  const [result, run, pending] = useActionState<BillingResult | null, FormData>(action, null);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="flex flex-col gap-1.5"
    >
      <button
        type="submit"
        disabled={pending}
        className={`${BTN} self-start ${tone === "primary" ? "bg-acid text-basement" : "border border-bone/30 text-bone"}`}
      >
        {pending ? pendingLabel : label}
      </button>
      {result && <p className={`text-sm ${result.ok ? "text-acid" : "text-gold"}`}>{result.message}</p>}
    </form>
  );
}

/** For the venue: "I've paid", once they've sent it. */
export function ReportPaidButton() {
  return (
    <Act
      action={reportPaid}
      label="I've paid"
      pendingLabel="Sending…"
      tone="quiet"
      confirm="Tell the Open Decks team you've paid? The lock pauses while they check it arrived."
    />
  );
}

/** For the Open Decks team: confirm it arrived, or that it didn't. */
export function ConfirmPaidButtons({ claimed }: { claimed: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Act
        action={markPaid}
        label="Mark as paid"
        pendingLabel="Saving…"
        tone="primary"
        confirm="Mark it as paid? Only do this once the money is in your Cash App. The banner and the lock go away."
      />
      {claimed && <Act action={notReceived} label="Not received" pendingLabel="Saving…" tone="quiet" />}
    </div>
  );
}

/** For the Open Decks team: undo a "paid" that was wrong. */
export function UndoPaidButton() {
  return <Act action={undoPaid} label="Undo (not paid)" pendingLabel="Saving…" tone="quiet" confirm="Mark it as not paid? The banner and deadline come back." />;
}

/** For the Open Decks team: connect Resend, optionally with the receiving domain pasted in. */
export function SetupCashAppCheck({ needsDomain }: { needsDomain: boolean }) {
  const [result, run, pending] = useActionState<BillingResult | null, FormData>(setupCashAppCheck, null);
  return (
    <form action={run} className="flex flex-col gap-2">
      {needsDomain && (
        <label className="flex flex-col gap-1 text-sm text-bone">
          Your Resend receiving domain (Resend → Emails → Receiving → ⋯ → Receiving address: the part after the @)
          <input
            name="domain"
            placeholder="something.resend.app"
            className="min-h-11 rounded-lg border border-bone/15 bg-basement px-3 text-base text-bone outline-none focus:border-haze"
          />
        </label>
      )}
      <button type="submit" disabled={pending} className={`${BTN} self-start bg-acid text-basement`}>
        {pending ? "Connecting…" : needsDomain ? "Save and connect" : "Connect / check again"}
      </button>
      {result && <p className={`text-sm ${result.ok ? "text-acid" : "text-gold"}`}>{result.message}</p>}
    </form>
  );
}

/** For the Open Decks team: paste the Stripe signing secret, or disconnect. */
export function ConnectStripe({ connected }: { connected: boolean }) {
  const [result, run, pending] = useActionState<BillingResult | null, FormData>(saveStripeSecret, null);
  return (
    <form action={run} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm text-bone">
        {connected ? "Replace the signing secret" : "Signing secret"}
        <input
          name="secret"
          type="password"
          autoComplete="off"
          placeholder="whsec_…"
          className="min-h-11 rounded-lg border border-bone/15 bg-basement px-3 text-base text-bone outline-none focus:border-haze"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={`${BTN} bg-acid text-basement`}>
          {pending ? "Saving…" : connected ? "Save new secret" : "Connect Stripe"}
        </button>
        {connected && (
          <button type="submit" name="disconnect" value="1" disabled={pending} className={`${BTN} border border-bone/20 text-bone`}>
            Disconnect
          </button>
        )}
      </div>
      {result && <p className={`text-sm ${result.ok ? "text-acid" : "text-gold"}`}>{result.message}</p>}
    </form>
  );
}
