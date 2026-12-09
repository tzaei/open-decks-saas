/** The payment lock's date rule, on its own so it can be tested (see billing-lock.ts). */

/** Whether a lock date has arrived (Denver), and how to say it. Pure. */
export function lockDate(
  ymd: string | null,
  nowMs: number,
): { due: boolean; words: string | null; lastDay?: boolean } {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return { due: false, words: null };
  const today = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
  const words = new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  // "Due by Thu, Nov 19" means by the end of that day: it locks the day after.
  // lastDay: today is that day, the final day to pay before the lock.
  return { due: today > ymd, words, lastDay: today === ymd };
}

/** Which payment service a pay link goes to, and how to say it. Pure. */
export function payProvider(url: string | null | undefined): {
  kind: "stripe" | "square" | "cashapp" | "other" | "none";
  /** "Stripe", "Square", "Cash App" or "the Open Decks team". */
  name: string;
  /** The Pay button's words, e.g. "Pay invoice $349". */
  button: (amount: string | null) => string;
  /** One line under the button. */
  hint: string;
} {
  if (!url) return { kind: "none", name: "the Open Decks team", button: () => "Contact us to pay", hint: "" };
  if (/(^|\.)stripe\.com$/i.test(new URL(url).hostname)) {
    return {
      kind: "stripe",
      name: "Stripe",
      button: (a) => (a ? `Pay invoice (${a}) →` : "Pay invoice →"),
      hint: "Opens a secure Stripe payment page: card, Apple Pay, Google Pay, Cash App Pay or bank transfer. Stripe emails you a receipt.",
    };
  }
  if (/(^|\.)square(up)?\.(com|link)\b|square\.link/i.test(new URL(url).hostname)) {
    return {
      kind: "square",
      name: "Square",
      button: (a) => (a ? `Pay invoice (${a}) →` : "Pay invoice →"),
      hint: "Opens a secure Square payment page: card, Apple Pay, Google Pay, Cash App Pay or bank transfer. Square emails you a receipt.",
    };
  }
  if (/cash\.app$/i.test(new URL(url).hostname)) {
    return {
      kind: "cashapp",
      name: "Cash App",
      button: (a) => (a ? `Pay ${a} with Cash App →` : "Pay with Cash App →"),
      hint: "Opens Cash App to pay the Open Decks team, with the amount filled in.",
    };
  }
  return { kind: "other", name: "the Open Decks team", button: (a) => (a ? `Pay ${a} →` : "Pay →"), hint: "Opens the payment page." };
}

/**
 * A Stripe payment link tagged with the venue it's for
 * (?client_reference_id=the-warehouse), so the payment Stripe reports back
 * names the venue and can only count for it. Other links are left alone.
 */
export function withVenueRef(url: string | null, venueRef: string | null): string | null {
  if (!url || !venueRef) return url;
  try {
    const u = new URL(url);
    if (!/(^|\.)stripe\.com$/i.test(u.hostname) || !u.hostname.startsWith("buy.")) return url;
    if (!u.searchParams.has("client_reference_id")) u.searchParams.set("client_reference_id", venueRef);
    return u.toString();
  } catch {
    return url;
  }
}

/** "The Warehouse" → "the-warehouse": what a payment names a venue by. */
export function venueSlug(name: string | null | undefined): string | null {
  const s = (name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return s || null;
}
