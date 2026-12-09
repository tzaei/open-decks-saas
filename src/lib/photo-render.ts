import sharp from "sharp";

import type { PhotoEdit } from "./photo-frame.ts";

/**
 * The image work behind photo editing: no database, no storage, so it can be
 * tested on its own. See photo-edit.ts for how it is used.
 */

function encode(contentType: string, img: sharp.Sharp): { img: sharp.Sharp; contentType: string } {
  if (contentType === "image/png") return { img: img.png(), contentType };
  if (contentType === "image/webp") return { img: img.webp({ quality: 92 }), contentType };
  return { img: img.jpeg({ quality: 92, mozjpeg: true }), contentType: "image/jpeg" };
}

/** Applies a camera's "this way up" note, if it has one. Untouched otherwise. */
export async function uprightPhoto(bytes: Buffer, contentType: string): Promise<{ bytes: Buffer; contentType: string }> {
  try {
    const meta = await sharp(bytes).metadata();
    if (!meta.orientation || meta.orientation === 1) return { bytes, contentType };
    const out = encode(contentType, sharp(bytes).rotate());
    return { bytes: await out.img.toBuffer(), contentType: out.contentType };
  } catch {
    // Never lose an upload over this: keep it as it came.
    return { bytes, contentType };
  }
}

/** A smaller upright JPEG of the untouched upload, for the editor to work on. */
export async function editorPreview(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes).rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
}

/** The edit applied: upright, turned, then the 4:5 frame cut out (at most 1600 wide). */
export async function renderEdit(bytes: Buffer, contentType: string, edit: PhotoEdit): Promise<{ bytes: Buffer; contentType: string }> {
  const upright = await sharp(bytes).rotate().toBuffer();
  const turned = edit.rot ? await sharp(upright).rotate(edit.rot).toBuffer() : upright;
  const { width = 0, height = 0 } = await sharp(turned).metadata();
  const left = Math.max(0, Math.min(width - 1, Math.round(edit.x * width)));
  const top = Math.max(0, Math.min(height - 1, Math.round(edit.y * height)));
  const w = Math.max(1, Math.min(width - left, Math.round(edit.w * width)));
  const h = Math.max(1, Math.min(height - top, Math.round(edit.h * height)));
  const out = encode(
    contentType,
    sharp(turned).extract({ left, top, width: w, height: h }).resize({ width: Math.min(1600, w), withoutEnlargement: true }),
  );
  return { bytes: await out.img.toBuffer(), contentType: out.contentType };
}
