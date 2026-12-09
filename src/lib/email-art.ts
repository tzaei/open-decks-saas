import "server-only";

import { join } from "node:path";

import { Resvg } from "@resvg/resvg-js";

import { BRAND } from "./post-art";
import { fitText, measure, renderable } from "./post-type";

/**
 * The picture at the top of an email.
 *
 * Mail clients will not load a webfont, so every email we have ever sent has
 * set its headline in Helvetica — the one place the brand's own voice, Big
 * Shoulders at poster weight, could not reach. The result read as a memo:
 * correct, legible, and indistinguishable from any other black-background
 * newsletter.
 *
 * So the headline is drawn rather than typed. This renders the same record and
 * the same faces the posters use into a PNG, and the email carries it as an
 * image — which is the only way to put real display type in an inbox. Below it
 * the message stays live text, because an email that is entirely a picture is
 * unreadable with images off and reads as spam to every filter there is.
 *
 * Everything here is drawn at twice the display size and shown at half, so it
 * stays sharp on a phone.
 */

const FONT_DIR = join(process.cwd(), "src/assets/fonts");
const FONT_FILES = [
  join(FONT_DIR, "ODDisplay-800.ttf"),
  join(FONT_DIR, "ODDisplay-600.ttf"),
  join(FONT_DIR, "ODMono-700.ttf"),
];

/** Display width inside the email card, in CSS pixels. */
export const BANNER_WIDTH = 432;
export const BANNER_HEIGHT = 232;

/** Drawn at 2x, shown at 1x. */
const SCALE = 2;
const W = BANNER_WIDTH * SCALE;
const H = BANNER_HEIGHT * SCALE;

export type BannerSpec = {
  /** Small mono line above the headline. Usually the week, or the occasion. */
  kicker?: string | null;
  /** The headline itself, set in the display face. */
  title: string;
  /** Small mono line under the headline. A date, a time, a place. */
  note?: string | null;
};

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const n = (v: number) => Number(v.toFixed(2));

/**
 * The record, cropped by the bottom of the frame.
 *
 * Large and low, so the headline sits across its upper half and the banner has
 * depth rather than a headline floating on a flat rectangle. Everything is
 * drawn in the palette at low opacity: this is the thing behind the words, and
 * the moment it competes with them the banner has failed.
 */
function disc(cx: number, cy: number, r: number): string {
  const grooves = Array.from({ length: 22 }, (_, i) => r * (0.99 - i * 0.031))
    .map(
      (rr, i) =>
        `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(rr)}" fill="none" stroke="${BRAND.bone}" stroke-width="${
          i % 4 === 0 ? 1.6 : 1
        }" stroke-opacity="${i % 4 === 0 ? 0.09 : 0.05}"/>`,
    )
    .join("");

  return `
    <circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="url(#vinyl)"/>
    ${grooves}
    <circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.33)}" fill="none" stroke="${BRAND.gold}" stroke-width="1.4" stroke-opacity="0.28"/>
    <circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="none" stroke="${BRAND.bone}" stroke-width="1.6" stroke-opacity="0.14"/>
    <!-- Light raking the rim that faces the room, softened so it reads as a
         reflection rather than a drawn gauge. -->
    <g filter="url(#soft)">
      <path d="M ${n(cx - r * 0.94)} ${n(cy - r * 0.3)} A ${n(r)} ${n(r)} 0 0 1 ${n(cx - r * 0.1)} ${n(cy - r)}"
            fill="none" stroke="url(#glintA)" stroke-width="${n(r * 0.045)}" stroke-linecap="round"/>
      <path d="M ${n(cx + r * 0.94)} ${n(cy - r * 0.3)} A ${n(r)} ${n(r)} 0 0 0 ${n(cx + r * 0.1)} ${n(cy - r)}"
            fill="none" stroke="url(#glintB)" stroke-width="${n(r * 0.045)}" stroke-linecap="round"/>
    </g>`;
}

/**
 * One mono line, centered, letterspaced — the poster's small voice.
 *
 * Shrunk to fit rather than allowed to run to the edges. These carry whatever
 * a date happens to be, and "Next draw Wednesday, August 26, doors 8:00 PM" at
 * the size that suits "Voting" touches both margins and reads as a mistake.
 */
