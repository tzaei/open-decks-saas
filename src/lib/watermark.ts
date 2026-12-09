import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

/**
 * A photograph the venue paid for, marked so it can't just be taken.
 *
 * The raw file never leaves storage. This composites the mark at serve time,
 * so there is exactly one public version of a press photo and it is the marked
 * one — no clean copy sitting behind a guessable URL, and no second file to
 * keep in sync when the mark changes.
 *
 * The mark is deliberately hard to crop out rather than tastefully tucked in a
 * corner: a repeating diagonal lattice across the whole frame, plus one solid
 * bar. A corner mark is removed with a crop tool in ten seconds, which makes it
 * decoration rather than protection. This is the version somebody looks at and
 * decides to buy the original instead.
 */

/**
 * The venue's own mark, tiled — not a text approximation of it.
 *
 * An earlier version set the word WAREHOUSE in Big Shoulders, which is close
 * but not the logo: the real one carries the waveform through the H and the
 * letterspaced AT THE TAVERN beneath. On a photograph the venue is licensing,
 * the mark has to be the actual mark.
 */
const FONT_DIR = join(process.cwd(), "src/assets/fonts");
export const WATERMARK_FONTS = [
  join(FONT_DIR, "ODDisplay-800.ttf"),
  join(FONT_DIR, "ODDisplay-600.ttf"),
  join(FONT_DIR, "ODMono-700.ttf"),
];

const LOGO_PATH = join(process.cwd(), "src/assets/watermark-logo.png");
/** The logo's own proportions, so the tile never distorts it. */
const LOGO_RATIO = 486 / 1600;

let logoUri: string | null = null;
async function logo(): Promise<string> {
  if (!logoUri) {
    logoUri = `data:image/png;base64,${(await readFile(LOGO_PATH)).toString("base64")}`;
  }
  return logoUri;
}

/** Escapes text for XML. Stage names arrive from a form. */
const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export type WatermarkOptions = {
  /** Rendered width in pixels. The frame is always 4:5. */
  width?: number;
  /** Shown small at the foot, so a lifted image still names the night. */
  caption?: string | null;
  /** 0–1. How present the tiled mark is over the picture. */
  opacity?: number;
  /**
   * Where the subject's face sits, as fractions of the frame, and how wide a
   * softening to apply. In a 4:5 portrait of someone behind decks the face is
   * reliably upper-center, which is where the default sits.
   */
  face?: { cx: number; cy: number; r: number } | null;
  /**
   * The full mark, once, in the bottom-right corner at readable strength.
   *
   * The lattice is protection — it is faint by design and reads as texture at
   * a glance. This is attribution: one clean logo that says whose photograph
   * this is to somebody who is only going to look for a second.
   *
   * Off by default, because the share posters draw the venue's mark into
   * their own layout and a second one inside the photograph would be the
   * logo twice on the same graphic.
   */
  signature?: boolean;
};

/** A source that is already in hand, rather than one to go and fetch. */
export type PhotoBytes = { bytes: Buffer; contentType: string };

/**
 * Fetches a photo and returns it as a watermarked PNG.
 *
 * The mark is deliberately hard to crop out rather than tucked in a corner: a
 * large repeating diagonal lattice across the whole frame. A corner mark comes
 * off with a crop tool in ten seconds, which makes it decoration rather than
 * protection — and the offer here is that people *buy* the clean original.
 *
 * Pitched to be read past rather than looked at. Early proofs sat around 30%
 * and the pictures stopped being pictures — a mark that ruins the photograph
 * protects nothing anybody wanted. At this weight it is unmistakable in a
 * screenshot and still leaves the DJ recognizable, which is the trade the
 * whole feature rests on.
 *
 * It thins further over the face. A photograph whose subject is unreadable
 * is not a portrait, and the point of showing these at all is that a DJ looks
 * good on their own page — the protection has to survive being looked at. The
 * lattice stays at full strength across the rest of the frame, so what remains
 * is still far too much to clone out; the softening is a window, not a hole.
 *
 * Accepts bytes already in hand, a URL, or a local file path — bytes because
 * the originals live in a private bucket and are never fetchable over HTTP,
 * a path so proofs render from a folder before anything is uploaded.
 *
 * Returns null rather than throwing when the source can't be read: a profile
 * missing one of its two pictures should fall back to the other, not 500.
 */
