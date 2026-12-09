import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CSSProperties, ReactNode } from "react";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";

import { fitMono, fitText, measure } from "./post-type";
import { POST_SIZES, type PostSize } from "./post-templates";

/**
 * Season 2's posters: the neon sign on a dark brick wall.
 *
 * Drawn to the mockups the owner signed off on: a pink neon frame inset from
 * the edge, OPEN DECKS and names in the warm tube face (always uppercase),
 * pink script for the accents, expanded mono for labels, a pink-outlined pill
 * for the one thing to do, and a cyan and a pink laser out of the bottom
 * corners. Very few words, and none that go stale: every post reads the same
 * on whatever day it is posted, so nothing here carries a date, a time or a
 * voting state.
 *
 * Same pipeline idea as Season 1 (see `glowPng` in post-render.tsx): the halo
 * is a blur, and a full-resolution blur in resvg is what once took half a
 * minute on a serverless CPU. So the art is laid out once and drawn twice:
 *
 *   1. the glow pass: every lit element in its halo colour, wrapped in one
 *      SVG blur filter and rasterised at a quarter of the width;
 *   2. the crisp pass: wall, photo, the glow image stretched back up, then
 *      the tube cores, borders and type at full resolution.
 *
 * Both passes come from the same tree with the same sizes, so the halo cannot
 * drift off the letters it belongs to.
 */

// ---------------------------------------------------------------- content

export type S2Dj = { name: string; photo: string | null };

/** One line of a sign poster, top to bottom. */
export type S2Block =
  /** Warm amber tube, the headline voice. */
  | { kind: "tube"; text: string }
  /** Pink tube, for the one big line. */
  | { kind: "pink"; text: string }
  /** Archivo heavy, white, unlit: the prize. */
  | { kind: "display"; text: string }
  /** Small pink mono label over the prize. */
  | { kind: "label"; text: string }
  /** Plain mono line (the address, the doors). */
  | { kind: "mono"; text: string }
  /** The neon pill. */
  | { kind: "button"; text: string };

export type S2Poster =
  | { layout: "dj"; size: PostSize; script: string; name: string; photo: string | null; button: string }
  | { layout: "board"; size: PostSize; script: string; title: string; djs: S2Dj[]; line: string }
  | { layout: "sign"; size: PostSize; script: string; blocks: S2Block[] };

// ---------------------------------------------------------------- palette

const C = {
  ground: "#0c0809",
  brick: "rgba(24,17,15,0.6)",
  tubeCore: "#fff3e2",
  tubeHalo: "#ff9a3c",
  pinkCore: "#ffe1f0",
  pinkHalo: "#ff3eb5",
  pinkLine: "#ffd9ee",
  label: "#ff7fcf",
  mono: "#ede9df",
  cyan: "#2fd9ff",
};

// ---------------------------------------------------------------- assets

const FONT_DIR = join(process.cwd(), "src/assets/fonts");
const FILES = {
  display: "ODDisplay-800.ttf",
  mono: "ODMono-700.ttf",
  neon: "ODNeon-400.ttf",
  script: "ODScript-400.ttf",
};

type Fonts = {
  satori: { name: string; data: Buffer; weight: 400 | 800; style: "normal" }[];
  files: string[];
};

let fontsLoaded: Promise<Fonts> | null = null;

/** Read once per process, the same static faces Season 1 draws with. */
function fonts(): Promise<Fonts> {
  fontsLoaded ??= (async () => {
    const [display, mono, neon, script] = await Promise.all(
      Object.values(FILES).map((f) => readFile(join(FONT_DIR, f))),
    );
    return {
      satori: [
        { name: "Display", data: display!, weight: 800, style: "normal" },
        { name: "Mono", data: mono!, weight: 400, style: "normal" },
        { name: "Neon", data: neon!, weight: 400, style: "normal" },
        { name: "Script", data: script!, weight: 400, style: "normal" },
      ],
      files: Object.values(FILES).map((f) => join(FONT_DIR, f)),
    };
  })();
  return fontsLoaded;
}

// ---------------------------------------------------------------- metrics

type Pass = "glow" | "crisp";

