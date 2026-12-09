import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

/**
 * The OPEN DECKS poster.
 *
 * Separate from the poster pipeline in src/lib: that one builds posts *about*
 * something and carries dates, names and calls to action. This carries the
 * name, the claim and the two marks, so all of its work is composition.
 *
 * The design is built on three deliberate breaks from a centered layout, because
 * centered type on a gradient is a template and reads as one:
 *
 *   - The records are real objects, cropped by the frame rather than sitting
 *     politely inside it. Three of them at very different scales, bleeding off
 *     three different edges, which is what gives the frame depth.
 *   - The wordmark is rotated off the horizontal and offset with a hard pink
 *     copy behind it — a deliberate misregistration, the way a screenprint
 *     that went through the press twice looks.
 *   - The claim runs vertically up the right edge, so the eye has to travel.
 *
 * Everything is measured rather than guessed: each line's real bounding box
 * comes back from resvg and the layout is built from it, so nothing hangs off
 * an edge when the canvas ratio changes.
 */

const ROOT = process.cwd();
const FONTS = join(ROOT, "src/assets/fonts");
const OUT = join(ROOT, "..", "brand", "graphics");

const B = {
  basement: "#0b0b0e",
  bone: "#ede9df",
  gold: "#e7b857",
  goldDeep: "#b88f38",
  haze: "#ff3eb5",
  hazeDeep: "#c22a89",
  acid: "#b8f135",
  reflection: "#5fb4ff",
};

const FONT_FILES = [
  join(FONTS, "ODDisplay-800.ttf"),
  join(FONTS, "ODDisplay-600.ttf"),
  join(FONTS, "ODMono-700.ttf"),
];

const dataUri = (p) =>
  `data:image/png;base64,${readFileSync(join(ROOT, p)).toString("base64")}`;

const WAREHOUSE = dataUri("public/warehouse-logo.png");
const EDM = dataUri("public/sponsors/denver-edm-friends.png");
const WH_RATIO = 486 / 1600;
const EDM_RATIO = 964 / 1290;

/** Real rendered size of a line, so the layout is built from facts. */
function measure(text, { family, weight, size, spacing }) {
  const probe = `<svg xmlns="http://www.w3.org/2000/svg" width="8000" height="2000"><text x="20" y="1200" font-family="${family}" font-weight="${weight}" font-size="${size}" letter-spacing="${spacing}">${text}</text></svg>`;
  const box = new Resvg(probe, {
    font: { fontFiles: FONT_FILES, loadSystemFonts: false },
  }).getBBox();
  if (!box) throw new Error(`could not measure "${text}"`);
  return { w: box.width, h: box.height };
}

/** Font size that makes `text` exactly `target` wide. */
function fitTo(text, target, opts) {
  const ref = 300;
  const { w, h } = measure(text, { ...opts, size: ref });
  const size = (ref * target) / w;
  return { size, cap: (h * size) / ref };
}

/**
 * A record, drawn as an object rather than suggested by a few rings.
 *
 * The parts that sell it are the ones that are easy to leave out: the groove
 * band stopping well short of the label, the single specular sweep across one
 * side only, and a rim light that separates the black disc from a black
 * background. Without that rim the whole thing disappears into the field.
 */
function disc({ id, cx, cy, r, label, tilt = 0, sheen = 0.5 }) {
  const grooveFrom = r * 0.30;
  const grooveTo = r * 0.965;
  const step = Math.max(2.4, r / 105);

  let grooves = "";
  for (let g = grooveFrom; g <= grooveTo; g += step) {
    const t = (g - grooveFrom) / (grooveTo - grooveFrom);
    // Denser and brighter toward the outside, the way light catches a record.
    const o = (0.09 + 0.30 * t).toFixed(3);
    grooves += `<circle cx="0" cy="0" r="${g.toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="${(r / 620).toFixed(2)}" opacity="${o}"/>`;
  }

  // A few brighter grooves break the even texture so it doesn't read as moiré.
  for (const f of [0.52, 0.64, 0.79, 0.9]) {
    grooves += `<circle cx="0" cy="0" r="${(r * f).toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="${(r / 300).toFixed(2)}" opacity="0.22"/>`;
  }

  return `
  <g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${tilt})">
    <circle cx="0" cy="0" r="${r.toFixed(1)}" fill="url(#vinyl_${id})"/>
    <g clip-path="url(#clipDisc_${id})">
      ${grooves}
      <rect x="${(-r).toFixed(1)}" y="${(-r).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 2).toFixed(1)}" fill="url(#sheen_${id})" opacity="${sheen}"/>
    </g>
    <circle cx="0" cy="0" r="${r.toFixed(1)}" fill="none" stroke="url(#rim_${id})" stroke-width="${(r / 150).toFixed(2)}"/>
    <circle cx="0" cy="0" r="${(r * 0.26).toFixed(1)}" fill="${label}"/>
    <circle cx="0" cy="0" r="${(r * 0.26).toFixed(1)}" fill="url(#labelShade_${id})"/>
    <circle cx="0" cy="0" r="${(r * 0.265).toFixed(1)}" fill="none" stroke="#000000" stroke-opacity="0.35" stroke-width="${(r / 200).toFixed(2)}"/>
    <circle cx="0" cy="0" r="${(r * 0.030).toFixed(1)}" fill="${B.basement}"/>
  </g>`;
}

