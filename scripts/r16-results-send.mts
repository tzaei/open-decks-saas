import { sendCampaignEmail } from "../src/lib/email.ts";
import { createSupabaseAdminClient } from "../src/lib/supabase/server.ts";
import { LEDGER, plan } from "./r16-results-plan.mts";

// Cloudflare in front of Resend refuses the default runtime user agent from here.
const realFetch = globalThis.fetch;
globalThis.fetch = (input: any, init: any = {}) => {
  const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
  if (String(input instanceof Request ? input.url : input).includes("resend.com")) headers.set("User-Agent", "curl/8.7.1");
  return realFetch(input, { ...init, headers });
};

const limit = Number(process.argv[2] ?? Infinity);
const supabase = createSupabaseAdminClient();
const { letters, already } = await plan();
let sent = 0; const failed: string[] = []; const skipped: string[] = [];
for (const l of letters) {
  if (sent >= limit) break;
  if (!l.to) { skipped.push(`${l.stageName}: no address`); continue; }
  const key = l.to.trim().toLowerCase();
  if (already.has(key)) { skipped.push(`${l.stageName}: already had one`); continue; }
  const r = await sendCampaignEmail({ to: l.to, subject: l.subject, preheader: l.preheader, paragraphs: l.paragraphs, cta: l.cta, banner: l.banner, photo: l.photo });
  if (r.sent) {
    sent++; already.add(key);
    await supabase.from("email_recipients").insert({ email: key, kind: LEDGER, subject: l.subject });
    console.log(`sent  ${l.outcome.padEnd(8)} ${l.stageName}`);
  } else { failed.push(`${l.stageName}: ${r.error}`); console.log(`FAIL  ${l.stageName}: ${r.error}`); }
  await new Promise((res) => setTimeout(res, 550));
}
console.log(JSON.stringify({ sent, failed, skipped }));
