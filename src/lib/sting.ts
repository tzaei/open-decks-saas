/**
 * The Warehouse logo sting.
 *
 * A port of the `Warehouse Sting` motion piece from Claude Design into the
 * server-side SVG renderer, so the same animation that plays in the browser can
 * open a social video without a headless browser in the pipeline.
 *
 * The layout numbers are the original's: percentages of the wordmark band box
 * (8192 × 1854 in the source art), which is exactly the geometry of
 * `warehouse-logo.png`, so every layer lands where it does in the real lockup.
 * The letters are sliced from that master art by `scripts/slice-sting.py`.
 *
 * Beat: a trace travels in from the left, draws the waveform through the H, and
 * exits right (Pulse) · the letters slam down onto it, each ringing the wave
 * (Build) · a light sweeps across as the tagline snaps together (Lockup) · one
 * slow breath (Hold).
 */

const AR_W = 8192;
const AR_H = 1854;
const BOX_W = 74; // band width as a % of the stage
const OVER = (10000 / BOX_W - 100) / 2; // stage overhang each side, in box %
const FLAT_TOP = 50.701;
const FLAT_H = 2.319;
const FLAT_CY = 51.834;
const WV = { left: 49.536, top: 36.462, w: 12.036, h: 29.989 };
const WV_R = WV.left + WV.w;
const WV_ORIGIN = ((FLAT_CY - WV.top) / WV.h) * 100;
const TAG_TOP = 118.986;
const TAG_H = 15.21;
const LOGO_H = 134.2;

type LetterSpec = { k: string; left: number; top: number; w: number; h: number; dir: -1 | 0 | 1 };

const LETTERS: LetterSpec[] = [
  { k: "W", left: 0.0, top: 0.647, w: 16.992, h: 98.706, dir: -1 },
  { k: "A", left: 16.87, top: 0.647, w: 10.522, h: 98.706, dir: -1 },
  { k: "R", left: 29.077, top: 0.647, w: 9.375, h: 98.706, dir: -1 },
  { k: "E1", left: 40.43, top: 0.647, w: 6.86, h: 98.706, dir: -1 },
  { k: "H", left: 49.536, top: 0.647, w: 11.987, h: 98.706, dir: 0 },
  { k: "O", left: 63.599, top: 0.0, w: 8.276, h: 100.0, dir: 1 },
  { k: "U", left: 73.657, top: 0.647, w: 8.301, h: 99.353, dir: 1 },
  { k: "S", left: 83.643, top: 0.0, w: 8.13, h: 100.0, dir: 1 },
  { k: "E2", left: 93.457, top: 0.647, w: 6.543, h: 98.706, dir: 1 },
];
const H_ORIGIN = ((FLAT_CY - 0.647) / 98.706) * 100;

const TAG: { k: string; left: number; w: number }[] = [
  { k: "t0", left: 7.935, w: 2.979 },
  { k: "t1", left: 15.454, w: 2.661 },
  { k: "t2", left: 28.223, w: 2.661 },
  { k: "t3", left: 35.571, w: 2.686 },
  { k: "t4", left: 43.188, w: 2.319 },
  { k: "t5", left: 55.615, w: 2.661 },
  { k: "t6", left: 62.622, w: 2.979 },
  { k: "t7", left: 69.946, w: 2.93 },
  { k: "t8", left: 77.441, w: 2.295 },
  { k: "t9", left: 84.399, w: 2.588 },
  { k: "t10", left: 91.626, w: 2.783 },
];

// ---------------------------------------------------------------- motion

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

const Easing = {
  easeOutQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  easeOutSine: (t: number) => Math.sin((t * Math.PI) / 2),
  easeOutBack: (t: number) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  easeInOutQuart: (t: number) =>
    t < 0.5 ? 8 * Math.pow(t, 4) : 1 - Math.pow(-2 * t + 2, 4) / 2,
  easeInOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
};

/** Piecewise interpolation, clamped at both ends, easing applied per segment. */
function interpolate(stops: number[], values: number[], easing?: (t: number) => number) {
  return (t: number): number => {
    if (t <= stops[0]!) return values[0]!;
    const last = stops.length - 1;
    if (t >= stops[last]!) return values[last]!;
    for (let i = 0; i < last; i++) {
      const a = stops[i]!;
      const b = stops[i + 1]!;
      if (t >= a && t <= b) {
        const u = b === a ? 1 : (t - a) / (b - a);
        const e = easing ? easing(u) : u;
        return values[i]! + (values[i + 1]! - values[i]!) * e;
      }
    }
    return values[last]!;
  };
}