function discDefs({ id, r, label, sheenAngle = 35 }) {
  const a = (sheenAngle * Math.PI) / 180;
  const x1 = (50 - Math.cos(a) * 50).toFixed(1);
  const y1 = (50 - Math.sin(a) * 50).toFixed(1);
  const x2 = (50 + Math.cos(a) * 50).toFixed(1);
  const y2 = (50 + Math.sin(a) * 50).toFixed(1);

  return `
    <radialGradient id="vinyl_${id}" cx="38%" cy="32%" r="78%">
      <stop offset="0%" stop-color="#24242c"/>
      <stop offset="55%" stop-color="#131318"/>
      <stop offset="100%" stop-color="#08080b"/>
    </radialGradient>
    <linearGradient id="sheen_${id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">
      <stop offset="0%" stop-color="${label}" stop-opacity="0"/>
      <stop offset="34%" stop-color="${label}" stop-opacity="0.30"/>
      <stop offset="46%" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="58%" stop-color="${label}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${label}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="rim_${id}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="45%" stop-color="${label}" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.10"/>
    </linearGradient>
    <radialGradient id="labelShade_${id}" cx="34%" cy="28%" r="82%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
      <stop offset="60%" stop-color="#000000" stop-opacity="0.05"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.38"/>
    </radialGradient>
    <clipPath id="clipDisc_${id}"><circle cx="0" cy="0" r="${r.toFixed(1)}"/></clipPath>`;
}

/** The spectrum bar field the site runs behind its sponsor plates. */
function bars({ x, y, w, h, count, seed = 1 }) {
  let out = "";
  const bw = w / count;
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const env =
      0.34 +
      0.3 * Math.sin(t * Math.PI * 2 * 3 + 0.6 + seed) +
      0.16 * Math.sin(t * Math.PI * 2 * 7 + 2.1);
    const jitter = Math.abs(Math.sin((i + seed) * 12.9898) * 43758.5453) % 1;
    const mag = Math.max(0.06, env * (0.4 + 0.8 * jitter));
    const bh = mag * h;
    out += `<rect x="${(x + i * bw).toFixed(1)}" y="${(y - bh / 2).toFixed(1)}" width="${(bw * 0.5).toFixed(1)}" height="${bh.toFixed(1)}" rx="${(bw * 0.2).toFixed(1)}" fill="url(#barInk)"/>`;
  }
  return out;
}