function monoLine(text: string, y: number, size: number, fill: string, opacity = 1): string {
  const room = W - 96;
  let set = size;
  while (set > 11 && measure(text, "mono", set, set * 0.34) > room) set -= 0.5;
  const track = set * 0.34;
  const width = measure(text, "mono", set, track);
  // Letter-spacing is added after the last character too, so a centered line
  // sits half a space to the left of true center unless it is pulled back.
  const x = W / 2 - width / 2 + track / 2;
  return `<text x="${n(x)}" y="${n(y)}" font-family="OD Mono" font-size="${n(set)}" letter-spacing="${n(track)}" fill="${fill}" fill-opacity="${opacity}">${esc(text)}</text>`;
}

export function bannerSvg({ kicker, title, note }: BannerSpec): string {
  const top = kicker ? 62 : 40;
  const bottom = note ? H - 74 : H - 46;

  // The headline takes whatever vertical room the mono lines leave it, and
  // shrinks to fit rather than running off the edge of the picture.
  const headline = fitText({
    text: renderable(title.toUpperCase(), "display"),
    face: "display",
    maxWidth: W - 96,
    maxLines: 3,
    max: 104,
    min: 34,
    tracking: 0,
    leading: 0.92,
    maxHeight: bottom - top - 24,
  });

  const blockHeight = headline.lines.length * headline.lineHeight;
  // Optically centered in the space between the two mono lines, then nudged up
  // a touch: capital letters have no descenders, so true centring always reads
  // slightly low.
  const first =
    top + (bottom - top - blockHeight) / 2 + headline.size * 0.8 - headline.size * 0.06;

  const lines = headline.lines
    .map((line, i) => {
      const width = measure(line, "display", headline.size, 0);
      return `<text x="${n(W / 2 - width / 2)}" y="${n(first + i * headline.lineHeight)}" font-family="OD Display" font-size="${n(headline.size)}" fill="${BRAND.bone}">${esc(line)}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="vinyl" cx="38%" cy="26%" r="78%">
      <stop offset="0%" stop-color="#1b1b22"/>
      <stop offset="58%" stop-color="#101015"/>
      <stop offset="100%" stop-color="#000000"/>
    </radialGradient>
    <radialGradient id="haze" cx="50%" cy="104%" r="66%">
      <stop offset="0%" stop-color="${BRAND.haze}" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="${BRAND.haze}" stop-opacity="0"/>
    </radialGradient>
    <!-- A scrim under the bottom mono line. It sits in the brightest part of
         the haze, and a small gray line on lit magenta is the one thing in
         this picture that stops being readable. -->
    <linearGradient id="foot" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.72"/>
    </linearGradient>
    <radialGradient id="acid" cx="8%" cy="6%" r="52%">
      <stop offset="0%" stop-color="${BRAND.acid}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${BRAND.acid}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="glintA" x1="0%" y1="100%" x2="60%" y2="0%">
      <stop offset="0%" stop-color="${BRAND.acid}" stop-opacity="0.75"/>
      <stop offset="100%" stop-color="${BRAND.acid}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="glintB" x1="100%" y1="100%" x2="40%" y2="0%">
      <stop offset="0%" stop-color="${BRAND.haze}" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="${BRAND.haze}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="edge" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${BRAND.gold}"/>
      <stop offset="52%" stop-color="${BRAND.haze}"/>
      <stop offset="100%" stop-color="${BRAND.acid}"/>
    </linearGradient>
    <filter id="soft" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="${n(W * 0.006)}"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="#000000"/>
  ${disc(W / 2, H * 0.96, H * 0.86)}
  <rect width="${W}" height="${H}" fill="url(#haze)"/>
  <rect width="${W}" height="${H}" fill="url(#acid)"/>

  ${note ? `<rect x="0" y="${n(H - 110)}" width="${W}" height="110" fill="url(#foot)"/>` : ""}

  ${kicker ? monoLine(kicker.toUpperCase(), 46, 21, BRAND.gold) : ""}
  ${lines}
  ${note ? monoLine(note.toUpperCase(), H - 44, 19, BRAND.bone, 0.82) : ""}

  <!-- The three lights, as a rule across the foot of the picture. It is what
       ties the banner to the site's own section dividers. -->
  <rect x="0" y="${H - 6}" width="${W}" height="6" fill="url(#edge)"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="${BRAND.bone}" stroke-opacity="0.12"/>
</svg>`;
}

/** The banner as a PNG, ready to be served to an inbox. */
export function bannerPng(spec: BannerSpec): Buffer {
  const png = new Resvg(bannerSvg(spec), {
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: "OD Display",
    },
    fitTo: { mode: "width", value: W },
  });
  return Buffer.from(png.render().asPng());
}
