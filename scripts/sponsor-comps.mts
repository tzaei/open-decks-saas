/**
 * Visual comps for the sponsor placement.
 *
 * Four different answers to "where do sponsors live on this page", drawn at
 * banner proportions so the composition can be judged before any of it is
 * built. Sponsor names are set in the site's own display face as STAND-INS —
 * the real logos are supplied artwork and will replace them.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

const OUT = process.env.OUT_DIR ?? "/tmp";
const FONTS = ["ODDisplay-800.ttf", "ODDisplay-600.ttf", "ODMono-700.ttf"]
  .map((f) => join(process.cwd(), "src/assets/fonts", f));
const W = 1240, H = 300;
const BASEMENT = "#0b0b0e", BONE = "#ede9df", DIM = "#a8a49b";
const GOLD = "#e7b857", HAZE = "#ff3eb5", ACID = "#b8f135", BLUE = "#5fb4ff";

const label = (x: number, y: number, t: string, fill = DIM, size = 13, track = 4) =>
  `<text x="${x}" y="${y}" font-family="OD Mono" font-size="${size}" letter-spacing="${track}" fill="${fill}">${t}</text>`;
const name = (x: number, y: number, t: string, size = 40, fill = BONE, anchor = "start") =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="OD Display" font-size="${size}" letter-spacing="1" fill="${fill}">${t}</text>`;

// A — scrolling marquee strip
const A = `
<rect width="${W}" height="${H}" fill="${BASEMENT}"/>
<rect x="0" y="118" width="${W}" height="64" fill="#141419"/>
<rect x="0" y="118" width="${W}" height="1.5" fill="${GOLD}" opacity="0.5"/>
<rect x="0" y="180.5" width="${W}" height="1.5" fill="${GOLD}" opacity="0.5"/>
${[0, 1, 2].map((i) => `
  ${label(40 + i * 420, 157, "SPONSORED BY", GOLD, 12, 5)}
  ${name(190 + i * 420, 162, "ASPEN VODKA", 26)}
  <circle cx="${330 + i * 420}" cy="150" r="2.5" fill="${HAZE}"/>
  ${name(350 + i * 420, 162, "WHITE CLAW", 26)}
`).join("")}
<rect x="0" y="118" width="90" height="64" fill="url(#fadeL)"/>
<rect x="${W - 90}" y="118" width="90" height="64" fill="url(#fadeR)"/>
${label(40, 62, "A — MARQUEE STRIP", BONE, 15, 5)}
${label(40, 88, "SCROLLS SLOWLY, FOREVER. SITS BETWEEN SECTIONS.", DIM, 11, 3)}
${label(40, 232, "PAUSES ON REDUCED-MOTION", ACID, 10, 3)}
<defs>
<linearGradient id="fadeL" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#141419"/><stop offset="100%" stop-color="#141419" stop-opacity="0"/></linearGradient>
<linearGradient id="fadeR" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#141419" stop-opacity="0"/><stop offset="100%" stop-color="#141419"/></linearGradient>
</defs>`;

// B — back-bar shelf, lit from behind
const B = `
<defs>
<radialGradient id="shelfGlow" cx="50%" cy="100%" r="70%">
  <stop offset="0%" stop-color="${GOLD}" stop-opacity="0.35"/>
  <stop offset="100%" stop-color="${GOLD}" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="${BASEMENT}"/>
<rect x="0" y="96" width="${W}" height="130" fill="url(#shelfGlow)"/>
<rect x="120" y="196" width="${W - 240}" height="3" fill="${GOLD}" opacity="0.75"/>
<rect x="120" y="199" width="${W - 240}" height="18" fill="#000" opacity="0.5"/>
${label(W / 2 - 62, 128, "POURED BY", GOLD, 12, 6)}
${name(W / 2 - 40, 182, "ASPEN VODKA", 38, BONE, "end")}
<rect x="${W / 2 - 16}" y="150" width="2" height="34" fill="${GOLD}" opacity="0.4"/>
${name(W / 2 + 40, 182, "WHITE CLAW", 38, BONE, "start")}
${label(40, 62, "B — BACK-BAR SHELF", BONE, 15, 5)}
${label(40, 88, "LIT FROM BEHIND, LIKE BOTTLES ON THE BACK BAR. GLOW BREATHES.", DIM, 11, 3)}`;

// C — sponsors printed on a record label
const C = `
<defs>
<radialGradient id="lab"><stop offset="0%" stop-color="#3a2f1e"/><stop offset="100%" stop-color="#17120b"/></radialGradient>
<radialGradient id="vin"><stop offset="0%" stop-color="#15151b"/><stop offset="100%" stop-color="#08080b"/></radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="${BASEMENT}"/>
<g transform="translate(200 150)">
  <circle r="86" fill="url(#vin)"/>
  ${Array.from({ length: 14 }, (_, i) => `<circle r="${84 - i * 3.4}" fill="none" stroke="#000" stroke-opacity="0.35" stroke-width="1"/>`).join("")}
  <circle r="36" fill="url(#lab)"/>
  <circle r="36" fill="none" stroke="${GOLD}" stroke-opacity="0.6" stroke-width="1.4"/>
  <text y="-6" text-anchor="middle" font-family="OD Mono" font-size="8" letter-spacing="1.5" fill="${GOLD}">SPONSORED</text>
  <text y="6" text-anchor="middle" font-family="OD Mono" font-size="8" letter-spacing="1.5" fill="${GOLD}">BY</text>
  <circle r="3" fill="${BASEMENT}"/>
</g>
${name(330, 132, "ASPEN VODKA", 40)}
${name(330, 182, "WHITE CLAW", 40)}
${label(330, 214, "TURNS SLOWLY, LIKE THE HERO RECORD", DIM, 11, 3)}
${label(40, 62, "C — SPONSOR LABEL", BONE, 15, 5)}
${label(40, 88, "A SECOND RECORD. THE ONE PLACE A LOGO BELONGS ON A DECK.", DIM, 11, 3)}`;

// D — neon sign on the wall
const D = `
<defs>
<filter id="neon" x="-50%" y="-50%" width="200%" height="200%">
  <feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter>
<radialGradient id="wall" cx="50%" cy="60%" r="70%">
  <stop offset="0%" stop-color="${HAZE}" stop-opacity="0.16"/><stop offset="100%" stop-color="${HAZE}" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="${BASEMENT}"/>
<rect width="${W}" height="${H}" fill="url(#wall)"/>
<g filter="url(#neon)">
  ${label(W / 2 - 58, 116, "SPONSORED BY", HAZE, 13, 6)}
  ${name(W / 2, 176, "ASPEN VODKA", 46, HAZE, "middle")}
  ${name(W / 2, 216, "WHITE CLAW", 34, BLUE, "middle")}
</g>
<rect x="${W / 2 - 210}" y="92" width="420" height="150" rx="10" fill="none" stroke="${BONE}" stroke-opacity="0.14"/>
${label(40, 62, "D — NEON SIGN", BONE, 15, 5)}
${label(40, 88, "HUNG ON THE WALL. FLICKERS ONCE ON LOAD, THEN HOLDS.", DIM, 11, 3)}`;

const opts = { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: "OD Display" } };
for (const [key, body] of Object.entries({ A, B, C, D })) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${body}</svg>`;
  writeFileSync(`${OUT}/sponsor-${key}.png`, new Resvg(svg, opts).render().asPng());
  console.log("comp", key);
}
