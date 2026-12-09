import "server-only";

import { readBillingLock } from "./billing-lock";
import { payProvider } from "./billing-lock-date";
import { loadMembership } from "./membership";
import { foundingQuote, money, onboardingById } from "./plans";
import { CURRENT_SEASON } from "./signup-terms";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * The venue's invoice: what's due, before they pay. Built from the same
 * settings as the banner and the payment screen (billing.* in site_copy),
 * numbered by billing.invoice_no and dated by billing.invoice_date, so the
 * invoice, the banner and the receipt always agree.
 */
export type Invoice = {
  no: string;
  issued: string | null;
  due: string | null;
  status: "due" | "paid" | "overdue" | "pending";
  venue: string;
  from: string;
  items: { name: string; detail: string; standard: string | null; amount: string; waived: boolean }[];
  total: string;
  standardTotal: string | null;
  savings: string | null;
  payUrl: string | null;
  method: string;
};

export async function loadInvoice(nowMs: number): Promise<Invoice | null> {
  const [lock, membership, { data }] = await Promise.all([
    readBillingLock(nowMs),
    loadMembership(),
    createSupabaseAdminClient().from("site_copy").select("key, value").in("key", ["billing.invoice_no", "billing.invoice_date"]),
  ]);
  if (!lock.amount && lock.buildPrice === null) return null;
  const v = (k: string) => ((data ?? []).find((r) => r.key === k)?.value as string | undefined)?.trim() || null;
  const onboarding = onboardingById(membership?.onboardingId);
  const quote = membership?.founding ? foundingQuote(onboarding, lock.buildPrice, CURRENT_SEASON) : null;
  const items: Invoice["items"] = quote
    ? quote.rows.map((r) => ({
        name: r.price === 0 ? `${r.name}, waived for the founding venue` : r.name,
        detail: r.what,
        standard: r.standardNote,
        amount: r.price === 0 ? "Waived" : money(r.price),
        waived: r.price === 0,
      }))
    : [{ name: "Open Decks", detail: lock.note ?? "Plan payment", standard: null, amount: lock.amount ?? "", waived: false }];
  const issued = v("billing.invoice_date");
  return {
    no: v("billing.invoice_no") ?? `INV-${CURRENT_SEASON}`,
    issued: issued
      ? new Date(`${issued}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" })
      : null,
    due: lock.lockOn,
    status: lock.paid ? "paid" : lock.claimPending ? "pending" : lock.locked ? "overdue" : "due",
    venue: lock.billTo ?? membership?.venueName ?? "Venue",
    from: "Open Decks",
    items,
    total: quote ? money(quote.total) : (lock.amount ?? ""),
    standardTotal: quote ? money(quote.standardTotal) : null,
    savings: quote && quote.savings > 0 ? money(quote.savings) : null,
    payUrl: lock.payUrl,
    method: payProvider(lock.payUrl).name,
  };
}
