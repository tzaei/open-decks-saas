import "server-only";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";

import { BRAND, plateSvg, type LightLead, type PlateSpec } from "./post-art";
import type { ObjectKind } from "./post-objects";
import { fitLine, fitMono, fitText, initialsOf, measure } from "./post-type";
import { POST_SIZES, type PostSize, type PostTemplate } from "./post-templates";
import { s2Png, s2Svg, type S2Poster } from "./post-s2";

/**
 * Turning a poster spec into pixels.
 *
 * One pipeline for both outputs: satori lays out the type over the SVG plate,
 * resvg rasterises. The animated story is the same function called once per
 * frame with a different `spin`, so a still and a video of the same post can
 * never drift apart in design.
 */

// ---------------------------------------------------------------- assets

const FONT_DIR = join(process.cwd(), "src/assets/fonts");

type Loaded = {
  fonts: { name: string; data: Buffer; weight: 400 | 600 | 800; style: "normal" }[];
  fontFiles: string[];
  logo: string;
  /** Licensed photographs of the room, as data URIs, keyed by name. */
  scenes: { key: string; src: string }[];
};

let cached: Promise<Loaded> | null = null;

/** Read once per process — these files never change at runtime. */
function assets(): Promise<Loaded> {
  cached ??= (async () => {
    const sceneDir = join(process.cwd(), "src/assets/scenes");
    const sceneFiles = (await readdir(sceneDir)).filter((f) => f.endsWith(".jpg")).sort();
    const scenes = await Promise.all(
      sceneFiles.map(async (f) => ({
        key: f.replace(/\.jpg$/, ""),
        src: `data:image/jpeg;base64,${(await readFile(join(sceneDir, f))).toString("base64")}`,
      })),
    );

    // Season 2's faces, cut as static instances so satori and resvg can both
    // read them: Archivo condensed for headlines and names, Archivo expanded
    // for labels, Tilt Neon for the lit wordmark, Mr Dafoe for the script.
    const files = {
      display: "ODDisplay-800.ttf",
      displayMid: "ODDisplay-600.ttf",
      mono: "ODMono-700.ttf",
      neon: "ODNeon-400.ttf",
      script: "ODScript-400.ttf",
    };
    const [display, displayMid, mono, neon, script, logo] = await Promise.all([
      ...Object.values(files).map((f) => readFile(join(FONT_DIR, f))),
      readFile(join(process.cwd(), "public/warehouse-logo.png")),
    ]);
    return {
      fonts: [
        { name: "Display", data: display!, weight: 800 as const, style: "normal" as const },
        { name: "Display", data: displayMid!, weight: 600 as const, style: "normal" as const },
        { name: "Mono", data: mono!, weight: 400 as const, style: "normal" as const },
        { name: "Neon", data: neon!, weight: 400 as const, style: "normal" as const },
        { name: "Script", data: script!, weight: 400 as const, style: "normal" as const },
      ],
      // resvg draws the type inside the plate (record label, ghost numerals),
      // so it needs the same faces satori has.
      fontFiles: Object.values(files).map((f) => join(FONT_DIR, f)),
      logo: `data:image/png;base64,${logo.toString("base64")}`,
      scenes,
    };
  })();
  return cached;
}

// ---------------------------------------------------------------- the content

/** Everything a poster needs to know, resolved before any drawing happens. */
export type PosterContent = {
  template: PostTemplate;
  size: PostSize;
  /** Small mono line above the headline. */
  eyebrow: string;
  headline: string;
  /** One supporting line under the headline. */
  subhead?: string;
  /** Hand-lettered pink script hung across the headline ("Season 2"). */
  script?: string | null;
  /** Mono detail line — genres, doors, city. */
  detail?: string;
  /** Ranked rows for the standings poster. */
  rows?: { rank: number; name: string }[];
  /** Bottom-right fine print. */
  footnote: string;
  /** Where people go. */
  url: string;
  /** Photo as a data URI, if the subject has one. */
  photo?: string | null;
  /** Big outlined numeral bleeding off the edge. */
  ghost?: string | null;
  /** Prize block, kept together by brand rule. */
  prize?: { label: string; amount: string; terms: string };
  /** Centered composition (the prize and the vote nudge) vs. bottom-anchored. */
  centered?: boolean;
  /** Small type running up the left margin. */
  ticker?: string | null;
  /** A rank or week chip set beside the eyebrow. */
  chip?: string | null;
  /**
   * Which designed arrangement to use.
   *
   * Posting the same template every week should not produce the same picture
   * every week. The variant picks between compositions that were each drawn on
   * purpose — where the record sits, which way its light falls, which platters
   * flank it, which print textures are present. It never varies color meaning:
   * gold is still the money and the venue, magenta is still the event, and the
   * type hierarchy is fixed. Same number in, same poster out, so the preview
   * always matches the download.
   */
  variant?: number;
  /**
   * Set when this is a Season 2 poster: a Season 2 competitor, or a general
   * post while Season 2 is the current season. The neon look is drawn by its
   * own renderer (post-s2.tsx); everything above stays Season 1's.
   */
  s2?: S2Poster | null;
};


/**
 * The arrangements.
 *
 * Moving the record a few percent and toggling a texture gives you the same
 * poster twice. What actually makes two posts look unrelated is a different
 * skeleton: where the type sits, which edge it hangs off, whether the record is
 * a full object, a cropped mass, or a small mark, and what else is in the room.
 *
 * Each entry below is a composition, not a random seed. They share the system —
 * the venue's mark, the gradient rule, the color meanings, the measured type —
 * and differ in everything else.
 */
export type Archetype = {
  name: string;
  /** Where the subject block sits vertically. */
  anchor: "top" | "bottom" | "center";
  align: "left" | "right" | "center";
  /** The record, in fractions of the frame. */
  disc: { cx: number; cy: number; size: number };
  /** The record as the hero's lit platter rather than a pressed object. */
  bright?: boolean;
  platters: { cx: number; cy: number; size: number; color: string; spinOffset: number }[];
  slots?: {
    cx: number;
    cy: number;
    size: number;
    rotate?: number;
    opacity?: number;
    /** Which pieces of gear are allowed to stand here. */
    pool: ObjectKind[];
  }[];
  scrim: "bottom" | "top" | "both" | "none";
  typeBed?: { cy: number; rx: number; ry: number } | null;
  dots?: boolean;
  slatBand?: boolean;
  ticker?: boolean;
  ribbon?: "top-right" | "bottom-left" | "left" | null;
  /** A photograph of the room: a hard-edged band, or filling the frame. */
  scene?: { mode: "band" | "bleed"; at?: number } | null;
  /**
   * How loud the headline is, as a multiple of the base size.
   *
   * The thing that actually made every variant feel like the same poster was
   * that the type never changed — same size, same weight, same corner, whatever
   * the artwork was doing. An arrangement is now either type-led or image-led,
   * and the difference is deliberate and large: the loudest sets the headline
   * two and a half times the size of the quietest.
   */
  typeScale?: number;
  /** How many lines the headline may stack into. Big type needs the room. */
  headLines?: number;
  /**
   * Degrees to turn the headline block.
   *
   * A poster that only ever sets type on the horizontal has one idea in it. A
   * few degrees reads as deliberate rather than broken; a full quarter turn
   * makes the words part of the architecture instead of a caption on it.
   */
  headRotate?: number;
  /**
   * Set the name as a vertical spine up the right edge instead of a block.
   *
   * Turns the type from something laid *over* the photograph into an edge of
   * the frame, which is the only arrangement here that gives the picture the
   * whole middle of the poster.
   */
  rail?: boolean;
};