type Dim = {
  w: number;
  h: number;
  story: boolean;
  square: boolean;
  /** Width the type may use inside the frame. */
  col: number;
};

function dim(size: PostSize): Dim {
  const { width: w, height: h } = POST_SIZES[size];
  return { w, h, story: size === "story", square: size === "square", col: w - 220 };
}

/** Pick per shape: feed, story, square. */
const by = (d: Dim, feed: number, story: number, square: number) =>
  d.story ? story : d.square ? square : feed;

/** Largest tube size (tracked .02em) that keeps `text` on one line. */
function tubeLine(text: string, maxWidth: number, max: number, min = 18): number {
  let size = max;
  while (size > min && measure(text, "neon", size, size * 0.02) > maxWidth) size -= 1;
  return size;
}

// ---------------------------------------------------------------- pieces

const FRAME_INSET = 34;

/**
 * Lit type. In the glow pass the letters are drawn solid in their halo colour
 * (the filter turns that into light); in the crisp pass, the pale core.
 */
function lit(pass: Pass, core: string, halo: string): CSSProperties {
  return { color: pass === "glow" ? halo : core };
}

/** Unlit things keep their space in the glow pass but draw nothing. */
function unlit(pass: Pass, color: string): CSSProperties {
  return { color: pass === "glow" ? "transparent" : color };
}

function Tube({
  pass,
  size,
  children,
  pink = false,
  style,
}: {
  pass: Pass;
  size: number;
  children: ReactNode;
  pink?: boolean;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        display: "flex",
        fontFamily: "Neon",
        fontSize: size,
        lineHeight: 0.92,
        letterSpacing: size * 0.02,
        whiteSpace: "nowrap",
        ...lit(pass, pink ? C.pinkCore : C.tubeCore, pink ? C.pinkHalo : C.tubeHalo),
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function Script({
  pass,
  size,
  children,
  rotate = -5,
  style,
}: {
  pass: Pass;
  size: number;
  children: ReactNode;
  rotate?: number;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        display: "flex",
        fontFamily: "Script",
        fontSize: size,
        lineHeight: 1,
        whiteSpace: "nowrap",
        transform: `rotate(${rotate}deg)`,
        ...lit(pass, C.pinkCore, C.pinkHalo),
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** The neon pill: pink tube outline, mono type, dark inside. */
function Pill({ pass, d, text, maxWidth }: { pass: Pass; d: Dim; text: string; maxWidth?: number }) {
  const pad = by(d, 60, 64, 52);
  const room = (maxWidth ?? d.col) - pad * 2 - 10;
  const size = fitMono(text, room, by(d, 34, 36, 30), 0.2, 16);
  const height = by(d, 96, 110, 84);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height,
        padding: `0 ${pad}px`,
        borderRadius: height,
        border: `5px solid ${pass === "glow" ? C.pinkHalo : C.pinkLine}`,
        backgroundColor: pass === "glow" ? "transparent" : "rgba(10,5,8,0.72)",
        fontFamily: "Mono",
        fontSize: size,
        letterSpacing: size * 0.2,
        whiteSpace: "nowrap",
        // Tracking is added after the last letter too; give it back so the
        // word sits optically centred in the tube.
        paddingLeft: pad + size * 0.2,
        ...lit(pass, "#fff3f9", C.pinkHalo),
      }}
    >
      {text}
    </div>
  );
}

/** The round sign: OPEN over DECKS in tube, the season in script, pink ring. */
function Sign({ pass, size, script }: { pass: Pass; size: number; script: string }) {
  const word = Math.round(size * 0.2);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: size,
        border: `6px solid ${pass === "glow" ? C.pinkHalo : C.pinkLine}`,
        // The dark plate behind the letters lives in the glow pass, where the
        // blur softens its edge for free. Drawn in the crisp pass it would
        // paint over the halo of the very letters it sits behind.
        ...(pass === "glow" ? { backgroundColor: "rgba(12,8,9,0.8)" } : {}),
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Tube pass={pass} size={word}>OPEN</Tube>
        <Tube pass={pass} size={word}>DECKS</Tube>
      </div>
      {script && (
        <Script
          pass={pass}
          size={Math.round(size * 0.18)}
          rotate={-6}
          style={{ marginTop: -size * 0.03, marginLeft: size * 0.1 }}
        >
          {script}
        </Script>
      )}
    </div>
  );
}

