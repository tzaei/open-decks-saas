import metrics from "@/assets/fonts/metrics.json";
import { renderableWith } from "./poster-text";

/**
 * Typesetting for posters.
 *
 * A poster has a fixed frame, so a headline that doesn't fit doesn't wrap
 * politely — it collides with whatever is under it. Guessing a font size from
 * character count gets that wrong the moment a DJ is called "NITE SHIFT" rather
 * than "MMMMMMMMMM", so this measures with the real advance widths pulled out
 * of the shipped TTFs (`assets/fonts/metrics.json`) and picks the largest size
 * that genuinely fits the box.
 */

export type Face = keyof typeof metrics;

type FaceMetrics = { widths: Record<string, number>; default: number; capHeight: number };

const face = (f: Face): FaceMetrics => metrics[f] as FaceMetrics;

/** Width of a string in pixels, matching how CSS applies letter-spacing. */
export function measure(text: string, f: Face, size: number, tracking = 0): number {
  const m = face(f);
  let em = 0;
  for (const ch of text) em += m.widths[ch] ?? m.default;
  // CSS (and satori) add the tracking after every character, last one included.
  return em * size + tracking * [...text].length;
}

export type FitResult = { lines: string[]; size: number; lineHeight: number };

export type FitOptions = {
  text: string;
  face: Face;
  maxWidth: number;
  /** Hard ceiling on lines; the text is truncated rather than allowed to spill. */
  maxLines?: number;
  max: number;
  min?: number;
  tracking?: number;
  /** Multiplied by the font size to get the baseline-to-baseline distance. */
  leading?: number;
  /** Total height the block may occupy. */
  maxHeight?: number;
};

/**
 * Wraps and scales a string to fit a box.
 *
 * Walks the size down from `max` and takes the first size whose greedy wrap
 * fits both the width and the line budget. A single word longer than the box
 * keeps shrinking past `min` rather than sticking out — an ugly small headline
 * beats one that runs off the edge of the artwork.
 */
export function fitText(o: FitOptions): FitResult {
  const {
    text,
    face: f,
    maxWidth,
    maxLines = 3,
    max,
    min = 16,
    tracking = 0,
    leading = 0.92,
    maxHeight,
  } = o;

  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { lines: [], size: max, lineHeight: max * leading };

  /**
   * Greedy wrapping leaves orphans — "…for the last hour of the / night." A
   * poster headline is read as a shape, so once the size is settled the same
   * text is re-wrapped at the narrowest width that still needs no extra line,
   * which evens the lines out without changing what fits.
   */
  const balance = (lines: string[], size: number): string[] => {
    if (lines.length < 2) return lines;
    let best = lines;
    let lo = 0;
    let hi = maxWidth;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const tried = wrapAt(size, mid);
      if (tried.length <= lines.length) {
        best = tried;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return best;
  };

  const wrapAt = (size: number, width: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, f, size, tracking) <= width || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  const wrap = (size: number): string[] => wrapAt(size, maxWidth);

  // Prefer the tightest line budget that works. A headline set as two large
  // lines beats the same headline as three enormous ones — so the budget is
  // only relaxed when nothing at all fits inside it.
  for (let budget = maxLines; budget <= maxLines + 2; budget++) {
    for (let size = max; size >= min; size -= 1) {
      const lines = wrap(size);
      const fitsWidth = lines.every((l) => measure(l, f, size, tracking) <= maxWidth);
      const fitsLines = lines.length <= budget;
      const fitsHeight = !maxHeight || lines.length * size * leading <= maxHeight;
      if (fitsWidth && fitsLines && fitsHeight) {
        return { lines: balance(lines, size), size, lineHeight: size * leading };
      }
    }
  }

  // Nothing fit cleanly: shrink until the longest single word does, then accept
  // whatever line count that produces, capped so it can't run off the plate.
  const longest = words.reduce((a, b) => (a.length > b.length ? a : b));
  let size = min;
  while (size > 8 && measure(longest, f, size, tracking) > maxWidth) size -= 1;
  const lines = wrap(size).slice(0, maxLines);
  return { lines, size, lineHeight: size * leading };
}

/** One line, shrunk until it fits — for labels that must never wrap. */
export function fitLine(
  text: string,
  f: Face,
  maxWidth: number,
  max: number,
  tracking = 0,
  min = 10,
): number {
  let size = max;
  while (size > min && measure(text, f, size, tracking) > maxWidth) size -= 1;
  return size;
}

/**
 * Size for a mono label whose tracking scales with it.
 *
 * The labels on these posters set letter-spacing as a fraction of the font
 * size, so width is exactly `size × (emWidth + tracking × characters)` — which
 * solves directly for the size that fits, no search needed. Used where a line
 * must never wrap: the foot of every poster is one row, always.
 */
export function fitMono(
  text: string,
  maxWidth: number,
  max: number,
  tracking: number,
  min = 9,
): number {
  const m = face("mono");
  let em = 0;
  for (const ch of text) em += m.widths[ch] ?? m.default;
  const per = em + tracking * [...text].length;
  if (per <= 0) return max;
  return Math.max(min, Math.min(max, Math.floor(maxWidth / per)));
}

/** Initials for the record label when a DJ has no photo. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "OD";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

/**
 * Text reduced to what the poster fonts can actually draw.
 *
 * Coverage comes from the same metrics the typesetter measures with: if there
 * is no advance width for a character there is no glyph for it either, so this
 * can never disagree with what actually renders.
 */
export function renderable(text: string, f: Face): string {
  const m = face(f);
  // A letter this face lacks is still kept when another poster font has it:
  // the renderer falls back to that font, so MOTHRĀ keeps its Ā (in a
  // slightly different style) instead of losing it. NFC first, so a name typed
  // as A + a separate macron becomes the one Ā the fonts have.
  const all = Object.values(metrics) as FaceMetrics[];
  return renderableWith(
    text.normalize("NFC"),
    (ch) => m.widths[ch] !== undefined || all.some((g) => g.widths[ch] !== undefined),
  );
}