/** Gear grouped by the job it can do in a composition. */
const BIG: ObjectKind[] = ["deck", "mixer", "speaker", "crate", "sleeve", "cassette"];
const SMALL: ObjectKind[] = ["headphones", "microphone", "bpm", "notes", "bingoBall", "tonearm"];
const LINEAR: ObjectKind[] = ["cable", "waveform", "eq"];
const LIGHT: ObjectKind[] = ["discoBall", "parCan"];

const ARCHETYPES: Archetype[] = [
  {
    /**
     * Nothing but the photograph and the name.
     *
     * Every other arrangement dresses the frame — a pressed record, spinning
     * platters, gear standing in the mid-ground — and on a portrait where the
     * face sits high and center, all of that lands on top of them. This one
     * clears the frame completely: no disc, no platters, no gear, no ticker.
     * The photo runs full bleed, the name sits on a single line along the
     * bottom over a scrim, and the face is left alone.
     *
     * Reserved rather than pooled. It is the answer to "this DJ's photo does
     * not survive the artwork", not one more look in the rotation.
     */
    name: "clean bottom",
    headRotate: 0,
    typeScale: 1.35,
    headLines: 1,
    anchor: "bottom",
    align: "left",
    // No room photo under the portrait: their picture is the image.
    // Parked well outside the frame. `disc` is required by the type, and an
    // off-canvas center is a surer way of drawing nothing than a zero radius.
    disc: { cx: -4, cy: 0.5, size: 0.01 },
    platters: [],
    slots: [],
    scene: null,
    scrim: "bottom",
    dots: false,
    slatBand: false,
    ticker: false,
    ribbon: null,
    typeBed: null,
  },
  {
    /**
     * The same stripped frame, set high and right.
     *
     * Layout D clears the artwork off the subject but still sets the name
     * along the bottom, which is no help at all when the DJ is standing low
     * in their own photograph — a lot of them are, because a phone held at
     * chest height in a dark room puts the person in the lower half. This
     * puts the type in the empty sky above them instead.
     *
     * Right-aligned rather than left because a subject low in frame is
     * usually also off to one side, and the right-hand top corner is the
     * emptiest part of a portrait taken that way.
     */
    name: "clean top",
    headRotate: 0,
    typeScale: 1.2,
    headLines: 2,
    anchor: "top",
    align: "right",
    disc: { cx: -4, cy: 0.5, size: 0.01 },
    platters: [],
    slots: [],
    scene: null,
    // Darkened from the top, not the bottom — the type is up there now.
    scrim: "top",
    dots: false,
    slatBand: false,
    ticker: false,
    ribbon: null,
    typeBed: null,
  },
  {
    /**
     * The name stood on its end, up the right-hand edge.
     *
     * D and E were both "the bare frame with the type somewhere else on it",
     * which is a difference you have to look for. This one is a different
     * poster: the words leave the picture entirely and become an edge of it,
     * so the photograph keeps the whole middle of the frame instead of the
     * half a block of type leaves over.
     *
     * It also solves the case neither bare layout could — a portrait with
     * the subject centered, where there is no empty top and no empty bottom
     * to put a name in, but there is always a margin.
     */
    name: "name rail",
    rail: true,
    headRotate: 0,
    // Sized against the height of the frame rather than its width, so it can
    // afford to be much louder than anything set across the short side.
    typeScale: 1.24,
    headLines: 1,
    anchor: "center",
    align: "right",
    disc: { cx: -4, cy: 0.5, size: 0.01 },
    platters: [],
    slots: [],
    scene: null,
    // Top and bottom both, because the wordmark and the address are the only
    // things left sharing the frame with the photograph.
    scrim: "both",
    dots: false,
    slatBand: false,
    ticker: false,
    ribbon: null,
    typeBed: null,
  },
  {
    name: "corner press",
    headRotate: -4,
    typeScale: 1.95,
    headLines: 2,
    anchor: "bottom",
    align: "left",
    disc: { cx: 0.76, cy: 0.26, size: 0.6 },
    platters: [
      { cx: -0.02, cy: 0.16, size: 0.36, color: BRAND.hazeDeep, spinOffset: 60 },
    ],
    slots: [
      { cx: 0.2, cy: 0.44, size: 380, rotate: -12, opacity: 0.6, pool: SMALL },
      { cx: 0.9, cy: 0.32, size: 240, rotate: 10, opacity: 0.4, pool: LINEAR },
    ],
    scrim: "bottom",
    scene: { mode: "band", at: 0.2 },
    dots: true,
    slatBand: true,
    ticker: true,
  },
  {
    name: "mass left",
    headRotate: -5,
    typeScale: 1.15,
    headLines: 2,
    anchor: "bottom",
    align: "right",
    disc: { cx: 0.08, cy: 0.36, size: 1.05 },
    platters: [
      { cx: 1.04, cy: 0.6, size: 0.4, color: BRAND.reflection, spinOffset: -50 },
    ],
    slots: [
      { cx: 0.78, cy: 0.18, size: 440, rotate: 8, opacity: 0.5, pool: LINEAR },
      { cx: 0.84, cy: 0.44, size: 260, rotate: -8, opacity: 0.45, pool: SMALL },
    ],
    scrim: "bottom",
    dots: false,
    slatBand: true,
    ticker: false,
  },
  {
    name: "split field",
    headRotate: 3,
    typeScale: 1.7,
    headLines: 2,
    anchor: "bottom",
    align: "left",
    disc: { cx: 0.5, cy: 0.22, size: 0.46 },
    platters: [
      { cx: 0.06, cy: 0.1, size: 0.28, color: BRAND.acidDeep, spinOffset: 30 },
      { cx: 0.95, cy: 0.13, size: 0.24, color: BRAND.reflection, spinOffset: -20 },
    ],
    slots: [
      { cx: 0.83, cy: 0.4, size: 330, rotate: 6, opacity: 0.55, pool: BIG },
      { cx: 0.16, cy: 0.42, size: 220, rotate: -10, opacity: 0.45, pool: SMALL },
    ],
    scrim: "bottom",
    dots: true,
    slatBand: false,
    ticker: true,
  },
  {
    name: "type stack",
    headRotate: -7,
    typeScale: 2.45,
    headLines: 3,
    anchor: "top",
    align: "left",
    disc: { cx: 0.8, cy: 0.84, size: 0.5 },
    platters: [
      { cx: 0.14, cy: 0.94, size: 0.3, color: BRAND.hazeDeep, spinOffset: -35 },
    ],
    slots: [
      { cx: 0.24, cy: 0.72, size: 350, rotate: -6, opacity: 0.55, pool: BIG },
      { cx: 0.56, cy: 0.56, size: 230, rotate: 12, opacity: 0.42, pool: SMALL },
    ],
    scrim: "top",
    scene: { mode: "band", at: 0.62 },
    dots: true,
    slatBand: true,
    ticker: true,
  },
  {
    name: "hero echo",
    typeScale: 1.0,
    headLines: 2,
    anchor: "center",
    align: "center",
    disc: { cx: 0.5, cy: 0.43, size: 0.86 },
    bright: true,
    platters: [
      { cx: 0.03, cy: 0.22, size: 0.4, color: BRAND.acidDeep, spinOffset: 40 },
      { cx: 0.99, cy: 0.74, size: 0.44, color: BRAND.reflection, spinOffset: -25 },
    ],
    scrim: "none",
    typeBed: { cy: 0.52, rx: 0.62, ry: 0.26 },
    dots: false,
    slatBand: false,
    ticker: true,
  },
  {
    // The same composition, shot in the room. The prize and the vote nudge are
    // locked to a centered arrangement, so without this pair they were the two
    // templates that could never carry a photograph — which is most of what
    // actually gets posted. The scrim runs top and bottom here because the
    // photograph, unlike a flat ground, can be bright anywhere.
    name: "hero echo photo",
    typeScale: 1.0,
    headLines: 2,
    anchor: "center",
    align: "center",
    disc: { cx: 0.5, cy: 0.43, size: 0.86 },
    bright: true,
    platters: [
      { cx: 0.03, cy: 0.22, size: 0.4, color: BRAND.acidDeep, spinOffset: 40 },
      { cx: 0.99, cy: 0.74, size: 0.44, color: BRAND.reflection, spinOffset: -25 },
    ],
    scrim: "both",
    typeBed: { cy: 0.52, rx: 0.62, ry: 0.26 },
    scene: { mode: "bleed" },
    dots: false,
    slatBand: false,
    ticker: true,
  },
  {
    name: "low sun",
    headRotate: 4,
    typeScale: 1.8,
    headLines: 2,
    anchor: "top",
    align: "left",
    disc: { cx: 0.44, cy: 1.04, size: 1.12 },
    platters: [
      { cx: 0.94, cy: 0.26, size: 0.34, color: BRAND.reflection, spinOffset: 20 },
    ],
    slots: [
      { cx: 0.16, cy: 0.6, size: 360, rotate: -4, opacity: 0.5, pool: BIG },
      { cx: 0.82, cy: 0.5, size: 250, rotate: 8, opacity: 0.45, pool: SMALL },
    ],
    scrim: "top",
    dots: false,
    slatBand: true,
    ticker: true,
  },
  {
    name: "three platters",
    headRotate: -3,
    typeScale: 1.55,
    headLines: 2,
    anchor: "bottom",
    align: "left",
    disc: { cx: 0.5, cy: 0.19, size: 0.32 },
    platters: [
      { cx: 0.14, cy: 0.24, size: 0.34, color: BRAND.hazeDeep, spinOffset: 50 },
      { cx: 0.86, cy: 0.24, size: 0.34, color: BRAND.acidDeep, spinOffset: -50 },
    ],
    slots: [
      { cx: 0.86, cy: 0.44, size: 280, rotate: 14, opacity: 0.55, pool: SMALL },
      { cx: 0.18, cy: 0.46, size: 240, rotate: -12, opacity: 0.45, pool: BIG },
    ],
    scrim: "bottom",
    dots: true,
    slatBand: false,
    ticker: false,
  },
  {
    name: "right column",
    typeScale: 1.25,
    headLines: 3,
    anchor: "center",
    align: "right",
    disc: { cx: 0.14, cy: 0.52, size: 0.72 },
    platters: [
      { cx: 0.9, cy: 0.06, size: 0.3, color: BRAND.acidDeep, spinOffset: -15 },
      { cx: 0.7, cy: 0.98, size: 0.36, color: BRAND.reflection, spinOffset: 45 },
    ],
    slots: [
      { cx: 0.8, cy: 0.3, size: 290, rotate: -8, opacity: 0.5, pool: BIG },
      { cx: 0.66, cy: 0.84, size: 190, rotate: 10, opacity: 0.35, pool: SMALL },
    ],
    scrim: "both",
    typeBed: { cy: 0.5, rx: 0.5, ry: 0.24 },
    scene: { mode: "bleed" },
    dots: true,
    slatBand: true,
    ticker: false,
  },
  {
    name: "gear wall",
    typeScale: 1.5,
    headLines: 2,
    anchor: "bottom",
    align: "left",
    disc: { cx: 0.9, cy: 0.9, size: 0.34 },
    platters: [{ cx: 0.06, cy: 0.05, size: 0.22, color: BRAND.hazeDeep, spinOffset: 20 }],
    scene: { mode: "band", at: 0.4 },
    slots: [
      { cx: 0.2, cy: 0.16, size: 250, rotate: -6, opacity: 0.5, pool: BIG },
      { cx: 0.5, cy: 0.2, size: 220, rotate: 5, opacity: 0.45, pool: SMALL },
      { cx: 0.8, cy: 0.15, size: 240, rotate: -9, opacity: 0.5, pool: BIG },
      { cx: 0.34, cy: 0.42, size: 210, rotate: 8, opacity: 0.42, pool: SMALL },
      { cx: 0.68, cy: 0.44, size: 230, rotate: -4, opacity: 0.45, pool: LINEAR },
    ],
    scrim: "bottom",
    dots: true,
    slatBand: false,
    ticker: true,
  },
  {
    name: "one big thing",
    typeScale: 1.3,
    headLines: 2,
    anchor: "bottom",
    align: "right",
    disc: { cx: 0.1, cy: 0.86, size: 0.34 },
    platters: [{ cx: 0.96, cy: 0.08, size: 0.26, color: BRAND.reflection, spinOffset: -30 }],
    slots: [],
    scene: { mode: "band", at: 0.58 },
    scrim: "bottom",
    dots: false,
    slatBand: true,
    ticker: true,
  },
  {
    name: "under the beam",
    headRotate: 2,
    typeScale: 1.75,
    headLines: 2,
    anchor: "bottom",
    align: "left",
    disc: { cx: 0.72, cy: 0.62, size: 0.56 },
    platters: [{ cx: 0.04, cy: 0.72, size: 0.28, color: BRAND.acidDeep, spinOffset: 35 }],
    slots: [
      { cx: 0.28, cy: 0.14, size: 460, rotate: 0, opacity: 0.7, pool: LIGHT },
      { cx: 0.86, cy: 0.2, size: 220, rotate: 10, opacity: 0.4, pool: SMALL },
    ],
    scrim: "bottom",
    scene: { mode: "band", at: 0.28 },
    dots: true,
    slatBand: true,
    ticker: false,
  },
  {
    name: "scatter",
    typeScale: 1.05,
    headLines: 2,
    anchor: "bottom",
    align: "left",
    disc: { cx: 0.82, cy: 0.12, size: 0.44 },
    platters: [{ cx: 0.06, cy: 0.36, size: 0.26, color: BRAND.reflection, spinOffset: 15 }],
    slots: [
      { cx: 0.26, cy: 0.14, size: 300, rotate: -22, opacity: 0.85, pool: SMALL },
      { cx: 0.6, cy: 0.3, size: 260, rotate: 16, opacity: 0.7, pool: BIG },
      { cx: 0.9, cy: 0.44, size: 230, rotate: -12, opacity: 0.65, pool: SMALL },
      { cx: 0.14, cy: 0.52, size: 210, rotate: 28, opacity: 0.6, pool: LINEAR },
    ],
    scrim: "bottom",
    ribbon: "top-right",
    scene: { mode: "band", at: 0.46 },
    dots: true,
    slatBand: false,
    ticker: true,
  },
  {
    name: "sash",
    headRotate: 6,
    typeScale: 2.05,
    headLines: 2,
    anchor: "top",
    align: "right",
    disc: { cx: 0.3, cy: 0.74, size: 0.7 },
    platters: [{ cx: 0.94, cy: 0.92, size: 0.3, color: BRAND.hazeDeep, spinOffset: -20 }],
    slots: [
      { cx: 0.72, cy: 0.48, size: 340, rotate: -14, opacity: 0.8, pool: SMALL },
      { cx: 0.12, cy: 0.34, size: 240, rotate: 10, opacity: 0.55, pool: LINEAR },
    ],
    scrim: "top",
    ribbon: "bottom-left",
    scene: { mode: "bleed" },
    dots: false,
    slatBand: true,
    ticker: false,
  },
  {
    name: "marquee",
    typeScale: 1.4,
    headLines: 2,
    anchor: "center",
    align: "center",
    disc: { cx: 0.5, cy: 0.34, size: 0.4 },
    platters: [
      { cx: 0.02, cy: 0.44, size: 0.24, color: BRAND.hazeDeep, spinOffset: 40 },
      { cx: 0.98, cy: 0.5, size: 0.26, color: BRAND.reflection, spinOffset: -40 },
    ],
    slots: [
      { cx: 0.16, cy: 0.14, size: 200, rotate: -12, opacity: 0.45, pool: SMALL },
      { cx: 0.84, cy: 0.14, size: 210, rotate: 12, opacity: 0.45, pool: SMALL },
      { cx: 0.18, cy: 0.82, size: 220, rotate: 8, opacity: 0.4, pool: LINEAR },
      { cx: 0.82, cy: 0.82, size: 230, rotate: -8, opacity: 0.45, pool: BIG },
    ],
    scrim: "none",
    typeBed: { cy: 0.52, rx: 0.58, ry: 0.22 },
    dots: true,
    slatBand: false,
    ticker: true,
  },
];

