/** Quarter-Final results letters, rendered for a look. Sends nothing. */
import { writeFileSync } from "node:fs";
import { campaignHtml } from "../src/lib/email.ts";
import { parseBody } from "../src/lib/email-blocks.ts";
import { quarterFinalResultLetters, type QuarterFinalRow } from "../src/lib/quarter-final-results-email.ts";

const final = ["REFOCUZ", "DA RA", "DJ JT", "Dead Connection", "TY", "Degrees"];
const out = ["Evasive", "KAIZEN", "Bender", "Nocturnxl", "Fader Breaker", "Enve won", "ALTITUDE"];
const rows: QuarterFinalRow[] = [
  ...final.map((n) => ({ stageName: n, slug: "", email: "x", photoUrl: null, outcome: "final" as const })),
  ...out.map((n) => ({ stageName: n, slug: "", email: "x", photoUrl: null, outcome: "out" as const })),
];
const letters = quarterFinalResultLetters(rows);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
let body = "";
for (const [o, title, names] of [["final", "Top six · Final Remix", final], ["out", "Eliminated · thank you", out]] as const) {
  const l = letters.find((x) => x.outcome === o)!;
  const html = campaignHtml({ subject: l.subject, preheader: l.preheader, blocks: parseBody(l.paragraphs.join("\n\n")), cta: l.cta, banner: l.banner, photo: l.photo });
  body += `<section><h2>${title} (${names.length})</h2><p class=to>${names.map(esc).join(", ")}</p><p><b>Subject:</b> ${esc(l.subject)}<br><b>Preview line:</b> ${esc(l.preheader)}</p><p class=note>Example shown for ${esc(l.stageName)}. Each DJ gets their own name, and their photo on the real send.</p><iframe srcdoc="${esc(html)}"></iframe></section>`;
}
writeFileSync(process.argv[2]!, `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Quarter-Final emails</title><style>body{background:#0b0b0e;color:#ede9df;font-family:system-ui;max-width:760px;margin:0 auto;padding:16px}h1{font-size:1.4rem}h2{color:#e7b857;margin-top:36px}.to{color:#b8f135}.note{color:#a8a49b;font-size:.85rem}iframe{width:100%;height:1500px;border:1px solid #333;border-radius:8px;background:#000}</style><h1>Quarter-Final emails · draft</h1><p>Nothing has been sent.</p>${body}`);
console.log("wrote", process.argv[2]);