const slam = (t: number) => Easing.easeOutQuart(clamp(t));
const ring = (u: number) => Math.exp(-u * 15) * Math.cos(u * 30);

export const STING_SCENES = [
  { name: "Pulse", dur: 1.25 },
  { name: "Build", dur: 1.5 },
  { name: "Lockup", dur: 0.9 },
  { name: "Hold", dur: 1.35 },
] as const;

export const STING_DURATION = STING_SCENES.reduce((a, s) => a + s.dur, 0);

type State = {
  letters: Record<string, number>;
  flash: Record<string, number>;
  tag: number[];
  spread: number;
  scale: number;
  wave: {
    reveal: number;
    jolt: number;
    glow: number;
    headX: number;
    headOp: number;
    aL: number;
    bL: number;
    aR: number;
    bR: number;
  };
};

const ALL_ON = Object.fromEntries(LETTERS.map((d) => [d.k, 1]));
const ALL_OFF = Object.fromEntries(LETTERS.map((d) => [d.k, 0]));
const REST: State = {
  letters: ALL_ON,
  flash: {},
  tag: TAG.map(() => 1),
  spread: 1,
  scale: 1,
  wave: { reveal: 1, jolt: 0, glow: 0, headX: 0, headOp: 0, aL: WV.left, bL: WV.left, aR: WV_R, bR: WV_R },
};

const HIT: Record<string, number> = {
  H: 0.1, E1: 0.46, O: 0.46, R: 0.69, U: 0.69, A: 0.92, S: 0.92, W: 1.15, E2: 1.15,
};
const HIT_DUR = 0.24;

/** The whole animation as a pure function of time. */
export function stingState(time: number): State {
  const [pulse, build, lock, hold] = STING_SCENES;
  let t = clamp(time, 0, STING_DURATION);

  if (t < pulse.dur) {
    const drawL = interpolate([0, 0.34], [-OVER, WV.left + 0.15], Easing.easeOutSine)(t);
    const reveal = interpolate([0.34, 0.55, 0.6, 0.76], [0, 0.44, 0.66, 1])(t);
    const drawR = interpolate([0.76, 1.04], [WV_R - 0.15, 100 + OVER])(t);
    const ret = interpolate([1.06, pulse.dur], [0, 1], Easing.easeInOutQuart)(t);
    const aL = -OVER + ret * (WV.left + OVER);
    const bR = 100 + OVER - ret * (100 + OVER - WV_R);
    const headX = t < 0.34 ? drawL : t < 0.76 ? WV.left + reveal * WV.w : drawR;
    return {
      ...REST,
      letters: ALL_OFF,
      tag: TAG.map(() => 0),
      wave: {
        reveal,
        jolt: 0,
        glow: interpolate([0.3, 0.76, 1.05, pulse.dur], [0.35, 0.45, 0.2, 0])(t),
        headX,
        headOp: interpolate([0, 0.05, 0.99, 1.12], [0, 1, 1, 0])(t),
        aL,
        bL: Math.max(aL, Math.min(drawL, WV.left + 0.15)),
        aR: WV_R - 0.15,
        bR: Math.max(WV_R - 0.15, Math.min(drawR, bR)),
      },
    };
  }

  t -= pulse.dur;
  if (t < build.dur) {
    const letters: Record<string, number> = {};
    const flash: Record<string, number> = {};
    let jolt = 0;
    for (const k of Object.keys(HIT)) {
      const u = t - HIT[k]!;
      letters[k] = slam(u / HIT_DUR);
      flash[k] = u > 0 ? 0.8 * Math.exp(-u * 13) : 0;
      if (u > 0) jolt += 0.15 * ring(u);
    }
    letters.H = Easing.easeOutBack(clamp((t - HIT.H!) / (HIT_DUR * 1.35)));
    return {
      ...REST,
      letters,
      flash,
      tag: TAG.map(() => 0),
      wave: {
        ...REST.wave,
        jolt: clamp(jolt, -0.22, 0.4),
        glow: clamp(Math.abs(jolt) * 2.2, 0, 0.7),
      },
    };
  }

  t -= build.dur;
  if (t < lock.dur) {
    const overall = interpolate([0.14, 0.62], [0, 1], Easing.easeOutQuart)(t);
    const tag = TAG.map((_, i) => slam((t - (0.14 + i * 0.03)) / 0.26));
    // A light sweeps the wordmark; each letter brightens as it passes.
    const sweep = interpolate([0.02, 0.62], [-16, 118], Easing.easeInOutSine)(t);
    const amp = interpolate([0.02, 0.16, 0.5, 0.62], [0, 1, 1, 0])(t);
    const flash: Record<string, number> = {};
    for (const d of LETTERS) {
      flash[d.k] = 0.6 * amp * Math.exp(-Math.pow((d.left + d.w / 2 - sweep) / 12, 2));
    }
    return {
      ...REST,
      flash,
      tag,
      spread: 1 + 0.34 * (1 - overall),
      wave: { ...REST.wave, glow: interpolate([0.1, 0.35, 0.72], [0, 0.5, 0])(t) },
    };
  }

  t -= lock.dur;
  const b = Math.pow(Math.sin((Math.PI * clamp(t / hold.dur)) as number), 1.4);
  return {
    ...REST,
    scale: 1 + 0.009 * b,
    wave: { ...REST.wave, jolt: 0.05 * b, glow: 0.45 * b },
  };
}