/**
 * The centered arrangements, reserved for the wordmark posters.
 *
 * These set their type over the middle of a lit record and dim it to hold the
 * words. That is right for the prize and the vote nudge, whose subject *is* the
 * record — and wrong for a night or a DJ, where it just muddies the center. So
 * they are reserved rather than shared, and the pair alternates by variant.
 */
const CENTERED = ["hero echo", "hero echo photo"];

/**
 * Held out of the rotation and asked for by name.
 *
 * Keeping it out of `pool` also means variants 0–2 still resolve to exactly the
 * arrangements they always did — a poster someone saved last week still looks
 * like the one they saved.
 */
const CLEAN = "clean bottom";
const CLEAN_TOP = "clean top";
const RAIL = "name rail";

/** The arrangement for a variant, and the lighting that goes with it. */
export function archetypeFor(c: PosterContent): {
  plan: Archetype;
  lead: LightLead;
  phase: number;
} {
  const v = c.variant ?? 0;
  // The prize and the vote nudge are the wordmark's own poster: they always use
  // the hero echo, because that layout is the brand's front page.
  // The hero echo sets its type over the middle of a lit record and dims it to
  // hold the words. That is right for the wordmark posters, whose subject *is*
  // the record — and wrong for a night or a DJ, where it just muddies the
  // center. So it is reserved rather than shared.
  // Both centered arrangements are held back from the pool, which also keeps the
  // variant-to-arrangement mapping of every other template exactly as it was —
  // a post generated last week still looks like itself.
  const pool = ARCHETYPES.filter(
    (a) =>
      !CENTERED.includes(a.name) &&
      a.name !== CLEAN &&
      a.name !== CLEAN_TOP &&
      a.name !== RAIL,
  );
  // Layout D on a competitor's poster: the plain one, for a photo the artwork
  // would otherwise cover. Only for `dj` — the other templates have no face to
  // protect, and a bare frame would just look unfinished.
  const clean = c.template === "dj" && v === 3;
  // Layout E: the name on its end up the right edge, so the photograph keeps
  // the middle of the frame. `clean top` stays defined and stays out of the
  // pool — variants 0–2 must keep resolving to exactly what they always did.
  const railed = c.template === "dj" && v === 4;
  const plan = railed
    ? ARCHETYPES.find((a) => a.name === RAIL)!
    : clean
    ? ARCHETYPES.find((a) => a.name === CLEAN)!
    : c.centered
      ? ARCHETYPES.find((a) => a.name === pick(v, 9, CENTERED))!
      : pool[v % pool.length]!;
  return {
    plan,
    lead: pick(v, 4, ["haze", "acid", "blue"] as LightLead[]),
    phase: pick(v, 5, [0, 72, 144, 216, 288]),
  };
}

