/**
 * The geometry of a photo edit, shared by the editor (in the browser) and the
 * server that renders it. Pure, so both agree and it can be tested.
 *
 * The site shows photos in a 4:5 frame. An edit is a quarter turn and the
 * 4:5 crop, as fractions of the turned picture, so it doesn't depend on the
 * size of the image the editor happened to load.
 */

export const FRAME = 4 / 5;
export const MAX_ZOOM = 5;

export type Rot = 0 | 90 | 180 | 270;
export type PhotoEdit = { rot: Rot; x: number; y: number; w: number; h: number };

/** The picture's size once turned. */
export function turnedSize(width: number, height: number, rot: Rot): { w: number; h: number } {
  return rot % 180 === 0 ? { w: width, h: height } : { w: height, h: width };
}

/** The biggest 4:5 frame that fits the turned picture: the frame at zoom 1. */
export function fullFrame(w: number, h: number): { w: number; h: number } {
  return w / h > FRAME ? { w: h * FRAME, h } : { w, h: w / FRAME };
}

/** The editor's state: a turn, a zoom (1 = whole frame) and the frame's centre in turned pixels. */
export type View = { rot: Rot; zoom: number; cx: number; cy: number };

/** Keeps the zoom in range and the frame inside the picture. */
export function clampView(v: View, width: number, height: number): View {
  const t = turnedSize(width, height, v.rot);
  const base = fullFrame(t.w, t.h);
  const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
  const fw = base.w / zoom;
  const fh = base.h / zoom;
  return {
    rot: v.rot,
    zoom,
    cx: Math.min(t.w - fw / 2, Math.max(fw / 2, v.cx)),
    cy: Math.min(t.h - fh / 2, Math.max(fh / 2, v.cy)),
  };
}

/** The starting view: no turn, the whole frame, centred. */
export function centredView(width: number, height: number, rot: Rot = 0): View {
  const t = turnedSize(width, height, rot);
  return { rot, zoom: 1, cx: t.w / 2, cy: t.h / 2 };
}

/** The view as an edit to save. */
export function viewToEdit(v: View, width: number, height: number): PhotoEdit {
  const c = clampView(v, width, height);
  const t = turnedSize(width, height, c.rot);
  const base = fullFrame(t.w, t.h);
  const fw = base.w / c.zoom;
  const fh = base.h / c.zoom;
  return { rot: c.rot, x: (c.cx - fw / 2) / t.w, y: (c.cy - fh / 2) / t.h, w: fw / t.w, h: fh / t.h };
}

/** A saved edit back as a view, to reopen the editor where it was left. */
export function editToView(e: PhotoEdit, width: number, height: number): View {
  const t = turnedSize(width, height, e.rot);
  const base = fullFrame(t.w, t.h);
  return clampView(
    { rot: e.rot, zoom: base.w / (e.w * t.w), cx: (e.x + e.w / 2) * t.w, cy: (e.y + e.h / 2) * t.h },
    width,
    height,
  );
}

/** A quarter turn, keeping the same part of the picture in the middle. */
export function turnView(v: View, width: number, height: number, dir: 1 | -1): View {
  const t = turnedSize(width, height, v.rot);
  const rot = (((v.rot + dir * 90) % 360) + 360) % 360 as Rot;
  // Clockwise: (x, y) -> (h - y, x). Anticlockwise: (x, y) -> (y, w - x).
  const cx = dir === 1 ? t.h - v.cy : v.cy;
  const cy = dir === 1 ? v.cx : t.w - v.cx;
  return clampView({ rot, zoom: v.zoom, cx, cy }, width, height);
}

/** An edit from a form or the database, checked. Null when it isn't one. */
export function cleanEdit(raw: unknown): PhotoEdit | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const rot = Number(r.rot);
  const [x, y, w, h] = [r.x, r.y, r.w, r.h].map(Number);
  if (![0, 90, 180, 270].includes(rot)) return null;
  if (![x, y, w, h].every((n) => Number.isFinite(n))) return null;
  if (w! < 0.02 || h! < 0.02 || x! < -0.001 || y! < -0.001 || x! + w! > 1.001 || y! + h! > 1.001) return null;
  return { rot: rot as Rot, x: x!, y: y!, w: w!, h: h! };
}
