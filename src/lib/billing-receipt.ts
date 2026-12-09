import "server-only";

import { readBillingLock } from "./billing-lock";
import { payProvider } from "./billing-lock-date";
import { amountOf } from "./cashapp-receipt";
import { loadMembership } from "./membership";
import { foundingQuote, money, onboardingById } from "./plans";
import { CURRENT_SEASON } from "./signup-terms";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * A receipt for a venue's payment, issued the moment it's marked paid (by
 * the Open Decks team or by a forwarded Cash App receipt).
 *
 * Stored whole in site_copy (billing.receipt) as it was issued, so a later
 * price change never rewrites it, and numbered from billing.receipt_seq
 * (OD-2026-0001…). Emailed to the venue's main admin with a copy to the
 * Open Decks team, and shown at Admin → Billing → Receipt to print or save.
 */
export type Receipt = {
  no: string;
  issuedAt: string;
  venue: string;
  paidTo: string;
  method: string;
  season: number;
  items: { name: string; detail: string; standard: string | null; price: string; note: string | null }[];
  total: string;
  standardTotal: string | null;
  savings: string | null;
  covers: string;
  voided?: boolean;
};

export async function readReceipt(): Promise<Receipt | null> {
  try {
    const { data } = await createSupabaseAdminClient().from("site_copy").select("value").eq("key", "billing.receipt").maybeSingle();
    return data?.value ? (JSON.parse(data.value as string) as Receipt) : null;
  } catch {
    return null;
  }
}

/** Builds, numbers and stores the receipt for the payment just marked paid. */
export async function issueReceipt(): Promise<Receipt> {
  const supabase = createSupabaseAdminClient();
  const [lock, membership, { data: seqRow }] = await Promise.all([
    readBillingLock(),
    loadMembership(),
    supabase.from("site_copy").select("value").eq("key", "billing.receipt_seq").maybeSingle(),
  ]);
  const seq = (Number(seqRow?.value) || 0) + 1;
  const now = new Date();
  const year = now.toLocaleDateString("en-US", { timeZone: "America/Denver", year: "numeric" });
  const onboarding = onboardingById(membership?.onboardingId);
  const quote = membership?.founding ? foundingQuote(onboarding, lock.buildPrice, CURRENT_SEASON) : null;

  const items: Receipt["items"] = quote
    ? quote.rows.map((r) => ({
        name: r.price === 0 ? `${r.name}, waived for the founding venue` : r.key === "build" ? `${r.name} (founding price)` : r.name,
        detail: r.what,
        standard: r.standardNote,
        price: r.price === 0 ? "Waived" : money(r.price),
        note: r.price === 0 ? null : `${r.pctOff}% off`,
      }))
    : [{ name: "Open Decks", detail: lock.note ?? "Plan payment", standard: null, price: lock.amount ?? "", note: null }];
  const totalNum = quote ? quote.total : amountOf(lock.amount);

  const receipt: Receipt = {
    no: `OD-${year}-${String(seq).padStart(4, "0")}`,
    issuedAt: now.toISOString(),
    venue: lock.billTo ?? membership?.venueName ?? "Venue",
    paidTo: "Open Decks",
    method: payProvider(lock.payUrl).kind === "none" ? "Paid to the Open Decks team" : payProvider(lock.payUrl).name,
    season: CURRENT_SEASON,
    items,
    total: totalNum !== null ? money(totalNum) : (lock.amount ?? ""),
    standardTotal: quote ? money(quote.standardTotal) : null,
    savings: quote && quote.savings > 0 ? money(quote.savings) : null,
    covers: quote
      ? `Season ${CURRENT_SEASON}: Pro for the whole season (up to 14 weeks), and ${membership?.venueName ?? "the venue"}'s ${onboarding?.name ?? "site build"}.`
      : `Season ${CURRENT_SEASON} on Open Decks.`,
  };

  await supabase.from("site_copy").upsert(
    [
      { key: "billing.receipt", value: JSON.stringify(receipt) },
      { key: "billing.receipt_seq", value: String(seq) },
    ],
    { onConflict: "venue_id,key" },
  );
  return receipt;
}

/** Marks the stored receipt void (when a "paid" is undone), kept for the record. */
export async function voidReceipt(): Promise<void> {
  const r = await readReceipt();
  if (!r || r.voided) return;
  await createSupabaseAdminClient()
    .from("site_copy")
    .upsert({ key: "billing.receipt", value: JSON.stringify({ ...r, voided: true }) }, { onConflict: "venue_id,key" });
}

/** "Thu, Nov 19, 2026, 2:14 PM" in Denver. */
export function receiptDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