/**
 * Deterministic hash, salted per axis so choices don't move in lockstep.
 *
 * The full murmur3 finalizer — three mixing rounds — and not for ceremony. An
 * earlier single-round version left the low bits almost unmixed for small
 * consecutive seeds, and since every choice here ends in `% options.length`, the
 * low bits are the only ones that count. Across variants 0–13 a two-option list
 * came back as fourteen identical answers, which is why successive variants of
 * the same poster kept arriving in the same colors with the same gear.
 */
function hash32(seed: number, salt: number): number {
  let h = (Math.imul(seed + 1, 0x9e3779b1) + Math.imul(salt + 1, 0x7feb352d)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function pick<T>(seed: number, salt: number, options: readonly T[]): T {
  return options[hash32(seed, salt) % options.length]!;
}

/** Tracking on the foot's fine print, as a fraction of its size. */
const FOOT_TRACK = 0.1;

/** Width of the venue mark inside the content column. */
const LOGO_W = (col: number) => Math.round(col * 0.37);

/** Native aspect of `warehouse-logo.png`. */
const LOGO_AR = 1600 / 486;

/**
 * Where the venue mark sits on the finished poster.
 *
 * Exported because the animated cut does not draw the logo into the type layer
 * at all — it flies the real, built lockup into this rectangle instead.
 */
export function logoRect(size: PostSize): { x: number; y: number; w: number; h: number } {
  const mx = metricsFor(size);
  const w = LOGO_W(mx.col);
  return { x: mx.m, y: mx.m, w, h: w / LOGO_AR };
}

const GLOW = (c: string) => `0 0 26px ${c}80, 0 0 72px ${c}4d, 0 0 150px ${c}26`;
/** A lit tube: a tight, bright halo hugging the glass, then the spill. */
const TUBE = (c: string) => `0 0 8px ${c}, 0 0 24px ${c}cc, 0 0 64px ${c}80, 0 0 140px ${c}40`;

// ---------------------------------------------------------------- layout

type Metrics = {
  w: number;
  h: number;
  m: number;
  col: number;
  /** Base mono label size for this canvas. */
  label: number;
  rule: number;
};

function metricsFor(size: PostSize): Metrics {
  const { width: w, height: h } = POST_SIZES[size];
  const m = size === "story" ? 96 : 80;
  return { w, h, m, col: w - m * 2, label: size === "story" ? 25 : 23, rule: 3 };
}

/**
 * How long the vertical name may run, and how wide a band it may occupy.
 *
 * Length is measured down the poster rather than across it, which is the whole
 * point of the arrangement — and it stops short of the foot so the address
 * never has the name landing on top of it.
 */
const RAIL_LEN = (mx: Metrics) => Math.round(mx.h * 0.6);
const RAIL_THICK = (mx: Metrics) => Math.round(mx.w * 0.34);

/**
 * Where to shove the rail so that it lands against the right margin.
 *
 * Worked out from the box's center rather than its corner, because the
 * renderer turns an element about its middle and ignores a transform origin —
 * a corner-based placement swung the whole name off the bottom-right of the
 * poster. A rotation about the center leaves the center where it was, so the
 * arithmetic is just "put the center where the band's center belongs".
 */
function railShift(mx: Metrics): { x: number; y: number } {
  const len = RAIL_LEN(mx);
  const thick = RAIL_THICK(mx);
  // Stops above the address line, which owns the foot of every poster.
  const bottom = mx.h - mx.m - Math.round(mx.h * 0.11);
  return {
    x: mx.w - mx.m - thick / 2 - len / 2,
    y: bottom - len / 2 - thick / 2,
  };
}

/** A mono label: the gear-label voice, wide tracking, always uppercase. */
function Label({
  children,
  color,
  size,
  tracking = 0.2,
  align = "left",
}: {
  children: string;
  color: string;
  size: number;
  tracking?: number;
  align?: "left" | "right";
}) {
  return (
    <div
      style={{
        display: "flex",
        fontFamily: "Mono",
        fontSize: size,
        letterSpacing: size * tracking,
        color,
        textTransform: "uppercase",
        textAlign: align,
      }}
    >
      {children}
    </div>
  );
}

/** The gradient hairline the site uses between sections. */
function Rule({ width, height = 3 }: { width: number; height?: number }) {
  return (
    <div
      style={{
        display: "flex",
        width,
        height,
        background: `linear-gradient(90deg, ${BRAND.haze} 0%, ${BRAND.acid} 46%, ${BRAND.reflection} 100%)`,
        opacity: 0.9,
      }}
    />
  );
}

/**
 * The frame every poster shares: the venue's gold mark and the season line at
 * the top, the gradient rule and the address at the foot. Two brands, one gold
 * thread — the venue holds the structure, the event holds the light.
 */
export type FramePart = "logo" | "meta" | "body" | "foot";

function Frame({
  mx,
  logo,
  content,
  children,
  parts,
}: {
  mx: Metrics;
  logo: string;
  content: PosterContent;
  children: React.ReactNode;
  /** Which parts to draw. The rest keep their space but stay invisible, so
      every part lands in exactly the same place whichever set is drawn. */
  parts?: FramePart[];
}) {
  const { m, col, label } = mx;
  const on = (p: FramePart) => (!parts || parts.includes(p) ? 1 : 0);
  const { plan } = archetypeFor(content);
  const anchor = content.size === "story" && plan.anchor === "center" ? "bottom" : plan.anchor;
  const align = plan.align;

  // The foot is one row, always. A wrapped address turns the most formal line
  // on the poster into a ragged block, so the fine print is measured against
  // the space the URL actually leaves it and sized to fit on a single line.
  const urlWidth = measure(content.url.toUpperCase(), "mono", label, label * 0.16);
  const footSize = fitMono(
    content.footnote.toUpperCase(),
    Math.max(80, col - urlWidth - 44),
    label * 0.86,
    FOOT_TRACK,
  );
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: `${m}px ${m}px ${Math.round(m * 0.86)}px`,
        position: "relative",
        fontFamily: "Display",
      }}
    >
      {/* ---- top: the building ---- */}
      <div style={{ display: "flex", flexDirection: "column", width: col }}>
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            width: col,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} alt="" width={LOGO_W(col)} style={{ opacity: on("logo") }} />
        </div>
        <div
          style={{
            display: "flex",
            width: col,
            height: 1,
            marginTop: 26,
            opacity: on("meta"),
            background: `linear-gradient(90deg, ${BRAND.gold}59 0%, ${BRAND.gold}1a 60%, transparent 100%)`,
          }}
        />
      </div>

      {/* ---- the subject ---- */}
      {plan.rail ? (
        /* Stood on its end against the right margin.
         *
         * Laid out as an ordinary horizontal block and then turned a quarter
         * turn, which is the only way to get real type on its side out of a
         * layout engine that has no writing-mode: the words are measured and
         * broken along the *height* of the poster, so a name can be far louder
         * here than one set across the short side ever could.
         *
         * Placed entirely by transform rather than by offsets. A rotation does
         * not change the box the engine reserved, so anything positioned by
         * `left`/`top` as well would be fighting a rectangle that is no longer
         * where its contents are; translating from a corner origin keeps one
         * source of truth for where the rail actually is.
         */
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: RAIL_LEN(mx),
            height: RAIL_THICK(mx),
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            justifyContent: "flex-end",
            opacity: on("body"),
            transform: `translate(${railShift(mx).x}px, ${railShift(mx).y}px) rotate(-90deg)`,
          }}
        >
          {children}
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent:
              anchor === "top" ? "flex-start" : anchor === "center" ? "center" : "flex-end",
            alignItems:
              align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
            flex: 1,
            width: col,
            paddingTop: anchor === "top" ? mx.h * 0.035 : 30,
            paddingBottom: anchor === "bottom" ? mx.h * 0.04 : 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              width: col,
              alignItems:
                align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
              opacity: on("body"),
            }}
          >
            {children}
          </div>
        </div>
      )}

      {/* ---- foot: where to go, and the honest small print ---- */}
      <div style={{ display: "flex", flexDirection: "column", width: col, opacity: on("foot") }}>
        <Rule width={col} />
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            width: col,
            marginTop: 22,
          }}
        >
          <Label color={BRAND.bone} size={label} tracking={0.16}>
            {content.url}
          </Label>
          <Label color={BRAND.boneDim} size={footSize} tracking={FOOT_TRACK} align="right">
            {content.footnote}
          </Label>
        </div>
      </div>
    </div>
  );
}