/** The inset neon frame. Absolute, so the glow pass can draw it heavier. */
function Frame({ pass, d }: { pass: Pass; d: Dim }) {
  const grow = pass === "glow" ? 1 : 0;
  return (
    <div
      style={{
        position: "absolute",
        // Satori does not stretch an absolute box between opposite offsets,
        // so the size is spelled out. The glow pass draws it a little heavier,
        // pulled out by the extra width so the halo centres on the tube.
        left: FRAME_INSET - grow,
        top: FRAME_INSET - grow,
        width: d.w - FRAME_INSET * 2 + grow * 2,
        height: d.h - FRAME_INSET * 2 + grow * 2,
        borderRadius: 42 + grow,
        border: pass === "glow" ? `${5 + grow * 2}px solid ${C.pinkHalo}` : `5px solid ${C.pinkLine}`,
      }}
    />
  );
}

/** The wall, as one small SVG: ground, mortar lines, and the two lasers. */
function wallSvg(d: Dim, lasers: boolean, glow: boolean): string {
  const { w, h } = d;
  const lines: string[] = [];
  if (!glow) {
    for (let y = 0; y < h; y += 60) lines.push(`<rect x="0" y="${y}" width="${w}" height="3" fill="${C.brick}"/>`);
    for (let x = 0; x < w; x += 144) lines.push(`<rect x="${x}" y="0" width="3" height="${h}" fill="${C.brick}"/>`);
  }
  // Diagonal beams from the two bottom corners, 28 degrees up, fading out
  // across the room.
  const len = 2600;
  const a = (28 * Math.PI) / 180;
  const dx = Math.cos(a) * len;
  const dy = Math.sin(a) * len;
  const stroke = glow ? 5 : 4;
  const beams = lasers
    ? `<defs>
        <linearGradient id="l1" gradientUnits="userSpaceOnUse" x1="0" y1="${h}" x2="${dx}" y2="${h - dy}">
          <stop offset="0" stop-color="${C.cyan}" stop-opacity="${glow ? 0.4 : 0.75}"/><stop offset="0.7" stop-color="${C.cyan}" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="l2" gradientUnits="userSpaceOnUse" x1="${w}" y1="${h}" x2="${w - dx}" y2="${h - dy}">
          <stop offset="0" stop-color="${C.pinkHalo}" stop-opacity="${glow ? 0.4 : 0.75}"/><stop offset="0.7" stop-color="${C.pinkHalo}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <line x1="0" y1="${h}" x2="${dx}" y2="${h - dy}" stroke="url(#l1)" stroke-width="${stroke}"/>
      <line x1="${w}" y1="${h}" x2="${w - dx}" y2="${h - dy}" stroke="url(#l2)" stroke-width="${stroke}"/>`
    : "";
  const ground = glow ? "" : `<rect width="${w}" height="${h}" fill="${C.ground}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${ground}${lines.join("")}${beams}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function Wall({ d, pass, lasers = true }: { d: Dim; pass: Pass; lasers?: boolean }) {
  if (pass === "glow" && !lasers) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={wallSvg(d, lasers, pass === "glow")}
      alt=""
      width={d.w}
      height={d.h}
      style={{ position: "absolute", left: 0, top: 0 }}
    />
  );
}

// ---------------------------------------------------------------- layouts

function DjArt({ p, d, pass, halo }: { halo?: ReactNode; p: Extract<S2Poster, { layout: "dj" }>; d: Dim; pass: Pass }) {
  const name = p.name.toUpperCase();
  const max = by(d, 150, 180, 132);
  // One line while the name can stay big; a long name with a space in it
  // breaks onto two lines rather than shrinking to a caption.
  const oneLine = tubeLine(name, d.w - 200, max, 40);
  const fit =
    oneLine < max * 0.62 && name.includes(" ")
      ? fitText({ text: name, face: "neon", maxWidth: (d.w - 200) * 0.97, maxLines: 2, max, min: 40, leading: 0.98 })
      : { lines: [name], size: oneLine };
  return (
    <>
      {pass === "crisp" && !p.photo && <Wall d={d} pass={pass} />}
      {pass === "crisp" && p.photo && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={p.photo}
            alt=""
            width={d.w}
            height={d.h}
            style={{ position: "absolute", left: 0, top: 0, width: d.w, height: d.h, objectFit: "cover" }}
          />
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: d.w,
              height: d.h,
              backgroundImage:
                "linear-gradient(to top, rgba(5,3,4,0.95) 0%, rgba(5,3,4,0.75) 30%, rgba(5,3,4,0) 62%)",
            }}
          />
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: d.w,
              height: Math.round(d.h * 0.22),
              backgroundImage: "linear-gradient(to bottom, rgba(5,3,4,0.55), rgba(5,3,4,0))",
            }}
          />
        </>
      )}
      {pass === "glow" && !p.photo && <Wall d={d} pass={pass} />}
      {halo}
      <Frame pass={pass} d={d} />
      {p.photo ? (
        <div
          style={{
            position: "absolute",
            top: by(d, 90, 110, 80),
            left: 0,
            width: d.w,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <Tube pass={pass} size={by(d, 54, 58, 48)}>OPEN DECKS</Tube>
        </div>
      ) : (
        // No photograph yet: the sign fills the space the picture would.
        <div
          style={{
            position: "absolute",
            top: by(d, 130, 260, 90),
            left: 0,
            width: d.w,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <Sign pass={pass} size={by(d, 440, 560, 330)} script="" />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: 80,
          width: d.w - 160,
          bottom: by(d, 120, 190, 96),
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <Script pass={pass} size={by(d, 96, 104, 80)} style={{ marginBottom: by(d, 10, 14, 6) }}>
          {p.script}
        </Script>
        {fit.lines.map((l, i) => (
          <Tube key={i} pass={pass} size={fit.size} style={{ lineHeight: 0.98 }}>
            {l}
          </Tube>
        ))}
        <div style={{ display: "flex", marginTop: by(d, 44, 60, 32) }}>
          <Pill pass={pass} d={d} text={p.button} maxWidth={d.w - 200} />
        </div>
      </div>
    </>
  );
}

function BoardArt({ p, d, pass, halo }: { halo?: ReactNode; p: Extract<S2Poster, { layout: "board" }>; d: Dim; pass: Pass }) {
  const top = by(d, 96, 200, 80);
  const scriptSize = by(d, 86, 100, 66);
  const title = p.title.toUpperCase();
  const titleSize = tubeLine(title, d.col, by(d, 118, 130, 96));
  const gridTop = top + scriptSize + titleSize + by(d, 70, 90, 46);
  const lineSize = fitMono(p.line, d.w - 240, by(d, 30, 32, 26), 0.16, 14);
  const lineBottom = by(d, 92, 200, 78);
  const gridBottom = lineBottom + lineSize + by(d, 58, 70, 40);
  const left = 96;
  const gap = by(d, 22, 24, 18);
  const gridW = d.w - left * 2;
  const n = p.djs.length;
  // Four across on the feed and square; three on a story, where four would
  // make phone-sized portraits too narrow to recognise anybody.
  const across = d.story ? 3 : 4;
  const cols = Math.min(across, Math.max(1, n));
  const rows = Math.max(1, Math.ceil(n / across));
  // A short board gets bigger cards, not a thin row lost in the middle.
  const cellW = Math.floor(Math.min((gridW - gap * (cols - 1)) / cols, d.story ? 320 : 300));
  const room = d.h - gridTop - gridBottom;
  // Portrait cells at the mockup's proportion; a single row doesn't stretch
  // into a strip, it stays a card.
  const cellH = Math.floor(Math.min((room - gap * (rows - 1)) / rows, cellW * 1.9));
  const gridH = cellH * rows + gap * (rows - 1);
  const offsetY = gridTop + Math.max(0, (room - gridH) / 2);

  const cells = p.djs.map((dj, i) => {
    const name = dj.name.toUpperCase();
    const size = tubeLine(name, cellW - 22, by(d, 40, 44, 34), 14);
    const r = Math.floor(i / across);
    const inRow = r === rows - 1 ? n - r * across : across;
    const rowW = inRow * cellW + (inRow - 1) * gap;
    const x = left + (gridW - rowW) / 2 + (i % across) * (cellW + gap);
    const y = offsetY + r * (cellH + gap);
    return (
      <div
        key={i}
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: cellW,
          height: cellH,
          display: "flex",
          borderRadius: 26,
          overflow: "hidden",
          border: `3px solid ${pass === "glow" ? C.pinkHalo : "rgba(255,62,181,0.6)"}`,
          backgroundColor: pass === "glow" ? "transparent" : "#140c10",
        }}
      >
        {pass === "crisp" && dj.photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={dj.photo}
            alt=""
            width={cellW}
            height={cellH}
            style={{ position: "absolute", left: 0, top: 0, width: cellW - 6, height: cellH - 6, objectFit: "cover" }}
          />
        )}
        {pass === "crisp" && (
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: cellW,
              height: cellH,
              backgroundImage: "linear-gradient(to top, rgba(5,3,4,0.92), rgba(5,3,4,0) 55%)",
            }}
          />
        )}
        <div
          style={{
            position: "absolute",
            left: 0,
            width: cellW - 6,
            bottom: 16,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <Tube pass={pass} size={size}>
            {name}
          </Tube>
        </div>
      </div>
    );
  });

  return (
    <>
      <Wall d={d} pass={pass} />
      {halo}
      <Frame pass={pass} d={d} />
      <div
        style={{
          position: "absolute",
          top,
          left: 0,
          width: d.w,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <Script pass={pass} size={scriptSize} rotate={-4}>
          {p.script}
        </Script>
        <Tube pass={pass} size={titleSize} style={{ marginTop: 6 }}>
          {title}
        </Tube>
      </div>
      {cells}
      <div
        style={{
          position: "absolute",
          left: 0,
          width: d.w,
          bottom: lineBottom,
          display: "flex",
          justifyContent: "center",
          fontFamily: "Mono",
          fontSize: lineSize,
          letterSpacing: lineSize * 0.16,
          whiteSpace: "nowrap",
          ...unlit(pass, C.mono),
        }}
      >
        {p.line}
      </div>
    </>
  );
}

function Block({ b, d, pass }: { b: S2Block; d: Dim; pass: Pass }) {
  const text = b.text.toUpperCase();
  if (b.kind === "tube") {
    // The supporting tube line stays one line: wrapped, "THE WAREHOUSE ·
    // DENVER" put its separator at the start of a line.
    return (
      <Tube pass={pass} size={tubeLine(text, d.col, by(d, 104, 124, 86), 30)}>
        {text}
      </Tube>
    );
  }
  if (b.kind === "pink") {
    const pink = true;
    const fit = fitText({
      text,
      face: "neon",
      maxWidth: d.col * 0.97,
      maxLines: 2,
      max: by(d, 190, 230, 150),
      min: 40,
      leading: 0.98,
    });
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        {fit.lines.map((l, i) => (
          <Tube key={i} pass={pass} size={fit.size} pink={pink} style={{ lineHeight: 0.98 }}>
            {l}
          </Tube>
        ))}
      </div>
    );
  }
  if (b.kind === "display") {
    const fit = fitText({
      text,
      face: "display",
      maxWidth: d.col,
      maxLines: 2,
      max: by(d, 110, 124, 88),
      min: 40,
      leading: 0.95,
    });
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: by(d, 0, 4, 0) }}>
        {fit.lines.map((l, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              fontFamily: "Display",
              fontWeight: 800,
              fontSize: fit.size,
              lineHeight: 0.95,
              whiteSpace: "nowrap",
              ...unlit(pass, "#ffffff"),
            }}
          >
            {l}
          </div>
        ))}
      </div>
    );
  }
  if (b.kind === "button") return <Pill pass={pass} d={d} text={text} />;
  const label = b.kind === "label";
  const tracking = label ? 0.3 : 0.18;
  const size = fitMono(text, d.col, label ? by(d, 34, 36, 30) : by(d, 32, 34, 28), tracking, 14);
  return (
    <div
      style={{
        display: "flex",
        fontFamily: "Mono",
        fontSize: size,
        letterSpacing: size * tracking,
        paddingLeft: size * tracking,
        whiteSpace: "nowrap",
        ...unlit(pass, label ? C.label : C.mono),
      }}
    >
      {text}
    </div>
  );
}

function SignArt({ p, d, pass, halo }: { halo?: ReactNode; p: Extract<S2Poster, { layout: "sign" }>; d: Dim; pass: Pass }) {
  return (
    <>
      <Wall d={d} pass={pass} />
      {halo}
      <Frame pass={pass} d={d} />
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: d.w,
          height: d.h,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Sign pass={pass} size={by(d, 460, 560, 330)} script={p.script} />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: by(d, 44, 70, 30),
          }}
        >
          {p.blocks.map((b, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                marginTop: i === 0 ? 0 : b.kind === "button" ? by(d, 44, 64, 30) : by(d, 22, 34, 16),
              }}
            >
              <Block b={b} d={d} pass={pass} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function Art({ p, pass, glow }: { p: S2Poster; pass: Pass; glow?: string }) {
  const d = dim(p.size);
  // The halo sits over the ground (wall, photo, fades) and under everything
  // crisp, so each layout places it right after its own ground.
  const halo = glow ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={glow} alt="" width={d.w} height={d.h} style={{ position: "absolute", left: 0, top: 0 }} />
  ) : null;
  return (
    <div
      style={{
        width: d.w,
        height: d.h,
        display: "flex",
        position: "relative",
        backgroundColor: pass === "glow" ? "transparent" : C.ground,
      }}
    >
      {p.layout === "dj" ? (
        <DjArt p={p} d={d} pass={pass} halo={halo} />
      ) : p.layout === "board" ? (
        <BoardArt p={p} d={d} pass={pass} halo={halo} />
      ) : (
        <SignArt p={p} d={d} pass={pass} halo={halo} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- passes

/** Wraps a satori SVG's contents in one blur that turns colour into light. */
function withGlowFilter(svg: string, w: number, h: number): string {
  const filter = `<defs><filter id="od-neon" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB">
<feMorphology in="SourceGraphic" operator="dilate" radius="2" result="fat"/>
<feGaussianBlur in="fat" stdDeviation="4" result="a"/>
<feGaussianBlur in="fat" stdDeviation="11" result="b"/>
<feGaussianBlur in="fat" stdDeviation="28" result="c"/>
<feMerge><feMergeNode in="c"/><feMergeNode in="c"/><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="a"/><feMergeNode in="a"/></feMerge>
</filter></defs><g filter="url(#od-neon)">`;
  return svg.replace(/^(<svg[^>]*>)/, `$1${filter}`).replace(/<\/svg>\s*$/, "</g></svg>");
}

async function glowLayer(p: S2Poster): Promise<string> {
  const f = await fonts();
  const d = dim(p.size);
  const svg = await satori(<Art p={p} pass="glow" />, { width: d.w, height: d.h, fonts: f.satori });
  const png = new Resvg(withGlowFilter(svg, d.w, d.h), {
    font: { fontFiles: f.files, loadSystemFonts: false, defaultFontFamily: "OD Mono" },
    fitTo: { mode: "width", value: Math.round(d.w / 4) },
  })
    .render()
    .asPng();
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}

/** One Season 2 poster as an SVG: the quarter-size halo under crisp cores. */
export async function s2Svg(p: S2Poster): Promise<string> {
  const f = await fonts();
  const d = dim(p.size);
  const glow = await glowLayer(p);
  return satori(<Art p={p} pass="crisp" glow={glow} />, { width: d.w, height: d.h, fonts: f.satori });
}

/** One Season 2 poster as a PNG. */
export async function s2Png(p: S2Poster): Promise<Buffer> {
  const f = await fonts();
  const svg = await s2Svg(p);
  const r = new Resvg(svg, {
    font: { fontFiles: f.files, loadSystemFonts: false, defaultFontFamily: "OD Mono" },
    fitTo: { mode: "width", value: POST_SIZES[p.size].width },
  });
  return Buffer.from(r.render().asPng());
}
