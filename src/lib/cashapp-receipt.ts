/**
 * Reading a Cash App "you received" receipt, forwarded to the site, to mark a
 * venue's payment as paid automatically. Pure, so it can be tested.
 *
 * Deliberately strict: it must look like Cash App, read as money coming IN
 * (not "you sent"), and show the exact amount due. Anything else is ignored
 * and the venue can still tap "I've paid" for a person to confirm.
 */

export type Receipt = { isCashApp: boolean; incoming: boolean; amounts: number[] };

const plain = (html: string | null | undefined) =>
  (html ?? "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

export function readReceipt(email: { subject?: string | null; text?: string | null; html?: string | null }): Receipt {
  const subject = (email.subject ?? "").replace(/^\s*(fwd?|fw)\s*:\s*/i, "");
  const body = `${email.text ?? ""} ${plain(email.html)}`;
  const all = `${subject}\n${body}`;
  const isCashApp = /cash\s?app|cash\.app|\bsquare\b/i.test(all);
  const said = (re: RegExp) => re.test(subject) || re.test(body);
  const incoming =
    said(/\b(sent you|paid you|you received|you've received|received \$|payment received|you got paid|you were paid)\b/i) &&
    !/\b(you sent|you paid)\b/i.test(subject);
  const amounts = [...all.matchAll(/\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g)].map((m) =>
    Number(m[1]!.replace(/,/g, "")),
  );
  return { isCashApp, incoming, amounts };
}

/** "$999" → 999; null when it isn't an amount. */
export function amountOf(text: string | null | undefined): number | null {
  const m = /\$?\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/.exec(text ?? "");
  return m ? Number(m[1]!.replace(/,/g, "")) : null;
}

/** A Cash App receipt for money in, of exactly the amount due. */
export function receiptPays(r: Receipt, due: number | null): boolean {
  return r.isCashApp && r.incoming && due !== null && r.amounts.some((a) => Math.abs(a - due) < 0.005);
}

/** The bare address out of "Name <a@b.com>". */
export function addressOf(from: string): string {
  const m = /<([^>]+)>/.exec(from);
  return (m ? m[1]! : from).trim().toLowerCase();
}
