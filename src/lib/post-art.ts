/**
 * The artwork behind a post.
 *
 * Everything that isn't type is drawn here as one SVG plate: the room light,
 * the record, the flanking platters, the DJ's photo sitting where a label goes,
 * and the print furniture (halftone, slats, crop marks, grain). Satori lays the
 * words on top of it.
 *
 * The split is deliberate. Satori is good at text and bad at art — no conic
 * gradients, no filters, no masks — while resvg draws the full SVG spec. Doing
 * the art as one image means the poster can have real blur, duotone and grain
 * instead of the flat colored rectangles the brand plan forbids.
 *
 * Every piece takes a `spin` in degrees, so the same plate re-draws as frames
 * of a turning record for the animated story cut.
 */

export const BRAND = {
  basement: "#0b0b0e",
  smoke: "#17171d",
  bone: "#ede9df",
  boneDim: "#a8a49b",
  gold: "#e7b857",
  goldDeep: "#b88f38",
  haze: "#ff3eb5",
  hazeDeep: "#c22a89",
  acid: "#b8f135",
  acidDeep: "#7fa823",
  reflection: "#5fb4ff",
  /* Season 2's warm tube: the OPEN DECKS sign. Glow only. */
  amber: "#ff9a3c",
  /* The near-white core of a lit tube. */
  tube: "#fff3e2",
  tubePink: "#ffe1f0",
} as const;

import { objectSvg, type ObjectPlacement } from "./post-objects";
import { measure } from "./post-type";

/** Which color leads the light on the record. Palette only — never new hues. */
export type LightLead = "haze" | "acid" | "blue";

/**
 * Duotone ramps for photography, one per light lead.
 *
 * A photograph is the one element that arrives with its own color, so it gets
 * mapped onto the same three-light system as everything else — otherwise every
 * post with a picture in it drifts to whatever the camera saw that night.
 */
const DUO: Record<LightLead, { r: string; g: string; b: string }> = {
  haze: { r: "0.04 0.66 0.99", g: "0.02 0.16 0.88", b: "0.07 0.48 0.92" },
  acid: { r: "0.04 0.5 0.93", g: "0.05 0.76 0.99", b: "0.03 0.22 0.74" },
  blue: { r: "0.03 0.26 0.86", g: "0.04 0.52 0.93", b: "0.09 0.82 1" },
};

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const n = (v: number) => Number(v.toFixed(2));

/** Ids have to be unique inside one document, so every piece gets a prefix. */
let seq = 0;
const nextId = () => `a${(seq = (seq + 1) % 100000).toString(36)}`;

type Piece = { defs: string; body: string };

// ---------------------------------------------------------------- the record

type DiscOptions = {
  /** Degrees of rotation — the dye turns; concentric grooves needn't. */
  spin?: number;
  opacity?: number;
  /** A photo (data URI) to sit in the label position. */
  photo?: string | null;
  /** Fallback when there is no photo: initials set in the label. */
  initials?: string | null;
  /** Draw the label area at all. */
  label?: boolean;
  /** Which palette color dominates the light falling across the record. */
  lead?: LightLead;
  /**
   * Words pressed into the run-out, orbiting with the record.
   *
   * The one piece of type that belongs on a record rather than beside it, and
   * because it rides the same `spin` the artwork does, the animated cut gets it
   * turning for free — no separate timeline, and the still and the video can
   * never disagree about where it is.
   */
  orbit?: string | null;
  /**
   * The hero's read rather than a photographed record: the dye at full
   * strength, grooves barely there, no label. Used where the disc is the ground
   * behind the wordmark instead of an object sitting in the frame.
   */
  bright?: boolean;
};

/**
 * The dyed record.
 *
 * The dye is four soft light sources turning inside the disc rather than a
 * color wheel — the same read as the hero, and honest to the rule that color
 * arrives as light, never as paint. Grooves, rim and sheen are drawn crisp on
 * top so the object keeps its weight.
 */
