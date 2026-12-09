"use client";

import { useEffect } from "react";

/**
 * Makes casual copying harder: no right-click menu, no view-source,
 * developer-tools or save-page shortcuts, no dragging images out.
 *
 * A deterrent, not a lock: a browser has to download a page's front-end code
 * to show it, so nothing in the page can truly hide it. What matters (the
 * database, votes, emails, payments, admin logic) runs on the server and is
 * never sent. Next ships production code minified with no source maps.
 *
 * Left working on purpose:
 *  - typing, pasting and the right-click menu inside form fields, so sign-ups
 *    and the admin still work;
 *  - saving a DJ's poster (images served from a /post/ route), because the
 *    kit tells DJs to long-press it to save.
 */
function allowed(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("input, textarea, select, [contenteditable='true']")) return true;
  const img = target.closest("img");
  return Boolean(img && /\/post\//.test(img.getAttribute("src") ?? ""));
}

export function CopyGuard() {
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (!allowed(e.target)) e.preventDefault();
    };
    const onDragStart = (e: DragEvent) => {
      if (!allowed(e.target)) e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const blocked =
        k === "f12" ||
        (mod && (k === "u" || k === "s" || k === "p")) || // view source, save page, print
        (mod && (e.shiftKey || e.altKey) && (k === "i" || k === "j" || k === "c" || k === "k")); // dev tools
      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("dragstart", onDragStart);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("dragstart", onDragStart);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);
  // iPhones show their save-image sheet without a contextmenu event: turn it
  // off for every image but the posters.
  return <style>{`img:not([src*="/post/"]){-webkit-touch-callout:none;-webkit-user-drag:none;user-select:none}`}</style>;
}
