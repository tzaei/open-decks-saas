import type { Invoice } from "@/lib/billing-invoice";

const STAMP: Record<Invoice["status"], { word: string; cls: string }> = {
  due: { word: "Due", cls: "border-gold text-gold" },
  overdue: { word: "Overdue", cls: "border-gold text-gold" },
  pending: { word: "Confirming", cls: "border-bone/60 text-bone" },
  paid: { word: "Paid", cls: "stamp-paid border-acid text-acid" },
};

/**
 * The invoice document: the same card on the payment screen and the
 * printable invoice page. Prints clean on white (see the page's print styles).
 */
export function InvoiceCard({ invoice: inv }: { invoice: Invoice }) {
  const stamp = STAMP[inv.status];
  return (
    <article id="invoice" className="relative mx-auto w-full max-w-2xl rounded-2xl border border-bone/15 bg-basement/60 p-6 text-bone sm:p-8">
      <span className={`stamp absolute right-6 top-6 rotate-12 rounded-md border-4 px-3 py-1 text-xl font-black uppercase tracking-widest ${stamp.cls}`}>
        {stamp.word}
      </span>
      <p className="text-sm font-bold uppercase tracking-[0.2em]">Open Decks</p>
      <h2 className="mt-1 text-3xl font-black">Invoice</h2>

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <dl className="muted grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-sm text-bone-dim">
          <dt>Invoice no.</dt>
          <dd className="font-semibold text-bone">{inv.no}</dd>
          {inv.issued && (
            <>
              <dt>Issued</dt>
              <dd className="text-bone">{inv.issued}</dd>
            </>
          )}
          {inv.due && (
            <>
              <dt>Due</dt>
              <dd className="font-semibold text-bone">By end of {inv.due}</dd>
            </>
          )}
        </dl>
        <dl className="muted grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-sm text-bone-dim">
          <dt>Bill to</dt>
          <dd className="font-semibold text-bone">{inv.venue}</dd>
          <dt>From</dt>
          <dd className="text-bone">{inv.from}</dd>
        </dl>
      </div>

      <table className="mt-6 w-full text-left text-sm">
        <thead className="muted border-b border-bone/20 text-xs uppercase tracking-wide text-bone-dim">
          <tr>
            <th className="py-2 font-semibold">Description</th>
            <th className="py-2 text-right font-semibold">Standard</th>
            <th className="py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-bone/10">
          {inv.items.map((it) => (
            <tr key={it.name}>
              <td className="py-2.5 pr-3 align-top">
                <span className="block font-semibold">{it.name}</span>
                <span className="muted block text-xs text-bone-dim">{it.detail}</span>
              </td>
              <td className="muted py-2.5 pr-3 text-right align-top text-bone-dim">{it.standard ? <s>{it.standard}</s> : "–"}</td>
              <td className={`py-2.5 text-right align-top font-bold ${it.waived ? "text-acid" : ""}`}>{it.amount}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-bone/30">
          <tr>
            <td className="py-3 text-base font-black">{inv.status === "paid" ? "Total paid" : "Total due"}</td>
            <td className="muted py-3 pr-3 text-right text-bone-dim">{inv.standardTotal ? <s>{inv.standardTotal}</s> : ""}</td>
            <td className="py-3 text-right text-2xl font-black">{inv.total}</td>
          </tr>
        </tfoot>
      </table>
      {inv.savings && <p className="mt-2 text-base font-bold">Founding venue savings: {inv.savings}</p>}

      <div className="muted mt-5 rounded-xl border border-bone/10 px-4 py-3 text-sm text-bone-dim">
        <p className="font-semibold text-bone">How to pay</p>
        <p className="mt-0.5">
          {inv.method === "Square" || inv.method === "Stripe"
            ? `Pay ${inv.total} through ${inv.method}'s secure payment page (card, Apple Pay, Google Pay, Cash App Pay or bank transfer)`
            : inv.method === "Cash App"
              ? `Pay ${inv.total} with Cash App`
              : `Pay ${inv.total} to ${inv.method}`}
          {inv.due ? ` by the end of ${inv.due}` : ""}.{" "}
          {inv.method === "Stripe"
            ? "It shows as paid as soon as the payment goes through."
            : "Once you've paid, allow up to 24 hours for it to show as paid."}
        </p>
      </div>
      <p className="muted mt-5 text-xs text-bone-dim">Thank you for being the founding venue on Open Decks.</p>
    </article>
  );
}

/** Print only the invoice, on white. */
export const INVOICE_PRINT_CSS = `@media print { body * { visibility: hidden !important; } #invoice, #invoice * { visibility: visible !important; } #invoice { position: absolute; inset: 0 auto auto 0; width: 100%; background: #fff !important; border: none !important; } #invoice * { color: #111 !important; } #invoice .muted, #invoice .muted * { color: #555 !important; } #invoice .stamp { color: #9a6b00 !important; border-color: #9a6b00 !important; } #invoice .stamp-paid { color: #3a7d00 !important; border-color: #3a7d00 !important; } html, body { background: #fff !important; } }`;