// ---------------------------------------------------------------- drawing

const n = (v: number) => Number(v.toFixed(3));

export type StingAssets = Record<string, string>; // key -> data URI

/** One frame of the sting, as an SVG string. */
export function stingFrameSvg(
  time: number,
  o: {
    width: number;
    height: number;
    assets: StingAssets;
    glow?: number;
    showTag?: boolean;
    /**
     * Where to put the lockup, instead of centered on the stage.
     *
     * `cx`/`cy` is the center of the whole lockup (wordmark plus tagline) and
     * `boxW` its width, which lets the video fly the finished mark from the
     * middle of the screen into the exact slot it occupies on the poster.
     */
    place?: { cx: number; cy: number; boxW: number } | null;
    /** Draw the lockup only, for compositing over artwork. */
    transparent?: boolean;
  },
): string {
  const {
    width: W,
    height: H,
    assets,
    glow = 0.85,
    showTag = true,
    place = null,
    transparent = false,
  } = o;
  const s = stingState(time);

  const boxW = place ? place.boxW : (BOX_W / 100) * W;
  const boxH = (boxW * AR_H) / AR_W;
  const yShift = showTag ? -(LOGO_H / 2) : -50;
  // The lockup's own height, so a placement can be given by its center.
  const lockH = (showTag ? LOGO_H / 100 : 1) * boxH;
  const left = place ? place.cx - boxW / 2 : W / 2 - boxW / 2;
  const top = place ? place.cy - lockH / 2 : H / 2 + (yShift / 100) * boxH;
  const cx = left + boxW / 2;
  const cy = top + boxH / 2;

  // Box-percent to stage pixels.
  const px = (v: number) => left + (v / 100) * boxW;
  const py = (v: number) => top + (v / 100) * boxH;
  const sw = (v: number) => (v / 100) * boxW;
  const sh = (v: number) => (v / 100) * boxH;
  // The original's blur and glow radii are in stage pixels at 1920 wide.
  const k = W / 1920;

  const defs: string[] = [];
  const body: string[] = [];

  for (const d of LETTERS) {
    const p = s.letters[d.k] ?? 0;
    if (p <= 0) continue;
    const x = px(d.left);
    const y = py(d.top);
    const w = sw(d.w);
    const h = sh(d.h);
    const flash = s.flash[d.k] ?? 0;

    let filter = "";
    if (flash > 0.002) {
      const id = `fl${d.k}`;
      const b = 1 + flash;
      defs.push(
        `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${n(b)} 0 0 0 0 0 ${n(b)} 0 0 0 0 0 ${n(b)} 0 0 0 0 0 1 0"/></filter>`,
      );
      filter = ` filter="url(#${id})"`;
    }

    if (d.dir === 0) {
      const oy = y + (H_ORIGIN / 100) * h;
      body.push(
        `<g transform="translate(${n(x + w / 2)} ${n(oy)}) scale(1 ${n(p)}) translate(${n(-(x + w / 2))} ${n(-oy)})"><image href="${assets[d.k]}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${filter}/></g>`,
      );
      continue;
    }

    // The letter is revealed by a moving edge and slides the last few percent
    // into place — it lands rather than fades.
    const cut = (1 - p) * h;
    const clipY = d.dir < 0 ? y : y + cut;
    const clipH = h - cut;
    const id = `cl${d.k}`;
    defs.push(
      `<clipPath id="${id}"><rect x="${n(x)}" y="${n(clipY)}" width="${n(w)}" height="${n(Math.max(0, clipH))}"/></clipPath>`,
    );
    const dy = d.dir * -7 * (1 - p) * 0.01 * h;
    body.push(
      `<g clip-path="url(#${id})"><image href="${assets[d.k]}" x="${n(x)}" y="${n(y + dy)}" width="${n(w)}" height="${n(h)}"${filter}/></g>`,
    );
  }

  // The traveling crossbar, drawn either side of the waveform.
  for (const [a, b] of [
    [s.wave.aL, s.wave.bL],
    [s.wave.aR, s.wave.bR],
  ]) {
    if (b - a <= 0.01) continue;
    body.push(
      `<rect x="${n(px(a))}" y="${n(py(FLAT_TOP))}" width="${n(sw(b - a))}" height="${n(sh(FLAT_H))}" fill="#fff"/>`,
    );
  }

  // The waveform itself: revealed left to right, jolted by each landing letter.
  {
    const x = px(WV.left);
    const y = py(WV.top);
    const w = sw(WV.w);
    const h = sh(WV.h);
    const oy = y + (WV_ORIGIN / 100) * h;
    const id = "wvc";
    defs.push(
      `<clipPath id="${id}"><rect x="${n(x)}" y="${n(y - h)}" width="${n(w * s.wave.reveal)}" height="${n(h * 3)}"/></clipPath>`,
    );
    let filter = "";
    if (s.wave.glow > 0.002) {
      const r = (10 + 26 * s.wave.glow * glow) * k;
      const op = 0.55 * s.wave.glow * glow;
      defs.push(
        `<filter id="wvg" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="${n(r / 2)}" flood-color="#fff" flood-opacity="${n(op)}"/></filter>`,
      );
      filter = ` filter="url(#wvg)"`;
    }
    body.push(
      `<g clip-path="url(#${id})"><g transform="translate(${n(x + w / 2)} ${n(oy)}) scale(1 ${n(1 + s.wave.jolt)}) translate(${n(-(x + w / 2))} ${n(-oy)})"><image href="${assets.WAVE}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${filter}/></g></g>`,
    );
  }

  // The head of the trace: a soft bloom with a hard filament inside it.
  if (s.wave.headOp > 0.002) {
    const hx = px(s.wave.headX);
    const gw = sw(2.2);
    const gh = sh(34);
    defs.push(
      `<radialGradient id="hd"><stop offset="0%" stop-color="#fff" stop-opacity="0.5"/><stop offset="72%" stop-color="#fff" stop-opacity="0"/></radialGradient>`,
    );
    body.push(
      `<rect x="${n(hx - gw / 2)}" y="${n(py(FLAT_CY - 17))}" width="${n(gw)}" height="${n(gh)}" fill="url(#hd)" opacity="${n(s.wave.headOp * glow)}"/>`,
      `<rect x="${n(hx - sw(0.17) / 2)}" y="${n(py(FLAT_CY - FLAT_H * 1.7))}" width="${n(sw(0.17))}" height="${n(sh(FLAT_H * 3.4))}" fill="#fff" opacity="${n(s.wave.headOp * 0.95)}"/>`,
    );
  }

  if (showTag) {
    TAG.forEach((d, i) => {
      const p = s.tag[i] ?? 0;
      if (p <= 0.002) return;
      const center = d.left + d.w / 2;
      const l = 50 + (center - 50) * s.spread - d.w / 2;
      let filter = "";
      if (p < 0.999) {
        const id = `tb${i}`;
        defs.push(
          `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(2.4 * (1 - p) * k)}"/></filter>`,
        );
        filter = ` filter="url(#${id})"`;
      }
      body.push(
        `<image href="${assets[d.k]}" x="${n(px(l))}" y="${n(py(TAG_TOP))}" width="${n(sw(d.w))}" height="${n(sh(TAG_H))}" opacity="${n(p)}"${filter}/>`,
      );
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
<radialGradient id="bg" cx="50%" cy="45%" r="70%">
  <stop offset="0%" stop-color="#17171B"/>
  <stop offset="52%" stop-color="#0C0C0E"/>
  <stop offset="100%" stop-color="#070708"/>
</radialGradient>
${defs.join("\n")}
</defs>
${transparent ? "" : `<rect width="${W}" height="${H}" fill="url(#bg)"/>`}
<g transform="translate(${n(cx)} ${n(cy)}) scale(${n(s.scale)}) translate(${n(-cx)} ${n(-cy)})">
${body.join("\n")}
</g>
</svg>`;
}