/** The middle block: differs per template, always fits by measurement. */
/**
 * Does this poster have lit type on it?
 *
 * Only the glowing posters pay for the extra pass, so a night or a standings
 * board — which have no glow at all — render exactly as before.
 */
function needsGlow(c: PosterContent): boolean {
  return !c.rows?.length;
}

function Body({
  mx,
  c,
  glow,
}: {
  mx: Metrics;
  c: PosterContent;
  /**
   * Which of the two passes this is.
   *
   * `true` — the glow pass: only the lit type is drawn, with its halo.
   * `false` — the crisp pass: everything is drawn, with no halo.
   * `undefined` — one pass that does both, for callers that don't composite.
   */
  glow?: boolean;
}) {
  const { col, label } = mx;
  const story = c.size === "story";
  // Hidden, not removed. The glow pass has to lay out identically to the crisp
  // one or the halo lands off its letters.
  const dim = glow === true ? { opacity: 0 } : undefined;
  // In the glow pass the letters themselves are knocked out and only their halo
  // is kept. Without this the pass would also carry a quarter-resolution copy of
  // the text, and the soft edge of that copy would creep past the crisp letters
  // composited over it — which reads as blurred type, not as neon.
  const lit = (color: string) =>
    glow === false
      ? {}
      : glow === true
        ? { textShadow: GLOW(color), color: "transparent" }
        : { textShadow: GLOW(color) };
  const tube = (color: string) =>
    glow === false
      ? {}
      : glow === true
        ? { textShadow: TUBE(color), color: "transparent" }
        : { textShadow: TUBE(color) };
  const litColor = (color: string) => (glow === true ? "transparent" : color);
  const { plan } = archetypeFor(c);
  const items =
    plan.align === "right" ? "flex-end" : plan.align === "center" ? "center" : "flex-start";

  if (c.rows?.length) {
    // Six rows (the Final six) need the room five never did, or the list
    // pushes the heading up into the venue mark on a square.
    const dense = c.rows.length > 5;
    const packed = c.rows.length > 6;
    const rowSize = story ? (packed ? 62 : 74) : packed ? 44 : dense ? 54 : 62;
    const rowPad = packed ? 5 : dense ? 9 : 14;
    return (
      <div style={{ display: "flex", flexDirection: "column", width: col, alignItems: items }}>
        <Label color={BRAND.acid} size={label} tracking={0.28}>
          {c.eyebrow}
        </Label>
        <div
          style={{
            display: "flex",
            fontSize: story ? 132 : 112,
            lineHeight: 0.88,
            color: BRAND.bone,
            marginTop: 10,
          }}
        >
          {c.headline.toUpperCase()}
        </div>
        <div style={{ display: "flex", flexDirection: "column", width: col, marginTop: dense ? 22 : 34 }}>
          {c.rows.map((row) => {
            const nameSize = fitLine(
              row.name,
              "display",
              col - (story ? 150 : 128),
              rowSize,
              0,
              26,
            );
            const tone =
              row.rank === 1 ? BRAND.gold : row.rank <= 3 ? BRAND.acid : BRAND.bone;
            return (
              <div
                key={row.rank}
                style={{
                  display: "flex",
                  alignItems: "center",
                  width: col,
                  paddingTop: rowPad,
                  paddingBottom: rowPad,
                  borderTop: `1px solid ${BRAND.bone}1f`,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    width: story ? 130 : 110,
                    fontFamily: "Mono",
                    fontSize: rowSize * 0.5,
                    color: tone,
                    letterSpacing: 2,
                  }}
                >
                  {String(row.rank).padStart(2, "0")}
                </div>
                <div style={{ display: "flex", fontSize: nameSize, color: tone, lineHeight: 1 }}>
                  {row.name}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (c.prize) {
    const amount = fitLine(c.prize.amount, "display", col, story ? 300 : 250, 0, 90);
    // The neon sign: OPEN DECKS bent from warm tube, the season hung across
    // it in pink script. Cream cores in the crisp pass, coloured halos in the
    // glow pass, the way a lit tube actually looks.
    // Stacked like the site's sign (NeonLockup): one word per line, the
    // script at 0.9 of the tube's size, tucked up and set right by half an em.
    const words = c.headline.toUpperCase().split(/\s+/).filter(Boolean);
    const widest = words.reduce((w, x) => (x.length > w.length ? x : w), "");
    const headSize = fitLine(widest, "neon", col * 0.62, story ? 220 : 180, 0, 60);
    const head = { size: headSize, lines: words };
    const scriptSize = Math.round(headSize * 0.9);
    const sub = fitLine(c.subhead ?? "", "display", col, story ? 92 : 78, 0, 34);
    return (
      <div style={{ display: "flex", flexDirection: "column", width: col, alignItems: "center" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            fontFamily: "Neon",
            fontSize: head.size,
            letterSpacing: Math.round(head.size * 0.02),
            color: BRAND.tube,
            ...tube(BRAND.amber),
            lineHeight: 0.92,
          }}
        >
          {head.lines.map((line) => (
            <div key={line} style={{ display: "flex" }}>
              {line}
            </div>
          ))}
        </div>
        {c.script && (
          <div
            style={{
              display: "flex",
              fontFamily: "Script",
              fontSize: scriptSize,
              color: BRAND.tubePink,
              ...tube(BRAND.haze),
              lineHeight: 1,
              marginTop: -Math.round(scriptSize * 0.06),
              marginBottom: Math.round(scriptSize * 0.14),
              marginLeft: Math.round(scriptSize * 0.5),
              transform: "rotate(-6deg)",
            }}
          >
            {c.script}
          </div>
        )}
        {c.subhead && (
          <div
            style={{
              display: "flex",
              fontSize: sub,
              color: BRAND.bone,
              marginTop: 4,
              lineHeight: 1,
              ...dim,
            }}
          >
            {c.subhead}
          </div>
        )}
        {/* The number and its terms are one block. Never separated. */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: story ? 60 : 46,
            ...dim,
          }}
        >
          <Label color={BRAND.gold} size={label} tracking={0.32}>
            {c.prize.label}
          </Label>
          <div
            style={{
              display: "flex",
              fontSize: amount,
              color: BRAND.gold,
              lineHeight: 0.92,
              marginTop: 8,
            }}
          >
            {c.prize.amount}
          </div>
          <div
            style={{
              display: "flex",
              fontFamily: "Mono",
              fontSize: label * 0.94,
              color: BRAND.boneDim,
              marginTop: 12,
            }}
          >
            {c.prize.terms}
          </div>
        </div>
      </div>
    );
  }

  // The default: a big measured headline over a supporting line. Caps, like
  // the site's display type — and cased before measuring, since the fitter
  // sizes whatever string it is handed.
  //
  // On the rail the line runs down the poster, so it is measured against the
  // frame's height. Everything under the name is dropped there: a bio and a
  // genre pill turned on their side would be three stacked spines of small
  // type, and the arrangement exists to hand the picture back the middle of
  // the frame rather than to rotate the same block of information.
  const railed = plan.rail === true;
  const measureWidth = railed ? RAIL_LEN(mx) : col;
  const head = fitText({
    text: c.headline.toUpperCase(),
    face: "display",
    maxWidth: measureWidth,
    // The vote nudge is one enormous line by rule; everything else takes the
    // arrangement's own voice.
    maxLines: c.template === "vote" ? 1 : (plan.headLines ?? 2),
    max: Math.round(
      (c.template === "vote"
        ? story
          ? 430
          : 340
        : c.template === "dj"
          ? story
            ? 250
            : 210
          : story
            ? 178
            : 150) * (c.template === "vote" ? 1 : (plan.typeScale ?? 1)),
    ),
    min: 46,
    leading: 0.86,
    /*
     * A ceiling, not just a line count.
     *
     * The text block is anchored to the bottom of the frame, so it grows
     * upward — and a two-line name over a four-line bio grew straight through
     * the venue logo. "LILY NOVA" printed its eyebrow across "AT THE TAVERN".
     * Capping the headline's height makes a long name shrink to fit instead of
     * pushing the stack off the top, which is what a poster with a fixed frame
     * has to do.
     *
     * A third of the frame. Enough for two big lines, never enough to reach
     * the masthead.
     */
    maxHeight: railed ? undefined : Math.round(POST_SIZES[c.size].height * 0.33),
  });
  const subSize = c.subhead && !railed
    ? fitText({
        text: c.subhead,
        face: "displayMid",
        maxWidth: col,
        maxLines: 2,
        max: story ? 60 : 50,
        min: 28,
        leading: 1.08,
      })
    : null;
  const headColor = c.template === "night" ? BRAND.bone : BRAND.haze;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: railed ? measureWidth : col,
        alignItems: railed ? "flex-start" : items,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", ...dim }}>
        <div
          style={{
            display: "flex",
            width: 34,
            height: 3,
            background: c.template === "night" ? BRAND.acid : BRAND.haze,
            marginRight: 16,
          }}
        />
        <Label
          color={c.template === "night" ? BRAND.acid : BRAND.haze}
          size={label}
          tracking={0.28}
        >
          {c.eyebrow}
        </Label>
        {c.chip && (
          <div
            style={{
              display: "flex",
              marginLeft: 18,
              paddingTop: 5,
              paddingBottom: 5,
              paddingLeft: 14,
              paddingRight: 14,
              background: `${BRAND.gold}1f`,
              border: `1px solid ${BRAND.gold}66`,
            }}
          >
            <Label color={BRAND.gold} size={label * 0.8} tracking={0.2}>
              {c.chip}
            </Label>
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: railed ? "flex-start" : items,
          marginTop: railed ? 10 : 18,
          ...(plan.headRotate
            ? {
                transform: `rotate(${plan.headRotate}deg)`,
                transformOrigin: items === "flex-end" ? "right center" : "left center",
              }
            : {}),
          // Every headline is lit, including the bone ones. A night's type
          // stays bone — it is the announcement, not the shout — but it gets the
          // magenta spill around it, which is what makes these read as a neon
          // sign rather than as white text on a dark photograph.
          ...lit(BRAND.haze),
        }}
      >
        {head.lines.map((line, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              fontSize: head.size,
              lineHeight: 0.86,
              color: litColor(headColor),
            }}
          >
            {line}
          </div>
        ))}
      </div>

      {subSize && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: items,
            marginTop: 22,
            ...dim,
          }}
        >
          {subSize.lines.map((line, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                fontFamily: "Display",
                fontWeight: 600,
                fontSize: subSize.size,
                lineHeight: 1.08,
                color: BRAND.bone,
              }}
            >
              {line}
            </div>
          ))}
        </div>
      )}

      {c.detail && !railed && (
        <div style={{ display: "flex", marginTop: 24, alignItems: "center", ...dim }}>
          <div
            style={{
              display: "flex",
              paddingTop: 9,
              paddingBottom: 9,
              paddingLeft: 18,
              paddingRight: 18,
              border: `1px solid ${BRAND.bone}33`,
              borderRadius: 999,
            }}
          >
            <Label color={BRAND.boneDim} size={label * 0.86} tracking={0.18}>
              {c.detail}
            </Label>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the plate

/** Where the record and the platters sit, per template and canvas. */
export function plateSpecFor(
  c: PosterContent,
  spin: number,
  scenes: { key: string; src: string }[] = [],
): PlateSpec {
  const { width: w, height: h } = POST_SIZES[c.size];
  const { plan, lead, phase } = archetypeFor(c);
  const v = c.variant ?? 0;
  const featured = c.template === "dj" && !!c.photo;

  // The bare arrangement really is bare. A featured portrait normally forces
  // the record into the top corner regardless of the plan, which is what made
  // parking it off-frame in the archetype do nothing — this is the override
  // that has to know about it, or layout D ends up with the one element it
  // exists to remove.
  const bare = plan.name === CLEAN || plan.name === CLEAN_TOP || plan.name === RAIL;

  // A featured portrait owns the frame, whatever the arrangement: the record
  // steps back to a corner so it frames the subject rather than sitting on top
  // of them, and the gear stays out of the way entirely.
  const disc = bare
    ? { cx: -w, cy: -h, size: w * 0.01 }
    : featured
      ? { cx: w * 0.85, cy: h * 0.18, size: w * 0.56 }
      : { cx: w * plan.disc.cx, cy: h * plan.disc.cy, size: w * plan.disc.size };

  return {
    width: w,
    height: h,
    disc,
    platters: plan.platters.map((p) => ({
      cx: w * p.cx,
      cy: h * p.cy,
      size: w * p.size,
      color: p.color,
      spinOffset: p.spinOffset,
    })),
    // Each slot draws from its own pool, salted by position, so one arrangement
    // furnishes itself differently every time without any slot ever getting a
    // piece of gear that doesn't belong in it.
    objects: featured
      ? []
      : (plan.slots ?? []).map((slot, i) => ({
          kind: pick(v, 20 + i * 7, slot.pool),
          cx: slot.cx,
          cy: slot.cy,
          size: slot.size * (c.size === "story" ? 1.15 : 1),
          rotate: slot.rotate,
          opacity: slot.opacity,
          accent: lead === "acid" ? BRAND.acid : lead === "blue" ? BRAND.reflection : BRAND.haze,
        })),
    spin: spin + phase,
    lightLead: lead,
    // The week number, printed hollow and bleeding off the edge.
    ghost: bare ? null : (c.ghost ?? null),
    ticker: plan.ticker ? (c.ticker ?? null) : null,
    ribbon: plan.ribbon ?? null,
    scene:
      plan.scene && scenes.length
        ? { ...plan.scene, src: pick(v, 31, scenes).src }
        : null,
    photo: c.template === "dj" ? (c.photo ?? null) : null,
    photoMode: featured ? ("feature" as const) : ("backdrop" as const),
    initials: c.template === "dj" && !c.photo ? initialsOf(c.headline) : null,
    // Only where the record is big enough to carry it, and never over a
    // portrait — a DJ's face in the label with type wheeling around it is a
    // different, busier poster than the one that was designed.
    orbit: !featured && disc.size > w * 0.5 ? "Open Decks · Best DJ in Denver" : null,
    // Every record has a label, whichever arrangement it is in — except
    // where there is no record.
    discLabel: !bare,
    brightDisc: !!plan.bright,
    typeBed: plan.typeBed ?? null,
    scrim: bare ? plan.scrim : featured ? "bottom" : plan.scrim,
    furniture: true,
    dots: plan.dots ?? true,
    slatBand: plan.slatBand ?? true,
    accent: BRAND.haze,
  };
}

// ---------------------------------------------------------------- render

/**
 * The artwork, rasterised.
 *
 * Rasterised rather than handed to satori as an SVG because resvg only applies
 * its font database to the top-level document — type inside a nested SVG image
 * silently disappears. Drawing the plate on its own pass means the numerals and
 * the margin ticker render, and it keeps them behind the record where they
 * belong instead of floating over it in the text layer.
 */
async function platePng(c: PosterContent, spin: number): Promise<string> {
  const { fontFiles, scenes } = await assets();
  const svg = plateSvg(plateSpecFor(c, spin, scenes));
  // Drawn at half size and scaled back up by the final pass. The artwork is a
  // full-bleed Gaussian blur, which costs four times as much at full
  // resolution and — being nothing but soft light — loses nothing visible on
  // the way up. This is not a micro-optimisation: on a serverless CPU the
  // full-size version of a large disc took 26 seconds, long enough that the
  // studio's preview looked broken. Everything crisp (type, hairlines, crop
  // marks) is drawn by satori afterwards, at full resolution.
  const png = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "OD Display" },
    fitTo: { mode: "width", value: Math.round(POST_SIZES[c.size].width / 2) },
  })
    .render()
    .asPng();
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}

