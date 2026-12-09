/**
 * The room, drawn as line art.
 *
 * Posters that are only ever "a record and some type" start to look like each
 * other by the third week. These are the other objects in the booth and the
 * room around it, drawn in the same industrial idiom as the rest of the system:
 * thin bone strokes on the dark, one accent stroke picking out the part that
 * moves or lights up, never filled shapes competing with the record.
 *
 * The bingo ball is the one that isn't generic DJ clip-art — it's this
 * competition's own format, where your name goes on a ball and gets drawn.
 *
 * Everything is drawn inside a 100 × 100 box and placed by transform, so a
 * caller only decides what, where, and how big.
 */

import { BRAND } from "./post-art";

export type ObjectKind =
  | "headphones"
  | "deck"
  | "mixer"
  | "crate"
  | "cable"
  | "tonearm"
  | "cassette"
  | "speaker"
  | "microphone"
  | "waveform"
  | "notes"
  | "bingoBall"
  | "discoBall"
  | "parCan"
  | "eq"
  | "sleeve"
  | "bpm";

export const OBJECT_KINDS: ObjectKind[] = [
  "headphones", "deck", "mixer", "crate", "cable", "tonearm", "cassette",
  "speaker", "microphone", "waveform", "notes", "bingoBall", "discoBall",
  "parCan", "eq", "sleeve", "bpm",
];

export type ObjectPlacement = {
  kind: ObjectKind;
  /** Center, as a fraction of the frame. */
  cx: number;
  cy: number;
  /** Box size in pixels — the art is drawn inside a square this wide. */
  size: number;
  rotate?: number;
  opacity?: number;
  /** The one part that gets the accent stroke. */
  accent?: string;
};

const n = (v: number) => Number(v.toFixed(2));

let uid = 0;
const nextId = () => `o${(uid = (uid + 1) % 10000).toString(36)}`;

