// Draws every object on a grid so the line art can be judged individually.
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { join } from "node:path";
import { OBJECT_KINDS, objectSvg } from "../src/lib/post-objects.ts";
import { BRAND } from "../src/lib/post-art.ts";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";
const COLS = Number(process.env.COLS ?? 6), CELL = Number(process.env.CELL ?? 220), PAD = 16;
const rows = Math.ceil(OBJECT_KINDS.length / COLS);
const W = COLS * CELL, H = rows * (CELL + 34);

const body = OBJECT_KINDS.map((kind, i) => {
  const cx = ((i % COLS) + 0.5) / COLS;
  const cy = (Math.floor(i / COLS) * (CELL + 34) + CELL / 2) / H;
  const label = `<text x="${((i % COLS) + 0.5) * CELL}" y="${Math.floor(i / COLS) * (CELL + 34) + CELL + 22}" text-anchor="middle" font-family="OD Mono" font-size="15" fill="${BRAND.boneDim}">${kind}</text>`;
  return objectSvg({ kind, cx, cy, size: CELL - PAD * 2, opacity: 0.95 }, W, H) + label;
}).join("\n");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${BRAND.basement}"/>${body}</svg>`;
const fonts = ["ODDisplay-800.ttf", "ODMono-700.ttf"].map((f) => join(process.cwd(), "src/assets/fonts", f));
const png = new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: "OD Display" } }).render().asPng();
writeFileSync(`${OUT}/objects.png`, png);
console.log("drew", OBJECT_KINDS.length, "objects", W, "x", H);
