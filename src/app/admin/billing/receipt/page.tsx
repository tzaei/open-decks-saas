import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { readReceipt, receiptDate } from "@/lib/billing-receipt";
import { isSupabaseConfigured } from "@/lib/data";
import { AdminPage } from "../../Chrome";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipt", robots: { index: false } };

/** The venue's payment receipt, to read, print or save as a PDF. Any admin. */
export default async function ReceiptPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser({ evenIfLocked: true }))) redirect("/admin/sign-in?next=/admin/billing/receipt");
  const r = await readReceipt();

  if (!r) {
    return (
      <AdminPage title="Receipt" intro="There's no receipt yet. One is issued the moment the payment is marked paid.">
        <Link href="/admin/billing/pay" className="text-sm text-bone underline underline-offset-4">
          Go to Pay
        </Link>
      </AdminPage>
    );
  }

  return (
    <AdminPage title="Receipt" intro={r.voided ? "This receipt was voided." : "Keep this for your records."} action={<PrintButton />}>
      {/* Only the receipt prints: everything else on the page is hidden. */}
      <style>{`@media print { body * { visibility: hidden !important; } #receipt, #receipt * { visibility: visible !important; } #receipt { position: absolute; inset: 0 auto auto 0; width: 100%; background: #fff !important; color: #111 !important; border: none !important; } #receipt * { color: #111 !important; } #receipt .muted, #receipt .muted * { color: #555 !important; } #receipt .stamp { color: #3a7d00 !important; border-color: #3a7d00 !important; } html, body { background: #fff !important; } }`}</style>
      <article id="receipt" className="relative mx-auto w-full max-w-2xl rounded-2xl border border-bone/15 bg-basement/60 p-6 text-bone sm:p-8">
        {r.voided && (
          <span className="absolute right-6 top-6 rotate-12 rounded-md border-4 border-gold px-3 py-1 text-2xl font-black uppercase tracking-widest text-gold">
            Void
          </span>
        )}
        {!r.voided && (
          <span className="stamp absolute right-6 top-6 rotate-12 rounded-md border-4 border-acid px-3 py-1 text-2xl font-black uppercase tracking-widest text-acid">
            Paid
          </span>
        )}
        <p className="text-sm font-bold uppercase tracking-[0.2em]">Open Decks</p>
        <h2 className="mt-1 text-3xl font-black">Receipt</h2>
        <dl className="muted mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm text-bone-dim">
          <dt>Receipt no.</dt>
          <dd className="font-semibold text-bone">{r.no}</dd>
          <dt>Date paid</dt>
          <dd className="text-bone">{receiptDate(r.issuedAt)} (Mountain Time)</dd>
          <dt>Paid by</dt>
          <dd className="text-bone">{r.venue}</dd>
          <dt>Paid to</dt>
          <dd className="text-bone">{r.paidTo}</dd>
          <dt>Method</dt>
          <dd className="text-bone">{r.method}</dd>
        </dl>

        <table className="mt-6 w-full text-left text-sm">
          <thead className="muted border-b border-bone/20 text-xs uppercase tracking-wide text-bone-dim">
            <tr>
              <th className="py-2 font-semibold">Item</th>
              <th className="py-2 text-right font-semibold">Standard</th>
              <th className="py-2 text-right font-semibold">Paid</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-bone/10">
            {r.items.map((it) => (
              <tr key={it.name}>
                <td className="py-2.5 pr-3 align-top">
                  <span className="block font-semibold">{it.name}</span>
                  <span className="muted block text-xs text-bone-dim">{it.detail}</span>
                </td>
                <td className="muted py-2.5 text-right align-top text-bone-dim">{it.standard ? <s>{it.standard}</s> : "–"}</td>
                <td className="py-2.5 text-right align-top">
                  <span className="block font-bold">{it.price}</span>
                  {it.note && <span className="muted text-xs text-bone-dim">{it.note}</span>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-bone/30">
            <tr>
              <td className="py-3 text-base font-black">Total paid</td>
              <td className="muted py-3 text-right text-bone-dim">{r.standardTotal ? <s>{r.standardTotal}</s> : ""}</td>
              <td className="py-3 text-right text-xl font-black">{r.total}</td>
            </tr>
          </tfoot>
        </table>
        {r.savings && <p className="mt-2 text-base font-bold">You saved {r.savings}.</p>}
        <p className="muted mt-4 text-sm text-bone-dim">Covers: {r.covers}</p>
        <p className="muted mt-6 text-xs text-bone-dim">Thank you for being the founding venue on Open Decks.</p>
      </article>
    </AdminPage>
  );
}
