import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { loadInvoice } from "@/lib/billing-invoice";
import { isSupabaseConfigured } from "@/lib/data";
import { requestNow } from "@/lib/request-now";
import { AdminPage } from "../../Chrome";
import { INVOICE_PRINT_CSS, InvoiceCard } from "../InvoiceCard";
import { PrintButton } from "../receipt/PrintButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice", robots: { index: false } };

/** The venue's invoice, to read, print or save as a PDF before paying. Any admin. */
export default async function InvoicePage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser({ evenIfLocked: true }))) redirect("/admin/sign-in?next=/admin/billing/invoice");
  const invoice = await loadInvoice(await requestNow());
  if (!invoice) {
    return (
      <AdminPage title="Invoice" intro="There's no invoice right now.">
        <Link href="/admin/billing" className="text-sm text-bone underline underline-offset-4">
          Back to Membership &amp; billing
        </Link>
      </AdminPage>
    );
  }
  return (
    <AdminPage title="Invoice" intro={`Invoice ${invoice.no} for ${invoice.venue}.`} action={<PrintButton />}>
      <style>{INVOICE_PRINT_CSS}</style>
      <InvoiceCard invoice={invoice} />
      {invoice.status !== "paid" && (
        <div className="mx-auto mt-5 flex w-full max-w-2xl flex-wrap items-center gap-3">
          <Link
            href="/admin/billing/pay"
            className="inline-flex min-h-12 items-center rounded-full bg-haze px-7 text-base font-black text-basement hover:opacity-90"
          >
            Pay {invoice.total} →
          </Link>
        </div>
      )}
    </AdminPage>
  );
}
