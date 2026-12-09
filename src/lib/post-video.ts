import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

import { plateSvg } from "./post-art";
import { STING_DURATION, stingFrameSvg, type StingAssets } from "./sting";
import { POST_SIZES } from "./post-templates";
import {
  fontFiles,
  logoRect,
  plateSpecFor,
  sceneAssets,
  postHasGlow,
  textLayerSvg,
  type PosterContent,
} from "./post-render";

/**
 * The animated cut.
 *
 * One continuous move, not a title card glued to a poster. The venue's mark
 * builds itself in the middle of the screen, and then — instead of dissolving
 * away — it physically travels and shrinks into the slot it occupies on the
 * finished poster, while the record blooms up underneath it and the words
 * arrive in sequence. The building becomes the frame the night hangs in, which
 * is the brand architecture acted out rather than stated.
 *
 * The poster's own type layer never draws the logo. There is only ever one
 * lockup on screen: the animated one, which lands exactly where the still
 * poster puts it.
 */

export type VideoOptions = {
  fps?: number;
  /** Build the lockup first. Off gives just the poster, breathing. */
  sting?: boolean;
};

// ---------------------------------------------------------------- timeline

/** Seconds. The lockup finishes assembling, then pulls into place. */
const HOLD_AFTER_BUILD = 0.35;
const PULL_START = STING_DURATION - 1.35 + HOLD_AFTER_BUILD;
const PULL_LENGTH = 1.5;
const PULL_END = PULL_START + PULL_LENGTH;
/** How long the poster keeps turning after everything has arrived. */
const SETTLE = 3.2;
const TOTAL = PULL_END + SETTLE;

/** Degrees per second. Slow enough to read as weight, not as a fan. */
const SPIN_RATE = 46;

