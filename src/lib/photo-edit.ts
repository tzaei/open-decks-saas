import "server-only";

import { renderEdit } from "./photo-render.ts";
import { readPressOriginal, removePressOriginal, storePhoto } from "./storage";
import { createSupabaseAdminClient } from "./supabase/server";
import { cleanEdit, type PhotoEdit } from "./photo-frame.ts";

/**
 * Editing a pooled photograph: turn it, zoom in, and place the DJ.
 *
 * The site shows every photo in a 4:5 frame (the watermark crops to it).
 * An edit picks that frame by hand instead of taking the middle.
 *
 * Nothing is lost: the untouched upload stays in `source_ref`, the settings
 * in `edit`, and what the site shows (`original_ref`) is rendered from the
 * two. Editing again renders from the upload, never from a previous edit,
 * and the editor reopens where it was left.
 *
 * Cameras often save a picture sideways with a note saying which way is up;
 * the watermark renderer ignores the note, so `uprightPhoto` applies it to
 * every upload and every render.
 */

export type { PhotoEdit };
export { editorPreview, uprightPhoto } from "./photo-render.ts";

/**
 * Saves an edit: renders it from the untouched upload, stores it, and moves
 * every reference to the new file (the pool, a DJ's lead photo, their
 * gallery). A gallery row gets a fresh id, because its public address is
 * cached for a year and must change for the new framing to show. The
 * previous render is removed; the upload never is.
 */
export async function editPoolPhoto(poolId: string, raw: unknown): Promise<{ ok: true; name: string | null } | { ok: false; message: string }> {
  const edit = cleanEdit(raw);
  if (!edit) return { ok: false, message: "That edit didn't make sense. Try again." };
  const supabase = createSupabaseAdminClient();
  const { data: row } = await supabase
    .from("press_photo_pool")
    .select("id, original_ref, source_ref, source_name")
    .eq("id", poolId)
    .maybeSingle();
  if (!row) return { ok: false, message: "That photo has gone." };
  const shownRef = row.original_ref as string;
  const sourceRef = (row.source_ref as string | null) ?? shownRef;
  const source = await readPressOriginal(sourceRef);
  if (!source) return { ok: false, message: "Couldn't read that photo's file." };

  const rendered = await renderEdit(source.bytes, source.contentType, edit);
  const newRef = await storePhoto(rendered.bytes, rendered.contentType, `pool-${Date.now()}`, "press");

  const { error } = await supabase
    .from("press_photo_pool")
    .update({ original_ref: newRef, source_ref: sourceRef, edit })
    .eq("id", poolId);
  if (error) {
    await removePressOriginal(newRef);
    return { ok: false, message: error.message };
  }
  await supabase.from("djs").update({ press_photo_url: newRef }).eq("press_photo_url", shownRef);

  const { data: gallery } = await supabase
    .from("dj_photos")
    .select("id, dj_id, source, source_name, created_at, created_by")
    .eq("ref", shownRef);
  for (const g of gallery ?? []) {
    const { data: fresh } = await supabase
      .from("dj_photos")
      .insert({ dj_id: g.dj_id, ref: newRef, source: g.source, source_name: g.source_name, created_at: g.created_at, created_by: g.created_by })
      .select("id")
      .single();
    if (!fresh?.id) continue;
    await supabase.from("djs").update({ default_photo_id: fresh.id }).eq("default_photo_id", g.id);
    await supabase.from("dj_photos").delete().eq("id", g.id);
  }

  // The previous render goes; the untouched upload stays for the next edit.
  if (shownRef !== sourceRef) await removePressOriginal(shownRef);
  return { ok: true, name: (row.source_name as string | null) ?? null };
}
