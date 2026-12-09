"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ReportPaidButton } from "./billing/BillingButtons";

/**
 * The admin, or the "payment needed" screen when the venue's payment is due.
 * Sign-in and Membership & billing always stay open, so they can see what's
 * due and pay.
 */
export function PaymentGate({
  lock,
  children,
}: {
  lock: { payUrl: string | null; amount: string | null; note: string | null; venue: string } | null;
  children: React.ReactNode;
}) {
  const path = usePathname();
  if (!lock || path.startsWith("/admin/sign-in") || path.startsWith("/admin/billing")) return <>{children}</>;
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center gap-5 px-5 py-16 text-center">
      <p className="rounded-full bg-gold px-3 py-1 text-xs font-bold uppercase tracking-wide text-basement">Payment needed</p>
      <h1 className="text-3xl font-bold text-bone">Payment needed to keep using Open Decks</h1>
      <p className="text-base leading-relaxed text-bone-dim">
        {lock.venue}&apos;s Open Decks plan has a payment due
        {lock.amount ? (
          <>
            {" "}
            of <strong className="text-bone">{lock.amount}</strong>
          </>
        ) : null}
        . The admin is paused until it&apos;s paid, and opens again as soon as it is.
      </p>
      {lock.note && <p className="text-sm text-bone-dim">{lock.note}</p>}
      <p className="text-sm font-semibold text-bone">Once you&apos;ve paid, allow up to 24 hours for it to show here.</p>
      {lock.payUrl ? (
        <a
          href="/admin/billing/pay"
          className="inline-flex min-h-12 items-center rounded-full bg-haze px-8 text-base font-bold text-basement hover:opacity-90"
        >
          Pay now
        </a>
      ) : (
        <p className="text-sm font-semibold text-bone">Contact the Open Decks team to pay.</p>
      )}
      <ReportPaidButton />
      <Link href="/admin/billing" className="text-sm text-bone underline underline-offset-4">
        See your plan in Membership &amp; billing
      </Link>
    </main>
  );
}