function disc(cx: number, cy: number, size: number, o: DiscOptions = {}): Piece {
  const { spin = 0, opacity = 1, photo = null, initials = null, label = true, bright = false, lead = "haze", orbit = null } = o;
  const id = nextId();
  const r = size / 2;

  // The same three lights every time; which one is closest and brightest is
  // what changes. Rebalancing intensity is a lighting decision, not a new
  // palette — the hues themselves never move.
  const weights: Record<LightLead, { blue: number; haze: number; acid: number }> = {
    haze: { blue: 0.5, haze: 1, acid: 0.3 },
    acid: { blue: 0.34, haze: 0.42, acid: 1 },
    blue: { blue: 1, haze: 0.44, acid: 0.28 },
  };
  // The lead color also moves to the front of the disc, so a change of lead
  // is a change of where the light is coming from, not just how much there is.
  const turn: Record<LightLead, number> = { haze: 0, acid: 130, blue: -120 };
  const wgt = weights[lead];
  const t = turn[lead];
  const lights = [
    { hue: BRAND.reflection, at: 205 + t, dist: 0.36, rad: 0.78, o: wgt.blue },
    { hue: BRAND.haze, at: 320 + t, dist: 0.38, rad: 0.76, o: wgt.haze },
    { hue: BRAND.acid, at: 100 + t, dist: 0.4, rad: 0.66, o: wgt.acid },
    { hue: BRAND.hazeDeep, at: 25 + t, dist: 0.5, rad: 0.58, o: wgt.haze * 0.9 },
  ];

  const defs =
    lights
      .map(
        (b, i) =>
          `<radialGradient id="${id}l${i}"><stop offset="0%" stop-color="${b.hue}" stop-opacity="${b.o}"/><stop offset="52%" stop-color="${b.hue}" stop-opacity="${n(b.o * 0.82)}"/><stop offset="100%" stop-color="${b.hue}" stop-opacity="0"/></radialGradient>`,
      )
      .join("") +
    `<clipPath id="${id}c"><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"/></clipPath>` +
    `<clipPath id="${id}lab"><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.17)}"/></clipPath>` +
    `<filter id="${id}soft" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="${n(size * 0.042)}"/></filter>` +
    `<filter id="${id}duo" color-interpolation-filters="sRGB">` +
    `<feColorMatrix type="matrix" values="0.32 0.5 0.18 0 0 0.32 0.5 0.18 0 0 0.32 0.5 0.18 0 0 0 0 0 1 0"/>` +
    `<feComponentTransfer><feFuncR type="table" tableValues="0.07 0.78 0.95"/><feFuncG type="table" tableValues="0.03 0.17 0.92"/><feFuncB type="table" tableValues="0.06 0.55 0.88"/></feComponentTransfer>` +
    `</filter>` +
    `<radialGradient id="${id}v"><stop offset="0%" stop-color="#000" stop-opacity="${bright ? 0.08 : 0.18}"/><stop offset="30%" stop-color="#000" stop-opacity="0"/><stop offset="70%" stop-color="#000" stop-opacity="0.05"/><stop offset="100%" stop-color="#000" stop-opacity="${bright ? 0.46 : 0.55}"/></radialGradient>` +
    `<linearGradient id="${id}rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${BRAND.bone}" stop-opacity="0.32"/><stop offset="45%" stop-color="${BRAND.bone}" stop-opacity="0.03"/><stop offset="100%" stop-color="${BRAND.haze}" stop-opacity="0.28"/></linearGradient>` +
    `<radialGradient id="${id}halo"><stop offset="72%" stop-color="${BRAND.haze}" stop-opacity="0.18"/><stop offset="100%" stop-color="${BRAND.haze}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="${id}labg"><stop offset="0%" stop-color="#3a2f1e" stop-opacity="1"/><stop offset="70%" stop-color="#241c11" stop-opacity="1"/><stop offset="100%" stop-color="#17120b" stop-opacity="1"/></radialGradient>` +
    `<linearGradient id="${id}sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff" stop-opacity="0.09"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></linearGradient>`;

  const blobs = lights
    .map((b, i) => {
      const a = ((b.at - 90) * Math.PI) / 180;
      return `<circle cx="${n(cx + Math.cos(a) * r * b.dist)}" cy="${n(cy + Math.sin(a) * r * b.dist)}" r="${n(r * b.rad)}" fill="url(#${id}l${i})"/>`;
    })
    .join("");

  // A real pressing is not grooved edge to edge: there is a smooth margin at
  // the rim, a grooved playing surface, and smooth land before the label. Those
  // three bands are what make a circle read as a record rather than a ball of
  // light, so they are drawn explicitly.
  const RIM_BAND = 0.955;
  const PLAY_OUT = 0.925;
  // A 12" record's label is a 4" disc — a third of the radius, not a sixth. The
  // old proportions were the single reason these read as balls of light with a
  // dot in the middle: too small a label, and grooves running almost to the
  // spindle, is not a shape anyone recognizes as a record.
  const PLAY_IN = 0.365;
  let grooves = "";
  // Spaced by the drawn size rather than by a fixed count, so the pitch stays
  // the same whether the record is 400px or 1300px. Single strokes: a paired
  // dark/light ring beats against the pixel grid and moirés.
  const pitch = Math.max(2.6, (size / 1000) * 5);
  for (let gr = r * PLAY_OUT; gr > r * PLAY_IN; gr -= pitch) {
    grooves += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(gr)}" fill="none" stroke="#000" stroke-opacity="${bright ? 0.3 : 0.36}" stroke-width="${n((size / 1000) * 2)}"/>`;
  }
  // The band changes: where the run-out and the lead-in catch the light.
  grooves +=
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * PLAY_OUT)}" fill="none" stroke="#000" stroke-opacity="0.5" stroke-width="${n(size / 300)}"/>` +
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * PLAY_IN)}" fill="none" stroke="#000" stroke-opacity="0.45" stroke-width="${n(size / 340)}"/>` +
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * RIM_BAND)}" fill="none" stroke="#000" stroke-opacity="0.4" stroke-width="${n(size / 400)}"/>`;

  // Set on the land between the label and the run-out. The string is repeated
  // until it closes the circle, so it reads as pressed lettering rather than as
  // a caption that happens to be bent.
  const orbitR = r * 0.66;
  let orbitArt = "";
  if (orbit && r > 90) {
    let size = r * 0.1;
    // Measured against the real font metrics, not estimated from the character
    // count. Guessing the advance is what produced "BESOPEN DECKS": two copies
    // came out longer than the ring, so the tail wrapped back over the head.
    const circumference = 2 * Math.PI * orbitR;
    const unit = `${orbit.toUpperCase()}   ·   `;
    let one = measure(unit, "mono", size, size * 0.24);
    // If a single pass cannot close the ring, the type shrinks to fit rather
    // than overrunning itself.
    if (one > circumference) {
      size *= (circumference / one) * 0.99;
      one = measure(unit, "mono", size, size * 0.24);
    }
    const reps = Math.max(1, Math.floor(circumference / one));
    // Whatever is left over is spread back into the tracking, so the ring closes
    // exactly instead of leaving a gap where the repeats run out.
    const chars = reps * unit.length;
    const track = size * 0.24 + Math.max(0, (circumference - reps * one) / chars);
    const text = Array.from({ length: reps }, () => unit).join("");
    orbitArt =
      `<path id="${id}orb" fill="none" d="M ${n(cx - orbitR)} ${n(cy)} a ${n(orbitR)} ${n(orbitR)} 0 1 1 ${n(orbitR * 2)} 0 a ${n(orbitR)} ${n(orbitR)} 0 1 1 ${n(-orbitR * 2)} 0"/>` +
      `<g transform="rotate(${n(spin)} ${n(cx)} ${n(cy)})">` +
      `<text font-family="OD Mono" font-size="${n(size)}" letter-spacing="${n(track)}" fill="${BRAND.bone}" fill-opacity="0.5">` +
      `<textPath href="#${id}orb">${esc(text)}</textPath></text></g>`;
  }

  const labelR = r * 0.315;
  const labelArt = !label
    ? ""
    : photo
      ? `<image href="${esc(photo)}" x="${n(cx - labelR)}" y="${n(cy - labelR)}" width="${n(labelR * 2)}" height="${n(labelR * 2)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id}lab)" filter="url(#${id}duo)"/>`
      : initials
        ? `<text x="${n(cx)}" y="${n(cy + labelR * 0.33)}" text-anchor="middle" font-family="OD Display" font-size="${n(labelR * 0.95)}" letter-spacing="${n(labelR * 0.04)}" fill="${BRAND.bone}" fill-opacity="0.8">${esc(initials)}</text>`
        : "";

  // Vinyl is black. The color is light landing on it — which is the brand's
  // own rule, and also the only version of this that reads as a record: the dye
  // sits under the grooves at partial strength so the black always shows
  // through, instead of the disc being made out of color.
  const body = `<g opacity="${opacity}">
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 1.02)}" fill="url(#${id}halo)"/>
<g clip-path="url(#${id}c)">
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${bright ? "#0f0812" : "#080809"}"/>
<g opacity="${bright ? 1 : 0.84}" transform="rotate(${n(spin)} ${n(cx)} ${n(cy)})" filter="url(#${id}soft)">${blobs}</g>
${grooves}
${orbitArt}
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.86)}" fill="none" stroke="url(#${id}sh)" stroke-width="${n(r * 0.16)}" transform="rotate(${n(spin * 0.3 - 16)} ${n(cx)} ${n(cy)})"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="url(#${id}v)"/>
</g>
${label ? `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(labelR)}" fill="#241c11"/><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(labelR)}" fill="url(#${id}labg)"/>` : ""}
${labelArt}
${label ? `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(labelR)}" fill="none" stroke="${BRAND.gold}" stroke-opacity="0.65" stroke-width="${n(size / 560)}"/>` : ""}
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.023)}" fill="${BRAND.basement}"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.023)}" fill="none" stroke="#000" stroke-opacity="0.8" stroke-width="${n(size / 900)}"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r - size / 380)}" fill="none" stroke="url(#${id}rim)" stroke-width="${n(size / 190)}"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r - size / 900)}" fill="none" stroke="#000" stroke-opacity="0.6" stroke-width="${n(size / 420)}"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.988)}" fill="none" stroke="${BRAND.bone}" stroke-opacity="0.16" stroke-width="${n(size / 900)}"/>
</g>`;

  return { defs, body };
}

/**
 * A flanking platter: one flat color, grooved, cropped by the frame.
 *
 * These are the records either side of the hero — real objects, one color
 * each, no dye — so the poster has depth without a second thing competing for
 * attention with the subject.
 */
function platter(cx: number, cy: number, size: number, color: string, spin = 0): Piece {
  const id = nextId();
  const r = size / 2;
  let grooves = "";
  for (let i = 0; i < 38; i++) {
    const gr = r * (0.3 + (i / 37) * 0.68);
    grooves += `<circle cx="0" cy="0" r="${n(gr)}" fill="none" stroke="#000" stroke-opacity="${i % 2 ? 0.32 : 0.16}" stroke-width="${n(size / 360)}"/>`;
  }
  const defs = `<radialGradient id="${id}f"><stop offset="0%" stop-color="${color}" stop-opacity="0.46"/><stop offset="62%" stop-color="${color}" stop-opacity="0.27"/><stop offset="100%" stop-color="${color}" stop-opacity="0.1"/></radialGradient>`;
  const body = `<g transform="translate(${n(cx)} ${n(cy)}) rotate(${n(spin)})">
<circle cx="0" cy="0" r="${n(r)}" fill="#08080b"/>
<circle cx="0" cy="0" r="${n(r)}" fill="url(#${id}f)"/>
${grooves}
<circle cx="0" cy="0" r="${n(r * 0.28)}" fill="${color}" fill-opacity="0.5"/>
<rect x="${n(-size / 300)}" y="${n(-r * 0.26)}" width="${n(size / 150)}" height="${n(r * 0.19)}" rx="${n(size / 300)}" fill="#000" fill-opacity="0.45"/>
<circle cx="0" cy="0" r="${n(r * 0.024)}" fill="${BRAND.basement}"/>
<circle cx="0" cy="0" r="${n(r - 1)}" fill="none" stroke="${BRAND.bone}" stroke-opacity="0.1" stroke-width="${n(size / 280)}"/>
</g>`;
  return { defs, body };
}

// ---------------------------------------------------------------- furniture

/** Roller-shutter slats — the load-in door, from the brand's own vernacular. */
function slats(x: number, y: number, w: number, h: number, opacity: number): string {
  const pitch = 22;
  let out = "";
  for (let i = 0; i * pitch < h; i++) {
    out += `<rect x="${n(x)}" y="${n(y + i * pitch)}" width="${n(w)}" height="9" rx="2" fill="${BRAND.bone}" fill-opacity="${opacity}"/>`;
  }
  return out;
}

/** A run of small mono type up the edge, the way a flyer fills its margin. */
function ticker(text: string, x: number, y: number, size: number): string {
  const line = `${text} · `.repeat(6);
  return `<text transform="translate(${n(x)} ${n(y)}) rotate(-90)" font-family="OD Mono" font-size="${n(size)}" letter-spacing="${n(size * 0.34)}" fill="${BRAND.bone}" fill-opacity="0.17">${esc(line.toUpperCase())}</text>`;
}

/**
 * A ribbon sweeping across a corner.
 *
 * Two bands, one wide and dim, one narrow and lit — enough to read as a sash
 * cutting the frame rather than a stripe drawn on it.
 */
function ribbonSvg(
  where: "top-right" | "bottom-left" | "left",
  w: number,
  h: number,
  id: string,
  accent: string,
): string {
  const paths: Record<string, [string, string]> = {
    "top-right": [
      `M${n(w * 0.42)} 0 L${n(w * 0.86)} 0 L${w} ${n(h * 0.2)} L${w} ${n(h * 0.3)} Z`,
      `M${n(w * 0.9)} 0 L${w} 0 L${w} ${n(h * 0.12)} Z`,
    ],
    "bottom-left": [
      `M0 ${n(h * 0.72)} L${n(w * 0.34)} ${h} L${n(w * 0.12)} ${h} L0 ${n(h * 0.88)} Z`,
      `M0 ${n(h * 0.92)} L${n(w * 0.1)} ${h} L0 ${h} Z`,
    ],
    left: [
      `M0 ${n(h * 0.1)} L${n(w * 0.16)} 0 L${n(w * 0.3)} 0 L0 ${n(h * 0.34)} Z`,
      `M0 ${n(h * 0.38)} L${n(w * 0.22)} 0 L${n(w * 0.28)} 0 L0 ${n(h * 0.5)} Z`,
    ],
  };
  const [wide, thin] = paths[where]!;
  return `<defs>
<linearGradient id="${id}rib" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0%" stop-color="${accent}" stop-opacity="0.5"/>
  <stop offset="100%" stop-color="${BRAND.reflection}" stop-opacity="0.18"/>
</linearGradient>
</defs>
<path d="${wide}" fill="url(#${id}rib)" opacity="0.55"/>
<path d="${thin}" fill="${BRAND.bone}" opacity="0.16"/>`;
}

/** Crop marks — this is a flyer, and flyers come off a press. */
function cropMarks(w: number, h: number, m: number, len = 22): string {
  const s = `stroke="${BRAND.bone}" stroke-opacity="0.3" stroke-width="2" fill="none"`;
  return [
    `<path d="M${m} ${m - len}V${m}H${m - len}" ${s}/>`,
    `<path d="M${w - m} ${m - len}V${m}H${w - m + len}" ${s}/>`,
    `<path d="M${m} ${h - m + len}V${h - m}H${m - len}" ${s}/>`,
    `<path d="M${w - m} ${h - m + len}V${h - m}H${w - m + len}" ${s}/>`,
  ].join("");
}

// ---------------------------------------------------------------- the plate

export type PlateSpec = {
  width: number;
  height: number;
  /** The big record, in fractions of the frame. */
  disc: { cx: number; cy: number; size: number };
  platters?: { cx: number; cy: number; size: number; color: string; spinOffset?: number }[];
  spin?: number;
  photo?: string | null;
  /**
   * How the photo is used. `backdrop` is a texture under the artwork;
   * `feature` makes the portrait the subject, with the record moved aside and
   * cropped so it frames rather than covers them.
   */
  photoMode?: "backdrop" | "feature";
  initials?: string | null;
  /** Draw the label well in the middle of the record. */
  discLabel?: boolean;
  /** Huge outlined characters bleeding off an edge — print, not decoration. */
  ghost?: string | null;
  /** Darkening behind the type. */
  scrim?: "bottom" | "top" | "both" | "none";
  /** Print-shop overlays: crop marks are always on; these two vary. */
  furniture?: boolean;
  dots?: boolean;
  slatBand?: boolean;
  /** Small type running up the left margin. */
  ticker?: string | null;
  /**
   * A band sweeping a corner, the way the venue's own posters use flag
   * ribbons — a second plane of depth that isn't an object or the ground.
   */
  ribbon?: "top-right" | "bottom-left" | "left" | null;
  /** Draw the record the way the hero does, rather than as a pressed object. */
  brightDisc?: boolean;
  /**
   * A photograph of the room, duotoned into the palette.
   *
   * `band` gives it a hard horizontal edge the record and type cross, which is
   * what makes a poster feel built in layers rather than printed on a picture.
   * `bleed` fills the frame behind everything.
   */
  scene?: { src: string; mode: "band" | "bleed"; at?: number } | null;
  /** Line-art gear placed around the record. */
  objects?: ObjectPlacement[];
  /** Which of the three lights leads on the record. */
  lightLead?: LightLead;
  /** Words pressed into the record's run-out, turning with it. */
  orbit?: string | null;
  /**
   * A soft dark pool behind the type block, as a fraction of the height.
   *
   * The centered layouts set their words over the middle of a lit record, and
   * gold on magenta is the one pairing this system bans outright (1.7:1). A
   * feathered bed puts a dark ground under the words without flattening the
   * disc the way a full-frame scrim does.
   */
  typeBed?: { cy: number; rx: number; ry: number } | null;
  /**
   * Draw only part of the plate. The animated cut redraws `art` every frame at
   * half resolution — it is all soft light, so it survives being upscaled —
   * while `furniture` (crisp dots, hairlines, crop marks) is drawn once at full
   * size and composited on top.
   */
  only?: "art" | "furniture" | "all";
  /** Accent for the room haze — the event's energy leaning one way. */
  accent?: string;
};

/**
 * The whole background as one SVG string.
 *
 * Order is the brand's: the room first, objects second, print texture third,
 * grain last over everything so nothing reads as composited.
 */
export function plateSvg(spec: PlateSpec): string {
  const {
    width: w,
    height: h,
    disc: d,
    platters = [],
    spin = 0,
    photo = null,
    initials = null,
    discLabel = true,
    photoMode = "backdrop",
    ghost = null,
    scrim = "bottom",
    furniture = true,
    dots = true,
    slatBand = true,
    ticker: tickerText = null,
    ribbon = null,
    brightDisc = false,
    scene = null,
    objects = [],
    lightLead = "haze",
    orbit = null,
    typeBed = null,
    only = "all",
    accent = BRAND.haze,
  } = spec;

  const wantArt = only === "all" || only === "art";
  const wantFurniture = furniture && (only === "all" || only === "furniture");

  seq = 0; // deterministic ids, so identical specs give byte-identical output
  const id = nextId();
  const pieces: Piece[] = [
    ...platters.map((p) =>
      platter(p.cx, p.cy, p.size, p.color, spin * 0.6 + (p.spinOffset ?? 0)),
    ),
    disc(d.cx, d.cy, d.size, {
      spin,
      photo,
      initials,
      label: discLabel,
      bright: brightDisc,
      lead: lightLead,
      orbit,
    }),
  ];

  // A huge outlined numeral running off the right edge — the week number as
  // printed matter. Only SVG can draw hollow type, which is why it lives here
  // and not in the text layer.
  const ghostBody = ghost
    ? `<text x="${n(-w * 0.07)}" y="${n(h * 0.47)}" dominant-baseline="middle" font-family="OD Display" font-size="${n(h * 0.42)}" fill="none" stroke="${BRAND.bone}" stroke-opacity="0.15" stroke-width="4">${esc(ghost)}</text>`
    : "";

  const scrimBody =
    scrim === "none"
      ? ""
      : [
          scrim !== "top" ? `<rect x="0" y="${n(h * 0.42)}" width="${w}" height="${n(h * 0.58)}" fill="url(#${id}sb)"/>` : "",
          scrim !== "bottom" ? `<rect x="0" y="0" width="${w}" height="${n(h * 0.5)}" fill="url(#${id}st)"/>` : "",
        ].join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
<radialGradient id="${id}g1" cx="18%" cy="8%" r="72%"><stop offset="0%" stop-color="${accent}" stop-opacity="0.24"/><stop offset="100%" stop-color="${accent}" stop-opacity="0"/></radialGradient>
<radialGradient id="${id}g2" cx="88%" cy="94%" r="66%"><stop offset="0%" stop-color="${BRAND.reflection}" stop-opacity="0.18"/><stop offset="100%" stop-color="${BRAND.reflection}" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}sb" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${BRAND.basement}" stop-opacity="0"/><stop offset="${photoMode === "feature" ? "42%" : "52%"}" stop-color="${BRAND.basement}" stop-opacity="${photoMode === "feature" ? 0.82 : 0.6}"/><stop offset="100%" stop-color="${BRAND.basement}" stop-opacity="${photoMode === "feature" ? 0.98 : 0.9}"/></linearGradient>
<linearGradient id="${id}st" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${BRAND.basement}" stop-opacity="0.72"/><stop offset="100%" stop-color="${BRAND.basement}" stop-opacity="0"/></linearGradient>
<radialGradient id="${id}bed"><stop offset="0%" stop-color="${BRAND.basement}" stop-opacity="0.86"/><stop offset="52%" stop-color="${BRAND.basement}" stop-opacity="0.62"/><stop offset="100%" stop-color="${BRAND.basement}" stop-opacity="0"/></radialGradient>
<radialGradient id="${id}vig" cx="50%" cy="46%" r="76%"><stop offset="52%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.5"/></radialGradient>
<pattern id="${id}dot" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1.6" cy="1.6" r="1.05" fill="${BRAND.bone}" fill-opacity="0.5"/></pattern>
<linearGradient id="${id}dotf" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#fff" stop-opacity="0.5"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="${id}dotm"><rect x="0" y="${n(h * 0.55)}" width="${w}" height="${n(h * 0.45)}" fill="url(#${id}dotf)"/></mask>
<clipPath id="${id}bandclip"><rect x="0" y="0" width="${w}" height="${n((scene?.at ?? 0.52) * h)}"/></clipPath>
<linearGradient id="${id}bandfade" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="${BRAND.basement}" stop-opacity="0.55"/>
  <stop offset="55%" stop-color="${BRAND.basement}" stop-opacity="0.2"/>
  <stop offset="100%" stop-color="${BRAND.basement}" stop-opacity="0.85"/>
</linearGradient>
<filter id="${id}bduo" color-interpolation-filters="sRGB">
  <feColorMatrix type="matrix" values="0.32 0.5 0.18 0 0 0.32 0.5 0.18 0 0 0.32 0.5 0.18 0 0 0 0 0 1 0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="${DUO[lightLead].r}"/>
    <feFuncG type="table" tableValues="${DUO[lightLead].g}"/>
    <feFuncB type="table" tableValues="${DUO[lightLead].b}"/>
  </feComponentTransfer>
  <feComponentTransfer><feFuncR type="linear" slope="1.12"/><feFuncG type="linear" slope="1.12"/><feFuncB type="linear" slope="1.12"/></feComponentTransfer>
</filter>
<filter id="${id}grain" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="7" result="t"/>
  <feColorMatrix in="t" type="saturate" values="0"/>
</filter>
${pieces.map((p) => p.defs).join("")}
</defs>

${
  wantArt
    ? `<rect width="${w}" height="${h}" fill="${BRAND.basement}"/>
${
  scene
    ? scene.mode === "bleed"
      ? `<g opacity="0.42"><image href="${esc(scene.src)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" filter="url(#${id}bduo)"/></g>`
      : (() => {
          const edge = (scene.at ?? 0.52) * h;
          return `<g clip-path="url(#${id}bandclip)">
<image href="${esc(scene.src)}" x="0" y="0" width="${w}" height="${n(edge)}" preserveAspectRatio="xMidYMid slice" filter="url(#${id}bduo)" opacity="0.9"/>
<rect x="0" y="0" width="${w}" height="${n(edge)}" fill="url(#${id}bandfade)"/>
</g>
<rect x="0" y="${n(edge - 3)}" width="${w}" height="3" fill="${BRAND.gold}" opacity="0.55"/>`;
        })()
    : ""
}
${
  photo
    ? `<g opacity="${photoMode === "feature" ? 0.94 : 0.3}"><image href="${esc(photo)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="${photoMode === "feature" ? "xMidYMin" : "xMidYMid"} slice" filter="url(#${id}bduo)"/></g>`
    : ""
}
<rect width="${w}" height="${h}" fill="url(#${id}g1)"/>
<rect width="${w}" height="${h}" fill="url(#${id}g2)"/>

${ghostBody}

${pieces.map((p) => p.body).join("\n")}

${scrimBody}
<rect width="${w}" height="${h}" fill="url(#${id}vig)"/>
${
  typeBed
    ? `<ellipse cx="${n(w / 2)}" cy="${n(h * typeBed.cy)}" rx="${n(w * typeBed.rx)}" ry="${n(h * typeBed.ry)}" fill="url(#${id}bed)"/>`
    : ""
}`
    : ""
}

${wantArt && ribbon ? ribbonSvg(ribbon, w, h, id, accent) : ""}

${wantArt ? objects.map((o) => objectSvg(o, w, h)).join("\n") : ""}

${
  wantFurniture
    ? `${dots ? `<g mask="url(#${id}dotm)"><rect x="0" y="${n(h * 0.55)}" width="${w}" height="${n(h * 0.45)}" fill="url(#${id}dot)" opacity="0.1"/></g>` : ""}
${slatBand ? slats(0, 0, 28, h, 0.024) : ""}
${tickerText ? ticker(tickerText, 28, h - 150, 15) : ""}
${cropMarks(w, h, 46)}
<g opacity="0.05"><rect width="${w}" height="${h}" filter="url(#${id}grain)"/></g>`
    : ""
}
</svg>`;
}
