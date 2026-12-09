import "server-only";

import { lockDate, venueSlug, withVenueRef } from "./billing-lock-date.ts";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * The payment lock: when a venue's payment is due, its admins see a "payment
 * needed" screen instead of the admin (the public site, voting and the
 * automatic emails keep running, so DJs and fans aren't punished for it).
 *
 * One switch in site_copy, flipped by the Open Decks team, no deploy needed:
 *   billing.lock     "on" locks the admin; "warn" shows a payment-due banner
 *                    across the admin first, without locking
 *   billing.lock_on  a Denver date (YYYY-MM-DD), the deadline: due by the end
 *                    of that day; from the next day the lock is on
 *                    by itself unless billing.lock is "paid" (or "off")
 *   billing.pay_url  where the Pay button goes (a Stripe or other payment link)
 *   billing.amount   what's due, shown on the screen ("$174.50")
 *   billing.note     optional line under it ("For the Season 2 Season Pass")
 *   billing.claimed_at / billing.claimed_by  set when the venue taps "I've
 *                    paid": the lock pauses 48 hours while the Open Decks
 *                    team checks and taps "Mark as paid" (billing.lock = "paid")
 *   billing.build_price  a founding venue's price for its build ("650"):
 *                    the billing page and banner show the founding quote
 * The Open Decks team (platform owners) is never locked out.
 */
export type BillingLock = {
  locked: boolean;
  /** Payment due but not locked yet: the admin shows a banner. */
  warning: boolean;
  /** "Sat, Nov 21", when a lock date is set. */
  lockOn: string | null;
  /** Today is the lock date: the final day to pay. The banner turns red. */
  lastDay: boolean;
  payUrl: string | null;
  amount: string | null;
  note: string | null;
  /** Who the invoice and receipt are made out to (billing.bill_to), when it isn't the venue's own name. */
  billTo: string | null;
  /** The founding build price, when one is set (see foundingQuote in plans.ts). */
  buildPrice: number | null;
  /** The venue said it paid, under 48 hours ago, and nobody has confirmed yet. */
  claimPending: boolean;
  claimedAt: string | null;
  claimedBy: string | null;
  /** Marked paid by the Open Decks team. */
  paid: boolean;
};

/** How long "I've paid" holds the lock off while the payment is checked. */
export const CLAIM_HOLD_MS = 48 * 3_600_000;

const KEYS = [
  "billing.lock",
  "billing.lock_on",
  "billing.pay_url",
  "billing.amount",
  "billing.note",
  "billing.build_price",
  "billing.claimed_at",
  "billing.claimed_by",
  "billing.bill_to",
];

export async function readBillingLock(nowMs: number = Date.now()): Promise<BillingLock> {
  try {
    const [{ data }, membership] = await Promise.all([
      createSupabaseAdminClient().from("site_copy").select("key, value").in("key", KEYS),
      import("./membership").then((m) => m.loadMembership()).catch(() => null),
    ]);
    const v = (k: string) => ((data ?? []).find((r) => r.key === k)?.value as string | null | undefined)?.trim() || null;
    const url = v("billing.pay_url");
    const mode = (v("billing.lock") ?? "").toLowerCase();
    const date = lockDate(v("billing.lock_on"), nowMs);
    const settled = mode === "paid" || mode === "off";
    const claimedAt = v("billing.claimed_at");
    const claimPending =
      !settled && Boolean(claimedAt) && nowMs - Date.parse(claimedAt!) < CLAIM_HOLD_MS && Date.parse(claimedAt!) <= nowMs + 60_000;
    const locked = !claimPending && (mode === "on" || (!settled && date.due));
    return {
      claimPending,
      claimedAt: claimPending ? claimedAt : null,
      claimedBy: claimPending ? v("billing.claimed_by") : null,
      paid: mode === "paid",
      locked,
      warning: !locked && (claimPending || mode === "warn" || mode === "on" || (!settled && Boolean(date.words))),
      lockOn: date.words,
      lastDay: !settled && Boolean(date.lastDay),
      // A Stripe link carries the venue, so the payment it reports names it.
      payUrl: url && /^https:\/\//i.test(url) ? withVenueRef(url, venueSlug(membership?.venueName)) : null,
      amount: v("billing.amount"),
      note: v("billing.note"),
      billTo: v("billing.bill_to"),
      buildPrice: (() => {
        const n = Number(v("billing.build_price") ?? "");
        return v("billing.build_price") !== null && Number.isFinite(n) && n >= 0 ? n : null;
      })(),
    };
  } catch {
    // A lock that can't be read stays open: never lock a venue out by accident.
    return {
      locked: false,
      warning: false,
      lockOn: null,
      lastDay: false,
      payUrl: null,
      amount: null,
      note: null,
      billTo: null,
      buildPrice: null,
      claimPending: false,
      claimedAt: null,
      claimedBy: null,
      paid: false,
    };
  }
}