function svg({ w, h }) {
  const ratio = h / w;
  const cx = w / 2;
  const margin = Math.round(w * 0.07);
  const inner = w - margin * 2;

  // ---------------------------------------------------------------- type
  const display = { family: "OD Display", weight: 800, spacing: 4 };
  const tilt = -6.5;

  // The claim gets its own column up the right edge, so the wordmark stops
  // short of it instead of running underneath it.
  const rightCol = w * 0.105;
  const typeArea = w - margin - rightCol;
  const typeCx = margin + (typeArea - margin) / 2 + margin * 0.15;

  // Rotating a block makes it wider than the text it contains: the corners
  // swing out by the cap height times sin(tilt). Fitting to the raw column
  // width is what pushed the S of DECKS off the edge.
  const rad = (Math.abs(tilt) * Math.PI) / 180;
  const probe = fitTo("DECKS", typeArea - margin, display);
  const swing = probe.cap * Math.sin(rad);
  const wordWidth = (typeArea - margin - swing) / Math.cos(rad);

  const open = fitTo("OPEN", wordWidth, display);
  const decks = fitTo("DECKS", wordWidth, display);

  const claimSize = Math.round(w * 0.031);
  const claimSpacing = claimSize * 0.42;
  const claim = measure("BEST DJ IN DENVER", {
    family: "OD Mono",
    weight: 700,
    size: claimSize,
    spacing: claimSpacing,
  });

  // The wordmark block, rotated as a unit around its own middle.
  const gapLines = open.cap * 0.06;
  const blockH = open.cap + gapLines + decks.cap;
  const blockMidY = h * (ratio >= 1.4 ? 0.43 : 0.445);
  const openBase = blockMidY - blockH / 2 + open.cap;
  const decksBase = openBase + gapLines + decks.cap;
  const offset = w * 0.008; // misregistration distance

  // ---------------------------------------------------------------- discs
  const hero = { id: "a", cx: w * 1.16, cy: h * (ratio >= 1.4 ? 0.115 : 0.10), r: w * 0.62, label: B.gold, tilt: -12, sheen: 0.78 };
  const lower = { id: "b", cx: w * -0.04, cy: h * (ratio >= 1.4 ? 0.885 : 0.90), r: w * 0.37, label: B.haze, tilt: 18, sheen: 0.8 };
  const small = { id: "c", cx: w * 0.155, cy: h * (ratio >= 1.4 ? 0.075 : 0.05), r: w * 0.125, label: B.acid, tilt: 8, sheen: 0.9 };

  // ---------------------------------------------------------------- logos
  const whW = Math.round(w * 0.255);
  const whH = whW * WH_RATIO;
  const edmW = Math.round(w * 0.113);
  const edmH = edmW * EDM_RATIO;
  const logoGap = Math.round(w * 0.048);
  const logoRow = Math.max(whH, edmH);
  const logosW = whW + logoGap + edmW;
  const logoTop = h - margin - logoRow;
  const whX = margin;
  const edmX = whX + whW + logoGap;

  // Claim runs up the right edge, reading bottom-to-top.
  const claimX = w - margin * 0.55;
  const claimBottom = h - margin;

  const barY = decksBase + h * 0.055;

  const wordmark = (dx, dy, fill, opacity) => `
    <g transform="translate(${dx.toFixed(1)} ${dy.toFixed(1)})" opacity="${opacity}">
      <text x="${typeCx.toFixed(1)}" y="${openBase.toFixed(1)}" text-anchor="middle" font-family="OD Display" font-weight="800" font-size="${open.size.toFixed(1)}" letter-spacing="4" fill="${fill}">OPEN</text>
      <text x="${typeCx.toFixed(1)}" y="${decksBase.toFixed(1)}" text-anchor="middle" font-family="OD Display" font-weight="800" font-size="${decks.size.toFixed(1)}" letter-spacing="4" fill="${fill}">DECKS</text>
    </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    ${discDefs({ ...hero, sheenAngle: 28 })}
    ${discDefs({ ...lower, sheenAngle: 120 })}
    ${discDefs({ ...small, sheenAngle: 60 })}

    <radialGradient id="hazeBloom" cx="6%" cy="94%" r="80%">
      <stop offset="0%" stop-color="${B.haze}" stop-opacity="0.95"/>
      <stop offset="42%" stop-color="${B.hazeDeep}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${B.haze}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="acidBloom" cx="88%" cy="62%" r="62%">
      <stop offset="0%" stop-color="${B.acid}" stop-opacity="0.50"/>
      <stop offset="42%" stop-color="${B.acid}" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="${B.acid}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="goldBloom" cx="72%" cy="52%" r="58%">
      <stop offset="0%" stop-color="${B.gold}" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="${B.gold}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="blueBloom" cx="2%" cy="18%" r="44%">
      <stop offset="0%" stop-color="${B.reflection}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${B.reflection}" stop-opacity="0"/>
    </radialGradient>

    <linearGradient id="ink" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="40%" stop-color="${B.bone}"/>
      <stop offset="100%" stop-color="${B.gold}"/>
    </linearGradient>
    <linearGradient id="barInk" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${B.haze}" stop-opacity="0.9"/>
      <stop offset="55%" stop-color="${B.acid}" stop-opacity="0.75"/>
      <stop offset="100%" stop-color="${B.gold}" stop-opacity="0.6"/>
    </linearGradient>

    <!-- Halftone: the print texture, only ever in a corner so it reads as
         ink rather than wallpaper. -->
    <pattern id="halftone" width="${(w * 0.017).toFixed(1)}" height="${(w * 0.017).toFixed(1)}" patternUnits="userSpaceOnUse">
      <circle cx="${(w * 0.0085).toFixed(1)}" cy="${(w * 0.0085).toFixed(1)}" r="${(w * 0.0033).toFixed(1)}" fill="${B.bone}"/>
    </pattern>
    <linearGradient id="halftoneFade" x1="0%" y1="100%" x2="60%" y2="20%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <mask id="halftoneMask">
      <rect width="${w}" height="${h}" fill="url(#halftoneFade)"/>
    </mask>

    <pattern id="scan" width="3" height="3" patternUnits="userSpaceOnUse">
      <rect width="3" height="1" fill="#000000" opacity="0.30"/>
    </pattern>

    <!-- Grain. Rendered from noise rather than an image so it stays crisp at
         any canvas size and costs nothing to ship. -->
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="3" stitchTiles="stitch"/>
      <feColorMatrix type="saturate" values="0"/>
    </filter>

    <filter id="softGlow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="${(w * 0.02).toFixed(1)}"/>
    </filter>
  </defs>

  <rect width="${w}" height="${h}" fill="${B.basement}"/>
  <rect width="${w}" height="${h}" fill="url(#goldBloom)"/>
  <rect width="${w}" height="${h}" fill="url(#blueBloom)"/>

  ${disc(hero)}
  ${disc(small)}

  <rect width="${w}" height="${h}" fill="url(#acidBloom)" style="mix-blend-mode:screen"/>
  <rect width="${w}" height="${h}" fill="url(#hazeBloom)" style="mix-blend-mode:screen"/>

  ${disc(lower)}

  <!-- Spectrum, sitting under the type and cropped by the frame. -->
  <g opacity="0.55">
    ${bars({ x: -w * 0.05, y: barY, w: w * 1.1, h: h * 0.075, count: 96, seed: 3 })}
  </g>

  <!-- The wordmark: a soft glow, then the pink offset copy, then the ink.
       The offset is what makes it look printed rather than placed. -->
  <g transform="rotate(${tilt} ${typeCx.toFixed(1)} ${blockMidY.toFixed(1)})">
    <g filter="url(#softGlow)" opacity="0.45">${wordmark(0, 0, B.haze, 1)}</g>
    ${wordmark(-offset, offset * 1.4, B.haze, 0.75)}
    ${wordmark(offset * 0.5, -offset * 0.3, B.acid, 0.35)}
    ${wordmark(0, 0, "url(#ink)", 1)}
  </g>

  <!-- Claim, running up the right edge. -->
  <g transform="translate(${claimX.toFixed(1)} ${claimBottom.toFixed(1)}) rotate(-90)">
    <text x="0" y="0" font-family="OD Mono" font-weight="700" font-size="${claimSize}" letter-spacing="${claimSpacing.toFixed(1)}" fill="${B.acid}">BEST DJ IN DENVER</text>
    <rect x="${(claim.w + claimSize * 0.9).toFixed(1)}" y="${(-claimSize * 0.32).toFixed(1)}" width="${(w * 0.09).toFixed(1)}" height="${Math.max(2, w * 0.0028).toFixed(1)}" fill="${B.acid}" opacity="0.7"/>
  </g>

  <image xlink:href="${WAREHOUSE}" x="${whX}" y="${(logoTop + (logoRow - whH) / 2).toFixed(1)}" width="${whW}" height="${whH.toFixed(1)}"/>
  <image xlink:href="${EDM}" x="${edmX}" y="${(logoTop + (logoRow - edmH) / 2).toFixed(1)}" width="${edmW}" height="${edmH.toFixed(1)}"/>

  <rect width="${w}" height="${h}" fill="url(#halftone)" mask="url(#halftoneMask)" opacity="0.10" style="mix-blend-mode:overlay"/>
  <rect width="${w}" height="${h}" fill="url(#scan)" opacity="0.35"/>
  <rect width="${w}" height="${h}" filter="url(#grain)" opacity="0.13" style="mix-blend-mode:overlay"/>
</svg>`;
}

const SIZES = {
  square: { w: 1080, h: 1080 },
  feed: { w: 1080, h: 1350 },
  story: { w: 1080, h: 1920 },
};

mkdirSync(OUT, { recursive: true });

for (const [name, size] of Object.entries(SIZES)) {
  const png = new Resvg(svg(size), {
    fitTo: { mode: "width", value: size.w },
    font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: "OD Display" },
  })
    .render()
    .asPng();

  writeFileSync(join(OUT, `open-decks-${name}.png`), png);
  console.log(`${name.padEnd(7)} ${size.w}x${size.h}  ${(png.length / 1024).toFixed(0)} KB`);
}
console.log(`\n→ ${OUT}`);