/** The room the mark builds in, before the poster's own artwork takes over. */
const groundSvg = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
<defs><radialGradient id="g" cx="50%" cy="45%" r="70%">
<stop offset="0%" stop-color="#17171B"/><stop offset="52%" stop-color="#0C0C0E"/><stop offset="100%" stop-color="#070708"/>
</radialGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/></svg>`;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/** 0 before `from`, 1 after `to`, eased between. */
const ramp = (t: number, from: number, to: number, ease = easeOut) =>
  ease(clamp((t - from) / (to - from)));

// ---------------------------------------------------------------- pixels

type Rgba = { data: Buffer; width: number; height: number };

const STING_KEYS = [
  "W", "A", "R", "E1", "H", "O", "U", "S", "E2", "WAVE",
  "t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9", "t10",
];

let stingCache: Promise<StingAssets> | null = null;

/** The lockup, sliced into its letters. Read once per process. */
function stingAssets(): Promise<StingAssets> {
  stingCache ??= (async () => {
    const dir = join(process.cwd(), "src/assets/sting");
    const entries = await Promise.all(
      STING_KEYS.map(async (k) => {
        const buf = await readFile(join(dir, `${k}.png`));
        return [k, `data:image/png;base64,${buf.toString("base64")}`] as const;
      }),
    );
    return Object.fromEntries(entries);
  })();
  return stingCache;
}

type Encoder = {
  width: number;
  height: number;
  frameRate: number;
  quantizationParameter: number;
  groupOfPictures: number;
  outputFilename: string;
  initialize(): void;
  addFrameRgba(data: Uint8Array): void;
  finalize(): void;
  delete(): void;
  FS: { readFile(name: string): Uint8Array };
};

/**
 * How small the moving artwork is drawn before being scaled back up.
 *
 * This one number is the render budget. Measured: rasterising the artwork is
 * essentially the entire per-frame cost — 92ms at half width against 79ms for
 * everything else combined — and it falls with the square of the divisor, so a
 * third costs 45ms. The artwork is soft light and a spinning record; the crisp
 * things (type, hairlines, crop marks, the lockup) are drawn separately at full
 * resolution and are untouched by this.
 */
const ART_DIVISOR = 3;

function renderRgba(svg: string, fonts: string[], width?: number): Rgba {
  const img = new Resvg(svg, {
    font: {
      fontFiles: fonts,
      loadSystemFonts: false,
      defaultFontFamily: "OD Display",
    },
    ...(width ? { fitTo: { mode: "width" as const, value: width } } : {}),
  }).render();
  return { data: Buffer.from(img.pixels), width: img.width, height: img.height };
}

/**
 * Bilinear upscale of the moving artwork.
 *
 * The record is drawn at half size because a full-bleed Gaussian blur costs
 * four times as much at full size and, being nothing but soft light, loses
 * nothing visible on the way back up. Everything crisp — type, hairlines, crop
 * marks, the lockup — is drawn separately at full resolution.
 */
function upscale(src: Rgba, w: number, h: number): Buffer {
  const out = Buffer.allocUnsafe(w * h * 4);
  const sx = src.width / w;
  const sy = src.height / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(src.height - 1, (y + 0.5) * sy - 0.5);
    const y0 = Math.max(0, Math.floor(fy));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(src.width - 1, (x + 0.5) * sx - 0.5);
      const x0 = Math.max(0, Math.floor(fx));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = fx - x0;
      const i00 = (y0 * src.width + x0) * 4;
      const i01 = (y0 * src.width + x1) * 4;
      const i10 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c]! + (src.data[i01 + c]! - src.data[i00 + c]!) * wx;
        const bot = src.data[i10 + c]! + (src.data[i11 + c]! - src.data[i10 + c]!) * wx;
        out[o + c] = top + (bot - top) * wy;
      }
    }
  }
  return out;
}

/**
 * Source-over with a global alpha and an optional vertical offset.
 *
 * The offset is what lets each block of type slide up as it fades in without
 * re-laying it out: the layer is rendered once and simply drawn a few pixels
 * lower to begin with.
 */
function over(
  base: Buffer,
  src: Buffer,
  w: number,
  h: number,
  opts: { alpha?: number; dy?: number } = {},
): Buffer {
  const { alpha = 1, dy = 0 } = opts;
  if (alpha <= 0.002) return base;
  const g = Math.round(clamp(alpha) * 255);
  const shift = Math.round(dy);
  for (let y = 0; y < h; y++) {
    const sy = y - shift;
    if (sy < 0 || sy >= h) continue;
    let i = (y * w) * 4;
    let j = (sy * w) * 4;
    for (let x = 0; x < w; x++, i += 4, j += 4) {
      const a = g === 255 ? src[j + 3]! : (src[j + 3]! * g) / 255;
      if (a <= 0) continue;
      if (a >= 255) {
        base[i] = src[j]!;
        base[i + 1] = src[j + 1]!;
        base[i + 2] = src[j + 2]!;
        base[i + 3] = 255;
        continue;
      }
      const inv = 255 - a;
      base[i] = (src[j]! * a + base[i]! * inv) / 255;
      base[i + 1] = (src[j + 1]! * a + base[i + 1]! * inv) / 255;
      base[i + 2] = (src[j + 2]! * a + base[i + 2]! * inv) / 255;
      base[i + 3] = Math.min(255, a + (base[i + 3]! * inv) / 255);
    }
  }
  return base;
}

// ---------------------------------------------------------------- the cut

/** One poster as an MP4. */
export async function posterMp4(
  content: PosterContent,
  o: VideoOptions = {},
): Promise<Buffer> {
  // Fifteen, and the ceiling is not time.
  //
  // Halving the per-frame cost did not let twenty through, which rules out the
  // duration limit: the encoder buffers the whole MP4 in its WebAssembly heap,
  // so what fails is the frame *count*, not the seconds spent. Fifteen is
  // verified end to end on the deployed function; twenty is not, at any speed.
  // Raising this needs the encoder streaming to disk, not a faster renderer.
  // Season 2's neon posters are stills. The animation below is built from
  // Season 1's record-and-plate artwork and would draw the old look.
  if (content.s2) throw new Error("Season 2 posts are stills for now, download the PNG.");
  const { fps = 15, sting = true } = o;
  const { width, height } = POST_SIZES[content.size];
  const fonts = await fontFiles();
  const letters = await stingAssets();
  const scenes = await sceneAssets();
  const spec = plateSpecFor(content, 0, scenes);
  const slot = logoRect(content.size);

  const start = sting ? 0 : PULL_END;
  const frames = Math.round((TOTAL - start) * fps);
  const ground = renderRgba(groundSvg(width, height), fonts).data;

  // Everything that doesn't move, drawn once at full size. The logo is absent
  // from all of them — the animated lockup is the only one on screen.
  const hasGlow = postHasGlow(content);
  const [meta, body, foot] = await Promise.all([
    textLayerSvg(content, ["meta"]),
    textLayerSvg(content, ["body"], hasGlow ? false : undefined),
    textLayerSvg(content, ["foot"]),
  ]).then((svgs) => svgs.map((svg) => renderRgba(svg, fonts).data));

  // The neon halo, on its own layer at a quarter width. Rasterising the blur at
  // full size is the single most expensive thing in the pipeline, and blur is
  // the one thing that survives being drawn small. See `glowPng`.
  const glow = hasGlow
    ? upscale(
        renderRgba(
          await textLayerSvg(content, ["body"], true),
          fonts,
          Math.round(width / 4),
        ),
        width,
        height,
      )
    : null;
  const furniture = renderRgba(
    plateSvg({ ...spec, width, height, only: "furniture" }),
    fonts,
  ).data;

  const mod = (await import("h264-mp4-encoder")) as unknown as {
    createH264MP4Encoder?: () => Promise<Encoder>;
    default?: { createH264MP4Encoder?: () => Promise<Encoder> };
  };
  const create = mod.createH264MP4Encoder ?? mod.default?.createH264MP4Encoder;
  if (!create) throw new Error("h264-mp4-encoder: no factory export");
  const encoder = await create();
  encoder.width = width;
  encoder.height = height;
  encoder.frameRate = fps;
  // The artwork is smooth gradient, which is exactly what H.264 bands on, so
  // the quantiser stays low deliberately.
  encoder.quantizationParameter = 16;
  encoder.groupOfPictures = fps;
  encoder.initialize();

  // Once the lockup has landed it stops changing, so it is drawn once more and
  // then reused for every remaining frame.
  let landed: Buffer | null = null;

  for (let i = 0; i < frames; i++) {
    const t = start + i / fps;

    // How far the mark has travelled from center stage into its slot.
    const pull = ramp(t, PULL_START, PULL_END, easeInOut);
    // The graphic arrives as the mark commits to moving.
    const arrive = ramp(t, PULL_START + 0.1, PULL_END - 0.15);

    // Always the same stack: the room, then the poster fading up over it, then
    // the words, then the mark on top. The mark is only ever drawn once.
    const frame: Buffer = Buffer.from(ground);

    if (arrive > 0.002) {
      // The record blooms up as the mark pulls away, so the poster feels like
      // it is being uncovered rather than cross-faded in.
      const grow = 0.82 + 0.18 * arrive;
      const art = renderRgba(
        plateSvg({
          ...plateSpecFor(content, t * SPIN_RATE, scenes),
          width,
          height,
          only: "art",
          disc: { ...spec.disc, size: spec.disc.size * grow },
          platters: (spec.platters ?? []).map((p) => ({ ...p, size: p.size * grow })),
        }),
        fonts,
        Math.round(width / ART_DIVISOR),
      );
      const poster = upscale(art, width, height);
      over(poster, furniture, width, height, { alpha: arrive });
      over(frame, poster, width, height, { alpha: arrive });

      // The words, each arriving on its own beat once the mark is home.
      const beats: [Buffer, number][] = [
        [meta, PULL_END - 0.45],
        // The halo rides on the same beat as the words it belongs to.
        ...(glow ? ([[glow, PULL_END - 0.25]] as [Buffer, number][]) : []),
        [body, PULL_END - 0.25],
        [foot, PULL_END + 0.05],
      ];
      for (const [layer, at] of beats) {
        const p = ramp(t, at, at + 0.55);
        over(frame, layer, width, height, { alpha: p, dy: (1 - p) * 34 });
      }
    }

    // The lockup, on top of everything, traveling into its slot.
    if (pull >= 0.999 && landed) {
      over(frame, landed, width, height);
    } else {
      const place = {
        cx: (width / 2) * (1 - pull) + (slot.x + slot.w / 2) * pull,
        cy: (height / 2) * (1 - pull) + (slot.y + slot.h / 2) * pull,
        boxW: width * 0.74 * (1 - pull) + slot.w * pull,
      };
      const mark = renderRgba(
        stingFrameSvg(t, { width, height, assets: letters, place, transparent: true }),
        fonts,
      ).data;
      if (pull >= 0.999) landed = mark;
      over(frame, mark, width, height);
    }

    encoder.addFrameRgba(frame);
  }

  encoder.finalize();
  const out = Buffer.from(encoder.FS.readFile(encoder.outputFilename));
  encoder.delete();
  return out;
}

/**
 * A single composited frame, for inspection.
 *
 * The whole compositor only runs inside the encoder, where nothing can be
 * looked at, so this exposes one moment of it as plain pixels.
 */
export async function videoFrameRgba(
  content: PosterContent,
  atSeconds: number,
): Promise<Rgba> {
  const { width, height } = POST_SIZES[content.size];
  const one = await posterMp4Frame(content, atSeconds);
  return { data: one, width, height };
}

/** Renders exactly one frame of the cut, by time. */
async function posterMp4Frame(content: PosterContent, t: number): Promise<Buffer> {
  const { width, height } = POST_SIZES[content.size];
  const fonts = await fontFiles();
  const letters = await stingAssets();
  const scenes = await sceneAssets();
  const spec = plateSpecFor(content, 0, scenes);
  const slot = logoRect(content.size);

  const pull = ramp(t, PULL_START, PULL_END, easeInOut);
  const arrive = ramp(t, PULL_START + 0.1, PULL_END - 0.15);

  const frame: Buffer = renderRgba(groundSvg(width, height), fonts).data;
  if (arrive > 0.002) {
    const grow = 0.82 + 0.18 * arrive;
    const art = renderRgba(
      plateSvg({
        ...plateSpecFor(content, t * SPIN_RATE, scenes),
        width,
        height,
        only: "art",
        disc: { ...spec.disc, size: spec.disc.size * grow },
        platters: (spec.platters ?? []).map((p) => ({ ...p, size: p.size * grow })),
      }),
      fonts,
      Math.round(width / ART_DIVISOR),
    );
    const poster = upscale(art, width, height);
    const furniture = renderRgba(
      plateSvg({ ...spec, width, height, only: "furniture" }),
      fonts,
    ).data;
    over(poster, furniture, width, height, { alpha: arrive });
    over(frame, poster, width, height, { alpha: arrive });

    const lit = postHasGlow(content);
    // meta, then the halo (only when there is one), then the words, then the
    // foot. The halo shares the words' beat so they arrive together.
    const layers: { svg: string; at: number; small?: boolean }[] = [
      { svg: await textLayerSvg(content, ["meta"]), at: PULL_END - 0.45 },
      ...(lit
        ? [
            {
              svg: await textLayerSvg(content, ["body"], true),
              at: PULL_END - 0.25,
              small: true,
            },
          ]
        : []),
      {
        svg: await textLayerSvg(content, ["body"], lit ? false : undefined),
        at: PULL_END - 0.25,
      },
      { svg: await textLayerSvg(content, ["foot"]), at: PULL_END + 0.05 },
    ];
    const parts = layers.map((l) =>
      // The halo alone is drawn small and brought back up.
      l.small
        ? upscale(renderRgba(l.svg, fonts, Math.round(width / 4)), width, height)
        : renderRgba(l.svg, fonts).data,
    );
    const ats = layers.map((l) => l.at);
    parts.forEach((layer, k) => {
      const p = ramp(t, ats[k]!, ats[k]! + 0.55);
      over(frame, layer, width, height, { alpha: p, dy: (1 - p) * 34 });
    });
  }

  const place = {
    cx: (width / 2) * (1 - pull) + (slot.x + slot.w / 2) * pull,
    cy: (height / 2) * (1 - pull) + (slot.y + slot.h / 2) * pull,
    boxW: width * 0.74 * (1 - pull) + slot.w * pull,
  };
  const mark = renderRgba(
    stingFrameSvg(t, { width, height, assets: letters, place, transparent: true }),
    fonts,
  ).data;
  over(frame, mark, width, height);
  return frame;
}