/** The photographs, for callers that build plate specs themselves. */
export async function sceneAssets(): Promise<{ key: string; src: string }[]> {
  return (await assets()).scenes;
}

/** The paths resvg needs to draw the type inside the plate. */
export async function fontFiles(): Promise<string[]> {
  return (await assets()).fontFiles;
}

/**
 * The type alone, over nothing.
 *
 * Split out so the animated cut can rasterise the words once and composite
 * them over every frame instead of laying them out ninety-six times.
 */
export async function textLayerSvg(
  c: PosterContent,
  parts?: FramePart[],
  /** Split the halo out, as the still does. See `glowPng`. */
  glow?: boolean,
): Promise<string> {
  const { fonts, logo } = await assets();
  const mx = metricsFor(c.size);
  return satori(
    <div style={{ width: mx.w, height: mx.h, display: "flex" }}>
      <Frame mx={mx} logo={logo} content={c} parts={parts}>
        <Body mx={mx} c={c} glow={glow} />
      </Frame>
    </div>,
    { width: mx.w, height: mx.h, fonts },
  );
}

/** Whether the animated cut needs a separate halo layer for this post. */
export function postHasGlow(c: PosterContent): boolean {
  return needsGlow(c);
}

/**
 * The neon halo behind the lit type, rasterised on its own.
 *
 * The glow is three stacked text-shadows, and satori turns each one into an SVG
 * Gaussian blur. Rasterising those at full size is by far the most expensive
 * thing in the whole pipeline — measured at four seconds a poster on a laptop
 * and around half a minute on a serverless CPU, which is what made the studio
 * look broken. Blur is the one thing that survives being drawn small: at a
 * quarter of the width it costs a twenty-seventh as much and, being nothing but
 * soft light, comes back up indistinguishable.
 *
 * The same layout runs in both passes — `parts` and the body's own `glow` flag
 * hide everything else while keeping its space — so the halo cannot drift off
 * the letters it belongs to.
 */
