import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Marking a venue's payment paid (or undoing it): the one place that writes
 * it, used by the Open Decks team's button and by the Cash App receipt check.
 */
export async function setPaid(paid: boolean, via: string): Promise<void> {
  const supabase = createSupabaseAdminClient();
  if (paid) {
    // A numbered receipt, issued now and emailed (see billing-receipt.ts).
    const { issueReceipt, receiptDate } = await import("./billing-receipt");
    const receipt = await issueReceipt();
    try {
      const { data: main } = await supabase.from("site_copy").select("value").eq("key", "admin.main_email").maybeSingle();
      const to = [...new Set([((main?.value as string | null) ?? "").trim().toLowerCase(), ...(await teamEmails())].filter(Boolean))];
      const { paymentReceiptS2 } = await import("./email-s2");
      const { sendAutomaticS2 } = await import("./email");
      const message = paymentReceiptS2({ receipt, when: receiptDate(receipt.issuedAt) });
      for (const address of to) await sendAutomaticS2(address, message);
    } catch (e) {
      console.error("receipt email failed:", e);
    }
    await supabase.from("site_copy").upsert(
      [
        { key: "billing.lock", value: "paid" },
        { key: "billing.paid_at", value: new Date().toISOString() },
        { key: "billing.paid_via", value: via },
      ],
      { onConflict: "venue_id,key" },
    );
    await supabase.from("site_copy").delete().in("key", ["billing.claimed_at", "billing.claimed_by"]);
  } else {
    const { voidReceipt } = await import("./billing-receipt");
    await voidReceipt();
    await supabase.from("site_copy").upsert([{ key: "billing.lock", value: "warn" }], { onConflict: "venue_id,key" });
    await supabase.from("site_copy").delete().in("key", ["billing.paid_at", "billing.paid_via"]);
  }
}

/** Emails of the Open Decks team (accounts marked platform: owner). */
export async function teamEmails(): Promise<string[]> {
  const { isPlatformOwner } = await import("./membership");
  const { data } = await createSupabaseAdminClient().auth.admin.listUsers({ perPage: 1000 });
  return (data?.users ?? []).filter((u) => isPlatformOwner(u) && u.email).map((u) => u.email!.toLowerCase());
}