export async function watermarkedPhoto(
  source: string | PhotoBytes,
  fonts: string[] = WATERMARK_FONTS,
  {
    width = 1000,
    caption = null,
    opacity = 0.14,
    face = { cx: 0.5, cy: 0.33, r: 0.34 },
    signature = false,
  }: WatermarkOptions = {},
): Promise<Buffer | null> {
  let dataUri: string;
  try {
    if (typeof source !== "string") {
      dataUri = `data:${source.contentType};base64,${source.bytes.toString("base64")}`;
    } else if (/^https?:\/\//.test(source)) {
      const res = await fetch(source, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const type = res.headers.get("content-type") ?? "";
      if (!/^image\/(jpeg|png|webp)$/.test(type)) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > 12_000_000) return null;
      dataUri = `data:${type};base64,${buf.toString("base64")}`;
    } else {
      const buf = await readFile(source);
      const type = source.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
      dataUri = `data:${type};base64,${buf.toString("base64")}`;
    }
  } catch {
    return null;
  }

  const w = width;
  const h = Math.round((width * 5) / 4);

  // Whole logos, laid out one by one — not a repeating pattern.
  //
  // Two goes at this were wrong in the same way. The first made the tile
  // narrower than the mark so repeats would overlap, and an SVG pattern clips
  // its contents, so every repeat rendered two thirds of the wordmark and
  // started again: the photographs came out stamped WAREHWAREHWARE. The second
  // fixed the seams but kept the mark at over half the frame's width, so
  // almost every instance ran off an edge instead — the same fragments, from a
  // different cause.
  //
  // A tiled pattern always crops at the frame edge; that is what tiling is. So
  // this places a finite grid of marks whose rotated corners all sit inside
  // the picture. Every logo on the photograph is a complete logo, which is the
  // only version of this that reads as the venue's mark rather than as damage.
  const ANGLE = 32;
  const markW = Math.round(w * 0.33);
  const markH = Math.round(markW * LOGO_RATIO);

  // What one tilted mark actually occupies, corner to corner. Laying out
  // against the unrotated width would let the corners poke over the edge.
  const rad = (ANGLE * Math.PI) / 180;
  const spanW = markW * Math.cos(rad) + markH * Math.sin(rad);
  const spanH = markW * Math.sin(rad) + markH * Math.cos(rad);

  const cols = 3;
  const rows = Math.max(3, Math.round(h / (spanH * 1.05)));
  // Centers run from half a span in to half a span from the far edge, so the
  // outermost marks touch the margin without crossing it.
  const stepX = (w - spanW) / (cols - 1);
  const stepY = (h - spanH) / (rows - 1);

  const marks: string[] = [];
  for (let r = 0; r < rows; r++) {
    // Alternate rows step in by half a column and carry one fewer mark, which
    // is what gives the grid its brickwork without pushing anything out.
    const odd = r % 2 === 1;
    const count = odd ? cols - 1 : cols;
    for (let c = 0; c < count; c++) {
      const cx = spanW / 2 + c * stepX + (odd ? stepX / 2 : 0);
      const cy = spanH / 2 + r * stepY;
      marks.push(
        `<image href="MARK" x="${(cx - markW / 2).toFixed(1)}" y="${(cy - markH / 2).toFixed(1)}" ` +
          `width="${markW}" height="${markH}" opacity="${opacity}" ` +
          `transform="rotate(-${ANGLE} ${cx.toFixed(1)} ${cy.toFixed(1)})"/>`,
      );
    }
  }

  const mark = await logo();

  // The corner mark, sized off the frame so it holds at any width. It sits in
  // the footer band with the caption, both on the same optical line: the
  // caption baseline is set from the logo's center rather than the frame's
  // bottom, so the two read as one strip instead of two things that landed
  // near each other.
  const sigW = Math.round(w * 0.26);
  const sigH = Math.round(sigW * LOGO_RATIO);
  const sigX = w - sigW - Math.round(w * 0.05);
  const sigY = Math.round(h * 0.93) - Math.round(sigH / 2);
  const capSize = Math.round(w * 0.019);
  const capY = sigY + Math.round(sigH / 2) + Math.round(capSize * 0.36);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <clipPath id="frame"><rect width="${w}" height="${h}"/></clipPath>
    ${
      face
        ? `<radialGradient id="facefade" cx="${face.cx}" cy="${face.cy}" r="${face.r}">
             <stop offset="0%" stop-color="#000000"/>
             <stop offset="50%" stop-color="#4a4a4a"/>
             <stop offset="100%" stop-color="#ffffff"/>
           </radialGradient>
           <mask id="soften">
             <rect width="${w}" height="${h}" fill="#ffffff"/>
             <rect width="${w}" height="${h}" fill="url(#facefade)"/>
           </mask>`
        : ""
    }
    <linearGradient id="foot" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b0b0e" stop-opacity="0"/>
      <stop offset="100%" stop-color="#0b0b0e" stop-opacity="0.9"/>
    </linearGradient>
  </defs>

  <g clip-path="url(#frame)">
    <image href="${dataUri}" x="0" y="0" width="${w}" height="${h}"
           preserveAspectRatio="xMidYMid slice"/>
    <g${face ? ' mask="url(#soften)"' : ""}>${marks.join("").replaceAll("MARK", mark)}</g>
    <rect x="0" y="${Math.round(h * 0.8)}" width="${w}" height="${Math.round(h * 0.2)}" fill="url(#foot)"/>
    <text x="${Math.round(w * 0.05)}" y="${signature ? capY : Math.round(h * 0.965)}" font-family="OD Mono"
          font-size="${signature ? capSize : Math.round(w * 0.02)}" letter-spacing="${w * 0.004}"
          fill="#ede9df" fill-opacity="0.72">${esc(caption ?? "OPEN DECKS AT THE WAREHOUSE")}</text>
    ${
      signature
        ? `<image href="${mark}" x="${sigX}" y="${sigY}" width="${sigW}" height="${sigH}" opacity="0.95"/>`
        : ""
    }
  </g>
</svg>`;

  const r = new Resvg(svg, {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: "OD Display" },
    fitTo: { mode: "width", value: w },
  });
  return Buffer.from(r.render().asPng());
}