async function glowPng(c: PosterContent): Promise<string> {
  const { fonts, fontFiles, logo } = await assets();
  const mx = metricsFor(c.size);
  const svg = await satori(
    <div style={{ width: mx.w, height: mx.h, display: "flex", position: "relative" }}>
      {/* The mark is passed in even though this pass hides it: the frame still
          lays it out, and satori refuses an image without a source. */}
      <Frame mx={mx} logo={logo} content={c} parts={["body"]}>
        <Body mx={mx} c={c} glow />
      </Frame>
    </div>,
    { width: mx.w, height: mx.h, fonts },
  );
  const png = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "OD Display" },
    fitTo: { mode: "width", value: Math.round(mx.w / 4) },
  })
    .render()
    .asPng();
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}

/** One poster, as an SVG string. */
export async function posterSvg(c: PosterContent, spin = 0): Promise<string> {
  if (c.s2) return s2Svg(c.s2);
  const { fonts, logo } = await assets();
  const mx = metricsFor(c.size);
  const [plate, glow] = await Promise.all([
    platePng(c, spin),
    needsGlow(c) ? glowPng(c) : Promise.resolve(null),
  ]);

  return satori(
    <div style={{ width: mx.w, height: mx.h, display: "flex", position: "relative" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={plate}
        alt=""
        width={mx.w}
        height={mx.h}
        style={{ position: "absolute", left: 0, top: 0 }}
      />
      {/* Over the artwork, under the words. */}
      {glow && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={glow}
          alt=""
          width={mx.w}
          height={mx.h}
          style={{ position: "absolute", left: 0, top: 0 }}
        />
      )}
      <Frame mx={mx} logo={logo} content={c}>
        {/* The halo is already on the canvas; drawing it again here would cost
            the four seconds this split exists to avoid. */}
        <Body mx={mx} c={c} glow={glow ? false : undefined} />
      </Frame>
    </div>,
    { width: mx.w, height: mx.h, fonts },
  );
}

/** One poster, as a PNG. */
export async function posterPng(c: PosterContent, spin = 0): Promise<Buffer> {
  if (c.s2) return s2Png(c.s2);
  const svg = await posterSvg(c, spin);
  const { fontFiles } = await assets();
  const r = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "OD Display" },
    fitTo: { mode: "width", value: POST_SIZES[c.size].width },
  });
  return Buffer.from(r.render().asPng());
}

export { measure };