/** The 100 × 100 line drawings. Stroke widths are in that same space. */
function art(kind: ObjectKind, accent: string, id: string): string {
  const line = `fill="none" stroke="${BRAND.bone}" stroke-opacity="0.55" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"`;
  const faint = `fill="none" stroke="${BRAND.bone}" stroke-opacity="0.28" stroke-width="1.2" stroke-linecap="round"`;
  const hot = `fill="none" stroke="${accent}" stroke-opacity="0.9" stroke-width="1.8" stroke-linecap="round"`;
  const hotFill = `fill="${accent}" fill-opacity="0.85"`;

  switch (kind) {
    case "headphones": {
      // Rendered rather than outlined: moulded plastic with a lit edge, the
      // same vocabulary as the record — gradients for form, a rim highlight for
      // the light source, a shadow underneath so it sits on something.
      const cup = (cx: number, mirrored: boolean) => `
<g transform="translate(${cx} 62)${mirrored ? " scale(-1 1)" : ""}">
  <ellipse cx="0" cy="3" rx="17" ry="21" fill="#000" fill-opacity="0.55"/>
  <rect x="-16" y="-20" width="32" height="42" rx="15" fill="url(#${id}shell)"/>
  <rect x="-16" y="-20" width="32" height="42" rx="15" fill="none" stroke="url(#${id}edge)" stroke-width="1.6"/>
  <ellipse cx="1" cy="1" rx="10.5" ry="14.5" fill="url(#${id}pad)"/>
  <ellipse cx="1" cy="1" rx="10.5" ry="14.5" fill="none" stroke="#000" stroke-opacity="0.5" stroke-width="1.1"/>
  <path d="M-13 -12 A15 17 0 0 0 -13 14" fill="none" stroke="${accent}" stroke-opacity="0.85" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M-9 -13 A12 15 0 0 0 -9 13" fill="none" stroke="#fff" stroke-opacity="0.16" stroke-width="1.4" stroke-linecap="round"/>
</g>`;
      return `
<defs>
  <linearGradient id="${id}shell" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#3a3a46"/>
    <stop offset="45%" stop-color="#1c1c24"/>
    <stop offset="100%" stop-color="#0d0d12"/>
  </linearGradient>
  <linearGradient id="${id}edge" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="${BRAND.bone}" stop-opacity="0.5"/>
    <stop offset="60%" stop-color="${BRAND.bone}" stop-opacity="0.06"/>
    <stop offset="100%" stop-color="${accent}" stop-opacity="0.4"/>
  </linearGradient>
  <radialGradient id="${id}pad" cx="38%" cy="30%">
    <stop offset="0%" stop-color="#2a2a34"/>
    <stop offset="70%" stop-color="#111116"/>
    <stop offset="100%" stop-color="#05050a"/>
  </radialGradient>
  <linearGradient id="${id}band" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#43434f"/>
    <stop offset="55%" stop-color="#20202a"/>
    <stop offset="100%" stop-color="#0b0b10"/>
  </linearGradient>
</defs>
<path d="M17 60 A33 36 0 0 1 83 60" fill="none" stroke="#000" stroke-opacity="0.5" stroke-width="13" stroke-linecap="round"/>
<path d="M17 60 A33 36 0 0 1 83 60" fill="none" stroke="url(#${id}band)" stroke-width="10" stroke-linecap="round"/>
<path d="M18 55 A33 36 0 0 1 82 55" fill="none" stroke="${BRAND.bone}" stroke-opacity="0.22" stroke-width="2" stroke-linecap="round"/>
<path d="M20 46 A31 33 0 0 1 80 46" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.6" stroke-linecap="round"/>
<rect x="13" y="46" width="8" height="16" rx="3" fill="url(#${id}band)" stroke="${BRAND.bone}" stroke-opacity="0.25" stroke-width="0.8"/>
<rect x="79" y="46" width="8" height="16" rx="3" fill="url(#${id}band)" stroke="${BRAND.bone}" stroke-opacity="0.25" stroke-width="0.8"/>
${cup(17, false)}
${cup(83, true)}
<path d="M14 84 C8 98 30 100 26 116" fill="none" stroke="#000" stroke-opacity="0.5" stroke-width="4.5" stroke-linecap="round"/>
<path d="M14 84 C8 98 30 100 26 116" fill="none" stroke="${accent}" stroke-opacity="0.9" stroke-width="2.6" stroke-linecap="round"/>`;
    }

    case "deck":
      return `
<rect x="2" y="6" width="96" height="88" rx="6" ${line}/>
<circle cx="40" cy="50" r="31" ${line}/>
<circle cx="40" cy="50" r="9" ${faint}/>
<circle cx="40" cy="50" r="1.6" fill="${BRAND.bone}" fill-opacity="0.55"/>
<circle cx="84" cy="22" r="4" ${line}/>
<path d="M84 22 L60 58" ${hot}/>
<rect x="55" y="56" width="9" height="6" rx="1.5" transform="rotate(34 59 59)" ${hot}/>
<rect x="80" y="56" width="9" height="30" rx="3" ${line}/>
<path d="M80 71 L89 71" ${faint}/>
<circle cx="12" cy="86" r="4" ${faint}/>`;

    case "mixer":
      return `
<rect x="4" y="8" width="92" height="84" rx="5" ${line}/>
${[22, 50, 78]
  .map(
    (x) => `<circle cx="${x}" cy="22" r="5" ${faint}/>
<circle cx="${x}" cy="38" r="5" ${faint}/>
<rect x="${x - 4}" y="50" width="8" height="26" rx="2.5" ${line}/>
<path d="M${x - 4} ${x === 50 ? 58 : 66} L${x + 4} ${x === 50 ? 58 : 66}" ${faint}/>`,
  )
  .join("")}
<rect x="16" y="80" width="68" height="7" rx="3.5" ${line}/>
<path d="M44 80 L44 87" ${hot}/>`;

    case "crate":
      // The box drawn first and the sleeves only where they clear the rim —
      // line art can't occlude without punching a hole in the artwork behind.
      return `
${[0, 1, 2, 3, 4, 5, 6]
  .map((i) => {
    const x = 22 + i * 8.6;
    const t = 18 + ((i * 5) % 3) * 5;
    return `<path d="M${x} 44 L${x} ${t} L${x + 6.4} ${t - 1.6} L${x + 6.4} 43" ${i === 3 ? hot : faint}/>
<path d="M${x} ${t} L${x + 6.4} ${t - 1.6}" ${i === 3 ? hot : faint}/>`;
  })
  .join("")}
<path d="M12 42 L50 32 L88 42 L88 84 L50 96 L12 84 Z" ${line}/>
<path d="M12 42 L50 54 L88 42" ${line}/>
<path d="M50 54 L50 96" ${line}/>
<path d="M20 64 L20 82 M80 64 L80 82" ${faint}/>`
    
    case "cable":
      return `
<path d="M2 84 C10 84 14 80 16 74" ${line}/>
${[0, 1, 2, 3, 4, 5]
  .map((i) => {
    const x = 18 + i * 11.5;
    return `<ellipse cx="${x}" cy="${58 - i * 1.2}" rx="7.5" ry="15" transform="rotate(24 ${x} ${58 - i * 1.2})" ${line}/>`;
  })
  .join("")}
<path d="M88 46 C92 40 94 36 94 30" ${line}/>
<rect x="86" y="14" width="16" height="16" rx="3" ${hot}/>
<path d="M90 14 L90 4 M98 14 L98 4" ${hot}/>`
    
    case "tonearm":
      return `
<rect x="72" y="10" width="22" height="15" rx="7.5" transform="rotate(38 83 17)" ${line}/>
<path d="M70 26 L62 33" ${line}/>
<circle cx="58" cy="37" r="9" ${line}/>
<circle cx="58" cy="37" r="3.4" ${faint}/>
<path d="M52 44 L26 70" ${hot}/>
<path d="M20 64 L32 76 L24 84 L12 72 Z" ${line}/>
<path d="M18 80 L14 90" ${hot}/>
<circle cx="14" cy="91" r="2.2" fill="${accent}" fill-opacity="0.9"/>`
    
    case "cassette":
      return `
<rect x="4" y="18" width="92" height="64" rx="5" ${line}/>
<rect x="18" y="30" width="64" height="26" rx="3" ${faint}/>
<circle cx="36" cy="43" r="8" ${line}/>
<circle cx="64" cy="43" r="8" ${line}/>
<circle cx="36" cy="43" r="3" ${hot}/>
<circle cx="64" cy="43" r="3" ${hot}/>
<path d="M18 68 L82 68" ${faint}/>
<path d="M26 76 L74 76" ${faint}/>`;

    case "speaker":
      return `
<rect x="16" y="2" width="68" height="96" rx="5" ${line}/>
<circle cx="50" cy="64" r="22" ${line}/>
<circle cx="50" cy="64" r="8" ${faint}/>
<circle cx="50" cy="64" r="14" ${hot}/>
<circle cx="50" cy="26" r="9" ${line}/>
<rect x="34" y="88" width="32" height="4" rx="2" ${faint}/>`;

    case "microphone":
      return `
<circle cx="50" cy="28" r="17" ${line}/>
${[-8, 0, 8].map((d) => `<path d="M${37 + 0} ${28 + d} L${63} ${28 + d}" ${faint}/>`).join("")}
<rect x="43" y="44" width="14" height="30" rx="3" ${line}/>
<path d="M40 74 L60 74" ${line}/>
<path d="M50 74 C50 88 34 88 34 100" ${hot}/>`;

    case "waveform":
      return `
<path d="M2 50 L98 50" ${faint}/>
${[16, 34, 62, 30, 78, 44, 92, 40, 70, 26, 54, 18]
  .map((hgt, i) => {
    const x = 6 + i * 8;
    const half = hgt / 2;
    const strong = i === 6 || i === 4;
    return `<path d="M${x} ${50 - half} L${x} ${50 + half}" ${strong ? hot : line}/>`;
  })
  .join("")}`;

    case "notes":
      return `
<path d="M34 76 L34 20 L82 12 L82 68" ${line}/>
<path d="M34 20 L82 12 L82 26 L34 34 Z" fill="${BRAND.bone}" fill-opacity="0.5" stroke="none"/>
<ellipse cx="24" cy="78" rx="12" ry="9" transform="rotate(-18 24 78)" ${hotFill}/>
<ellipse cx="72" cy="70" rx="12" ry="9" transform="rotate(-18 72 70)" ${hotFill}/>`
    
    case "bingoBall":
      return `
<circle cx="50" cy="50" r="40" ${line}/>
<circle cx="50" cy="50" r="24" ${faint}/>
<path d="M24 28 A34 34 0 0 1 44 14" ${hot}/>
<text x="50" y="62" text-anchor="middle" font-family="OD Display" font-size="30" fill="${BRAND.bone}" fill-opacity="0.6">07</text>`;

    case "discoBall": {
      // Facets as latitudes and longitudes, clipped to the sphere so nothing
      // runs off its edge, and the glints thrown clear of the ball.
      const R = 33;
      const lat = [-22, -11, 0, 11, 22]
        .map((dy) => `<path d="M${50 - Math.sqrt(R * R - dy * dy)} ${54 + dy} L${50 + Math.sqrt(R * R - dy * dy)} ${54 + dy}" ${faint}/>`)
        .join("");
      const lon = [-26, -13, 0, 13, 26]
        .map((dx) => `<ellipse cx="50" cy="54" rx="${Math.abs(dx) || 1}" ry="${R}" ${faint}/>`)
        .join("");
      const glint = (gx: number, gy: number, r: number) =>
        `<path d="M${gx} ${gy - r} Q${gx + r * 0.18} ${gy - r * 0.18} ${gx + r} ${gy} Q${gx + r * 0.18} ${gy + r * 0.18} ${gx} ${gy + r} Q${gx - r * 0.18} ${gy + r * 0.18} ${gx - r} ${gy} Q${gx - r * 0.18} ${gy - r * 0.18} ${gx} ${gy - r} Z" fill="${accent}" fill-opacity="0.9" stroke="none"/>`;
      return `
<defs><clipPath id="${id}b"><circle cx="50" cy="54" r="${R}"/></clipPath></defs>
<path d="M50 21 L50 10 M44 4 L50 10 L56 4" ${faint}/>
<circle cx="50" cy="54" r="${R}" ${line}/>
<g clip-path="url(#${id}b)">${lat}${lon}</g>
${glint(12, 30, 7)}${glint(88, 74, 5)}${glint(76, 20, 4)}`;
    }

    case "parCan":
      // The beam is light, so it falls off rather than sitting there as a slab.
      return `
<defs><linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1">
<stop offset="0%" stop-color="${accent}" stop-opacity="0.2"/>
<stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
</linearGradient></defs>
<path d="M18 46 L0 100 L76 100 L58 46 Z" fill="url(#${id}p)" stroke="none"/>
<path d="M18 46 L0 100 M58 46 L76 100" ${faint}/>
<path d="M18 14 L58 14 L58 46 L18 46 Z" ${line}/>
<path d="M58 18 L72 12 L72 48 L58 42" ${faint}/>
<path d="M28 8 L28 14 M48 8 L48 14" ${faint}/>
<path d="M18 46 L58 46" ${hot}/>`;

    case "eq":
      return `
<path d="M4 92 L96 92" ${faint}/>
${[38, 62, 26, 80, 50, 70, 34]
  .map((hgt, i) => {
    const x = 8 + i * 13;
    return `<rect x="${x}" y="${92 - hgt}" width="8" height="${hgt}" rx="2" ${i === 3 ? hot : line}/>`;
  })
  .join("")}`;

    case "sleeve":
      return `
<rect x="4" y="16" width="72" height="72" rx="2" ${line}/>
<path d="M4 24 L76 24" ${faint}/>
<circle cx="66" cy="52" r="30" ${line}/>
<circle cx="66" cy="52" r="9" ${hot}/>
<circle cx="66" cy="52" r="1.8" fill="${BRAND.bone}" fill-opacity="0.6"/>
<circle cx="66" cy="52" r="20" ${faint}/>`;

    case "bpm":
    default:
      // A tempo readout. Typographic, like everything else that labels gear in
      // this system — and the one thing in the booth nobody mistakes for
      // anything else.
      return `
<rect x="4" y="24" width="92" height="52" rx="6" ${line}/>
<text x="50" y="60" text-anchor="middle" font-family="OD Display" font-size="34" fill="${accent}" fill-opacity="0.95">128</text>
<text x="50" y="72" text-anchor="middle" font-family="OD Mono" font-size="8" letter-spacing="2" fill="${BRAND.bone}" fill-opacity="0.45">BPM</text>
<path d="M14 34 L14 44 M86 34 L86 44" ${faint}/>`;
  }
}

/** One placed object, ready to drop into the plate. */
export function objectSvg(p: ObjectPlacement, w: number, h: number): string {
  const { kind, cx, cy, size, rotate = 0, opacity = 0.5, accent = BRAND.haze } = p;
  const x = w * cx - size / 2;
  const y = h * cy - size / 2;
  const s = size / 100;
  return `<g opacity="${opacity}" transform="translate(${n(x)} ${n(y)}) scale(${n(s)}) rotate(${n(rotate)} 50 50)">${art(kind, accent, nextId())}</g>`;
}
