"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { readBillingLock } from "@/lib/billing-lock";
import { isPlatformOwner, loadMembership } from "@/lib/membership";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type BillingResult = { ok: boolean; message: string };

async function setCopy(rows: Record<string, string | null>) {
  const supabase = createSupabaseAdminClient();
  const set = Object.entries(rows).filter(([, v]) => v !== null) as [string, string][];
  const clear = Object.entries(rows).filter(([, v]) => v === null).map(([k]) => k);
  if (set.length) {
    const { error } = await supabase.from("site_copy").upsert(set.map(([key, value]) => ({ key, value })), { onConflict: "venue_id,key" });
    if (error) throw new Error(error.message);
  }
  if (clear.length) await supabase.from("site_copy").delete().in("key", clear);
}

function refresh() {
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/billing");
}

/**
 * A venue admin says they've paid. Pauses the lock for 48 hours and emails
 * the Open Decks team to check and confirm.
 */
export async function reportPaid(_prev: BillingResult | null, _form: FormData): Promise<BillingResult> {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user) return { ok: false, message: "Not signed in." };
  const lock = await readBillingLock();
  if (lock.paid) return { ok: true, message: "It's already marked as paid. Thank you!" };
  if (lock.claimPending) return { ok: true, message: "Thanks, we already have it. The Open Decks team is confirming it." };

  const by = user.email ?? "A venue admin";
  await setCopy({ "billing.claimed_at": new Date().toISOString(), "billing.claimed_by": by });
  await recordAudit("dj.update", { billing: "reported paid", amount: lock.amount, by }, user);

  // Tell the Open Decks team (accounts marked platform: owner), from the site's own email.
  try {
    const supabase = createSupabaseAdminClient();
    const { data } = await supabase.auth.admin.listUsers({ perPage: 1000 });
    const team = (data?.users ?? []).filter((u) => isPlatformOwner(u) && u.email).map((u) => u.email!);
    if (team.length) {
      const membership = await loadMembership();
      const { paymentReportedS2 } = await import("@/lib/email-s2");
      const { sendAutomaticS2 } = await import("@/lib/email");
      const message = paymentReportedS2({ venue: membership?.venueName ?? "The venue", amount: lock.amount, by });
      for (const to of team) await sendAutomaticS2(to, message);
    }
  } catch (e) {
    console.error("payment reported email failed:", e);
  }

  refresh();
  return { ok: true, message: "Thank you! The Open Decks team will confirm it shortly. Nothing locks while they check." };
}

/** The Open Decks team confirms the payment arrived: the banner and the lock go for good. */
export async function markPaid(_prev: BillingResult | null, _form: FormData): Promise<BillingResult> {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user || !isPlatformOwner(user)) return { ok: false, message: "Only the Open Decks team can confirm a payment." };
  const lock = await readBillingLock();
  const { setPaid } = await import("@/lib/billing-paid");
  await setPaid(true, user.email ?? "Open Decks team");
  await recordAudit("dj.update", { billing: "marked paid", amount: lock.amount }, user);
  refresh();
  return { ok: true, message: "Marked as paid. The banner and the lock are gone." };
}

/** The Open Decks team checked and nothing arrived: the hold ends and the deadline applies again. */
export async function notReceived(_prev: BillingResult | null, _form: FormData): Promise<BillingResult> {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user || !isPlatformOwner(user)) return { ok: false, message: "Only the Open Decks team can do that." };
  await setCopy({ "billing.claimed_at": null, "billing.claimed_by": null });
  await recordAudit("dj.update", { billing: "payment not received" }, user);
  refresh();
  return { ok: true, message: "Cleared. The payment-due banner and deadline apply again." };
}

/**
 * The Open Decks team sets up the automatic Cash App check: tells Resend to
 * send received emails to the site (once), and finds the account's receiving
 * domain if Resend lists it. Safe to run again.
 */
export async function setupCashAppCheck(_prev: BillingResult | null, form: FormData): Promise<BillingResult> {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user || !isPlatformOwner(user)) return { ok: false, message: "Only the Open Decks team can do that." };
  if (!process.env.RESEND_API_KEY) return { ok: false, message: "The site's email key isn't set." };
  const { Resend } = await import("resend");
  const { venueBrand } = await import("@/lib/brand-server");
  const S2_SITE = (await venueBrand()).site;
  const resend = new Resend(process.env.RESEND_API_KEY);
  const endpoint = `${S2_SITE}/api/billing/inbound`;

  const typed = String(form.get("domain") ?? "").trim().toLowerCase().replace(/^.*@/, "");
  if (typed) {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(typed)) return { ok: false, message: "That doesn't look like a domain. Paste the part after the @." };
    await setCopy({ "billing.inbound_domain": typed });
  }

  const { data: hooks, error: listError } = await resend.webhooks.list();
  if (listError) return { ok: false, message: `Resend said: ${listError.message}` };
  const existing = (hooks?.data ?? []).find((h) => h.endpoint === endpoint);
  if (!existing) {
    const { error } = await resend.webhooks.create({ endpoint, events: ["email.received"] });
    if (error) return { ok: false, message: `Couldn't connect Resend: ${error.message}` };
  }

  if (!typed) {
    const { data: domains } = await resend.domains.list();
    const managed = (domains?.data ?? []).find((d) => d.name.endsWith(".resend.app"));
    if (managed) await setCopy({ "billing.inbound_domain": managed.name });
  }
  await recordAudit("dj.update", { billing: "Cash App check set up", endpoint }, user);
  refresh();
  return { ok: true, message: existing ? "Already connected. All set." : "Connected: Resend now sends received emails to the site." };
}

/** Undo a "paid" that was wrong (marked by hand or by a receipt). */
export async function undoPaid(_prev: BillingResult | null, _form: FormData): Promise<BillingResult> {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user || !isPlatformOwner(user)) return { ok: false, message: "Only the Open Decks team can do that." };
  const { setPaid } = await import("@/lib/billing-paid");
  await setPaid(false, "undo");
  await recordAudit("dj.update", { billing: "paid undone" }, user);
  refresh();
  return { ok: true, message: "Undone. The payment is due again, with the same deadline." };
}

/**
 * For the Open Decks team: save the venue's Stripe signing secret (whsec_…)
 * so Stripe payments mark the venue paid by themselves. Kept sealed in the
 * database (see sealSecret), never shown again. An empty box disconnects.
 */
export async function saveStripeSecret(_prev: BillingResult | null, form: FormData): Promise<BillingResult> {
  const user = await getAdminUser({ evenIfLocked: true });
  if (!user || !isPlatformOwner(user)) return { ok: false, message: "Only the Open Decks team can do that." };
  const typed = String(form.get("secret") ?? "").trim();
  if (form.get("disconnect") === "1") {
    await setCopy({ "billing.stripe_secret": null, "billing.stripe_last": null });
    await recordAudit("dj.update", { billing: "Stripe disconnected" }, user);
    refresh();
    return { ok: true, message: "Disconnected. Stripe payments won't mark anything paid now." };
  }
  if (!/^whsec_[A-Za-z0-9]{16,}$/.test(typed)) {
    return { ok: false, message: "That isn't a signing secret. It starts with whsec_ (Stripe → the webhook → Signing secret → Reveal)." };
  }
  const { sealSecret } = await import("@/lib/crypto");
  await setCopy({ "billing.stripe_secret": sealSecret(typed) });
  await recordAudit("dj.update", { billing: "Stripe connected" }, user);
  refresh();
  return { ok: true, message: "Connected. The next Stripe payment marks it paid by itself." };
}
