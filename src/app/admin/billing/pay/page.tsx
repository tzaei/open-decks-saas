import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { readBillingLock } from "@/lib/billing-lock";
import { isSupabaseConfigured } from "@/lib/data";
import { isPlatformOwner, loadMembership } from "@/lib/membership";
import { foundingQuote, money, onboardingById, planById } from "@/lib/plans";
import { requestNow } from "@/lib/request-now";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { AdminPage, Panel } from "../../Chrome";
import { ReportPaidButton } from "../BillingButtons";
import { loadInvoice } from "@/lib/billing-invoice";
import { payProvider } from "@/lib/billing-lock-date";
import { InvoiceCard } from "../InvoiceCard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pay", robots: { index: false } };

/**
 * The payment screen: what the venue is paying for and why, before the money
 * leaves. Every "Pay now" (the banner, the billing page, the lock screen)
 * comes here first; the button to the payment link is at the bottom. Any
 * admin can open it, and it stays open while the admin is locked.
 */
export default async function PayPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user) redirect("/admin/sign-in?next=/admin/billing/pay");

  const now = await requestNow();
  const [lock, membership, invoice] = await Promise.all([readBillingLock(now), loadMembership(), loadInvoice(now)]);
  const venue = membership?.venueName ?? "Your venue";
  const onboarding = onboardingById(membership?.onboardingId);
  const quote = membership?.founding ? foundingQuote(onboarding, lock.buildPrice, CURRENT_SEASON) : null;
  const pro = planById("pro")!;
  const due = lock.amount ?? (quote ? money(quote.total) : null);
  const team = isPlatformOwner(user);

  if (lock.paid) {
    return (
      <AdminPage title="Paid. Thank you!" intro={`${venue}'s Open Decks payment is in. Nothing more to do.`}>
        <Link href="/admin/billing/receipt" className="text-sm font-semibold text-bone underline underline-offset-4">
          View your receipt
        </Link>
      </AdminPage>
    );
  }

  const deadline = lock.lockOn;
  // The next night on the calendar, so the deadline means something concrete.
  let nextNight: string | null = null;
  try {
    const { createSupabaseAdminClient } = await import("@/lib/supabase/server");
    const { data: next } = await createSupabaseAdminClient()
      .from("events")
      .select("label, starts_at, hidden, status")
      .eq("season", CURRENT_SEASON)
      .gt("starts_at", new Date(now).toISOString())
      .neq("status", "cancelled")
      .eq("hidden", false)
      .order("starts_at")
      .limit(1)
      .maybeSingle();
    if (next) {
      const day = new Date(next.starts_at as string).toLocaleDateString("en-US", {
        timeZone: "America/Denver",
        weekday: "short",
        month: "short",
        day: "numeric",
      });
      nextNight = `${(next.label as string).trim()} (${day})`;
    }
  } catch {
    nextNight = null;
  }
  return (
    <AdminPage
      eyebrow="Open Decks"
      title={due ? `Pay ${due}` : "Pay for Open Decks"}
      intro={`What ${venue} is paying for, and why. ${deadline ? `Due by ${deadline}.` : ""}`}
    >
      {lock.locked && !team && (
        <div className="flex flex-col gap-3">
            <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-700 px-4 py-3.5 text-white">
              <p className="text-lg font-black uppercase tracking-wide">🔒 The admin is locked</p>
              <p className="mt-1.5 text-base leading-relaxed">
                {`${due ?? "The payment"} was due${deadline ? ` by the end of ${deadline}` : ""}. Until it's paid, the Open Decks admin is locked for ${venue}: no running nights, no scores, no door tickets, no confirming the schedule.`}
                {nextNight ? (
                  <>
                    {" "}
                    <strong>{`${nextNight} is coming up.`}</strong>
                  </>
                ) : null}{" "}
                <strong>Pay below and it unlocks as soon as the payment goes through.</strong>
              </p>
            </div>
          {lock.payUrl && (
            <a
              href={lock.payUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-14 items-center justify-center rounded-full bg-haze px-8 text-lg font-black text-basement hover:opacity-90"
            >
              {payProvider(lock.payUrl).button(due)}
            </a>
          )}
        </div>
      )}

      {invoice && (
        <div className="flex flex-col gap-3">
          <InvoiceCard invoice={invoice} />
          <Link href="/admin/billing/invoice" className="mx-auto text-sm font-semibold text-bone underline underline-offset-4">
            Open the invoice to print or save as a PDF
          </Link>
        </div>
      )}

      <Panel title="Why it's worth it">
        <ul className="grid gap-x-6 gap-y-1.5 text-sm text-bone sm:grid-cols-2">
          {[
            ...(onboarding ? [`Your ${onboarding.name}: ${onboarding.blurb.replace(/\.$/, "").toLowerCase()}`] : []),
            ...pro.features.filter((f) => f !== "Everything in Starter"),
            "Sign-ups, agreements, check-in and live draws",
            "Fan voting and automatic emails to DJs and voters",
          ].map((f) => (
            <li key={f} className="flex gap-2">
              <span aria-hidden="true" className="text-acid">✓</span>
              {f}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Pay">
        <div className="flex flex-col gap-3">
          {!(lock.locked && !team) && deadline && (
            <div role="alert" className="rounded-xl border-2 border-gold bg-gold/[0.12] px-4 py-3.5">
              <p className="text-lg font-black uppercase tracking-wide text-gold">⚠ Payment due {deadline}</p>
              <p className="mt-1.5 text-base leading-relaxed text-bone">
                {`If payment isn't in by the end of ${deadline}, ${venue} loses access to the Open Decks admin until it's paid: no running nights, no results, no calendar, photo or email changes.`}
                {nextNight ? (
                  <>
                    {" "}
                    <strong>{`${nextNight} is coming up.`}</strong>
                    {" Pay now so it runs without interruption."}
                  </>
                ) : (
                  " Pay now to avoid any interruption."
                )}
              </p>
            </div>
          )}
          {lock.payUrl ? (
            <a
              href={lock.payUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-14 items-center justify-center self-start rounded-full bg-haze px-8 text-lg font-black text-basement hover:opacity-90"
            >
              {payProvider(lock.payUrl).button(due)}
            </a>
          ) : (
            <p className="text-sm font-semibold text-bone">Contact the Open Decks team to pay.</p>
          )}
          <p className="text-sm text-bone-dim">
            {payProvider(lock.payUrl).hint}{" "}
            {payProvider(lock.payUrl).kind === "stripe"
              ? "The admin unlocks by itself as soon as the payment goes through."
              : "Once you've paid, allow up to 24 hours for it to show here."}
          </p>
          {!team && !lock.claimPending && (
            <div className="mt-1 flex flex-col gap-1.5">
              <p className="text-sm text-bone">
                Paid another way already? Let us know{lock.locked ? " and it unlocks while we check" : ""}:
              </p>
              <ReportPaidButton />
            </div>
          )}
          {lock.claimPending && (
            <p className="text-sm font-semibold text-acid">Thanks! Your payment is being confirmed. Nothing locks while we check.</p>
          )}
        </div>
      </Panel>
    </AdminPage>
  );
}
