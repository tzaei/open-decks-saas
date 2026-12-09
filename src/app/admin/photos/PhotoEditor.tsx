"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";

import {
  MAX_ZOOM,
  centredView,
  clampView,
  editToView,
  fullFrame,
  turnView,
  turnedSize,
  viewToEdit,
  type PhotoEdit,
  type View,
} from "@/lib/photo-frame";
import { savePhotoEdit, type AssignResult } from "./actions";

/**
 * The photo editor: turn the picture, zoom in, and drag the DJ into place.
 *
 * The lit box is the 4:5 frame the site shows on every card and profile; the
 * dimmed picture around it is what gets cut off. Drag to move, pinch or
 * scroll (or the slider) to zoom. Saving renders it from the untouched
 * upload, so it can be edited again any time without losing quality.
 */
export function PhotoEditor({
  photo,
  onClose,
}: {
  photo: { id: string; sourceName: string | null; version?: string; edit: PhotoEdit | null };
  onClose: () => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [result, save, saving] = useActionState<AssignResult | null, FormData>(savePhotoEdit, null);

  // The untouched upload, upright.
  useEffect(() => {
    const i = new Image();
    i.onload = () => {
      setImg(i);
      setView(photo.edit ? editToView(photo.edit, i.naturalWidth, i.naturalHeight) : centredView(i.naturalWidth, i.naturalHeight));
    };
    i.onerror = () => setFailed(true);
    i.src = `/api/admin/pool-photo/${photo.id}?editor=1${photo.version ? `&v=${encodeURIComponent(photo.version)}` : ""}`;
  }, [photo.id, photo.version, photo.edit]);

  // Close on a successful save; Escape closes; the page behind doesn't scroll.
  useEffect(() => {
    if (result?.ok) onClose();
  }, [result, onClose]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  /** Where the 4:5 frame sits on the stage, in CSS pixels. */
  const frameOn = (sw: number, sh: number) => {
    const fh = Math.min(sh * 0.9, (sw * 0.9) / 0.8);
    const fw = fh * 0.8;
    return { fx: (sw - fw) / 2, fy: (sh - fh) / 2, fw, fh };
  };

  /** Screen pixels per picture pixel at this view. */
  const scaleFor = useCallback(
    (v: View, fw: number) => {
      if (!img) return 1;
      const t = turnedSize(img.naturalWidth, img.naturalHeight, v.rot);
      return (fw * v.zoom) / fullFrame(t.w, t.h).w;
    },
    [img],
  );

  // Draw.
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas || !img || !view) return;
    const draw = () => {
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(sw * dpr);
      canvas.height = Math.round(sh * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0b0b0e";
      ctx.fillRect(0, 0, sw, sh);
      const { fx, fy, fw, fh } = frameOn(sw, sh);
      const k = scaleFor(view, fw);
      const t = turnedSize(img.naturalWidth, img.naturalHeight, view.rot);
      ctx.save();
      ctx.translate(fx + fw / 2, fy + fh / 2);
      ctx.scale(k, k);
      ctx.translate(-view.cx, -view.cy);
      ctx.translate(t.w / 2, t.h / 2);
      ctx.rotate((view.rot * Math.PI) / 180);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();
      // What gets cut off, dimmed.
      ctx.fillStyle = "rgba(11,11,14,0.72)";
      ctx.beginPath();
      ctx.rect(0, 0, sw, sh);
      ctx.rect(fx, fy, fw, fh);
      ctx.fill("evenodd");
      // Thirds while moving, to line up a face.
      if (dragging) {
        ctx.strokeStyle = "rgba(244,239,230,0.35)";
        ctx.lineWidth = 1;
        for (let i = 1; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(fx + (fw * i) / 3, fy);
          ctx.lineTo(fx + (fw * i) / 3, fy + fh);
          ctx.moveTo(fx, fy + (fh * i) / 3);
          ctx.lineTo(fx + fw, fy + (fh * i) / 3);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = "#ff3eb5";
      ctx.lineWidth = 2;
      ctx.strokeRect(fx, fy, fw, fh);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [img, view, dragging, scaleFor]);

  const update = useCallback(
    (fn: (v: View) => View) => {
      if (!img) return;
      setView((v) => (v ? clampView(fn(v), img.naturalWidth, img.naturalHeight) : v));
    },
    [img],
  );

  // Scroll to zoom (needs a non-passive listener to stop the page scrolling).
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      update((v) => ({ ...v, zoom: v.zoom * Math.exp(-e.deltaY * 0.0015) }));
    };
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => stage.removeEventListener("wheel", wheel);
  }, [update]);

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const stage = stageRef.current;
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !stage || !view) return;
    const before = [...pointers.current.values()];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = [...pointers.current.values()];
    const { fw } = frameOn(stage.clientWidth, stage.clientHeight);
    if (after.length >= 2) {
      // Pinch: zoom by the change in distance, move with the midpoint.
      const d = (p: { x: number; y: number }[]) => Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) || 1;
      const mid = (p: { x: number; y: number }[]) => ({ x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 });
      const ratio = d(after) / d(before);
      const m0 = mid(before);
      const m1 = mid(after);
      update((v) => {
        const k = scaleFor(v, fw);
        return { ...v, zoom: v.zoom * ratio, cx: v.cx - (m1.x - m0.x) / k, cy: v.cy - (m1.y - m0.y) / k };
      });
    } else {
      update((v) => {
        const k = scaleFor(v, fw);
        return { ...v, cx: v.cx - (e.clientX - prev.x) / k, cy: v.cy - (e.clientY - prev.y) / k };
      });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) setDragging(false);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = 0.02;
    const moves: Record<string, (v: View) => View> = {
      ArrowLeft: (v) => ({ ...v, cx: v.cx - step * (img?.naturalWidth ?? 0) }),
      ArrowRight: (v) => ({ ...v, cx: v.cx + step * (img?.naturalWidth ?? 0) }),
      ArrowUp: (v) => ({ ...v, cy: v.cy - step * (img?.naturalHeight ?? 0) }),
      ArrowDown: (v) => ({ ...v, cy: v.cy + step * (img?.naturalHeight ?? 0) }),
      "+": (v) => ({ ...v, zoom: v.zoom * 1.1 }),
      "=": (v) => ({ ...v, zoom: v.zoom * 1.1 }),
      "-": (v) => ({ ...v, zoom: v.zoom / 1.1 }),
    };
    const fn = moves[e.key];
    if (!fn) return;
    e.preventDefault();
    update(fn);
  };

  const turn = (dir: 1 | -1) => {
    if (!img || !view) return;
    setView(turnView(view, img.naturalWidth, img.naturalHeight, dir));
  };

  const btn =
    "min-h-11 rounded-full border border-bone/25 px-4 text-sm font-semibold text-bone transition-colors hover:border-haze hover:text-haze disabled:opacity-40";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit photo"
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/80 sm:items-center sm:p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-full w-full flex-col overflow-y-auto bg-smoke sm:max-w-lg sm:rounded-2xl sm:border sm:border-bone/15">
        <div className="flex items-center justify-between gap-3 border-b border-bone/10 px-4 py-3">
          <div className="min-w-0">
            <p className="text-lg font-bold text-bone">Edit photo</p>
            <p className="truncate text-sm text-bone-dim">{photo.sourceName ?? "Unnamed file"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-2xl text-bone-dim hover:text-bone">
            ×
          </button>
        </div>

        <div
          ref={stageRef}
          tabIndex={0}
          aria-label="Photo. Drag to move, pinch or scroll to zoom. Arrow keys move, plus and minus zoom."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          className={`relative aspect-square w-full touch-none select-none bg-basement outline-none focus-visible:ring-2 focus-visible:ring-haze ${
            dragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
          {!img && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-bone-dim">
              {failed ? "Couldn't load this photo." : "Loading photo…"}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-4 px-4 py-4">
          <p className="text-sm text-bone-dim">
            The pink box is what shows on the DJ&apos;s card and profile. Drag to move the picture, pinch or scroll to zoom.
          </p>

          <label className="flex items-center gap-3">
            <span className="w-12 shrink-0 text-sm font-semibold text-bone">Zoom</span>
            <button type="button" className="h-11 w-11 shrink-0 rounded-full border border-bone/25 text-xl text-bone" aria-label="Zoom out" disabled={!view} onClick={() => update((v) => ({ ...v, zoom: v.zoom / 1.15 }))}>
              −
            </button>
            <input
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={view?.zoom ?? 1}
              disabled={!view}
              onChange={(e) => update((v) => ({ ...v, zoom: Number(e.target.value) }))}
              aria-label="Zoom"
              className="min-w-0 flex-1 accent-[#ff3eb5]"
            />
            <button type="button" className="h-11 w-11 shrink-0 rounded-full border border-bone/25 text-xl text-bone" aria-label="Zoom in" disabled={!view} onClick={() => update((v) => ({ ...v, zoom: v.zoom * 1.15 }))}>
              +
            </button>
          </label>

          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btn} flex-1`} disabled={!view} onClick={() => turn(-1)}>
              ↺ Turn left
            </button>
            <button type="button" className={`${btn} flex-1`} disabled={!view} onClick={() => turn(1)}>
              Turn right ↻
            </button>
            <button
              type="button"
              className={btn}
              disabled={!view}
              onClick={() => img && setView(centredView(img.naturalWidth, img.naturalHeight))}
            >
              Reset
            </button>
          </div>

          <form action={save} className="flex flex-col gap-2">
            <input type="hidden" name="photo_id" value={photo.id} />
            <input
              type="hidden"
              name="edit"
              value={img && view ? JSON.stringify(viewToEdit(view, img.naturalWidth, img.naturalHeight)) : ""}
            />
            {result && !result.ok && <p className="text-sm text-gold">{result.message}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className={`${btn} flex-1`}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={!view || saving}
                className="min-h-11 flex-1 rounded-full bg-haze px-4 text-base font-bold text-basement transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
