import { writeFileSync } from "node:fs";
import { campaignHtml } from "../src/lib/email.ts";
import { parseBody } from "../src/lib/email-blocks.ts";
import { plan } from "./r4-results-plan.mts";
const { letters, already } = await plan();
const order = ["through", "saved", "out"] as const;
const NAMES = { through: "Through", saved: "Saved", out: "Eliminated" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
let list = "", samples = "";
for (const o of order) {
  const ls = letters.filter((l) => l.outcome === o);
  list += `<h3>${NAMES[o]} (${ls.length})</h3><p>${ls.map((l) => esc(l.stageName) + (l.to ? "" : " <b style='color:#ff3eb5'>(no email)</b>") + (l.to && already.has(l.to.toLowerCase()) ? " <i>(already sent)</i>" : "")).join(", ")}</p>`;
  const l = ls[0]; if (!l) continue;
  const html = campaignHtml({ subject: l.subject, preheader: l.preheader, blocks: parseBody(l.paragraphs.join("\n\n")), cta: l.cta, banner: l.banner, photo: l.photo });
  samples += `<section><h2>${NAMES[o]} · example: ${esc(l.stageName)}</h2><p><b>Subject:</b> ${esc(l.subject)}<br><b>Preview:</b> ${esc(l.preheader)}</p><iframe srcdoc="${esc(html)}"></iframe></section>`;
}
writeFileSync(process.argv[2]!, `<!doctype html><meta charset=utf-8><title>Round Four results emails</title><style>body{background:#0b0b0e;color:#ede9df;font-family:system-ui;max-width:760px;margin:0 auto;padding:16px}h2{color:#e7b857;margin-top:40px}h3{color:#b8f135;margin:14px 0 4px}iframe{width:100%;height:1600px;border:1px solid #333;border-radius:8px;background:#000}</style><h1>Round Four results emails</h1><p>${letters.length} letters. Nothing sent.</p>${list}${samples}`);
console.log(order.map((o) => `${o}: ${letters.filter((l) => l.outcome === o).length}`).join("  "), "| no email:", letters.filter((l) => !l.to).map((l) => l.stageName).join(", ") || "none", "| already sent:", letters.filter((l) => l.to && already.has(l.to.toLowerCase())).length);
