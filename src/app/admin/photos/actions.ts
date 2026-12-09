"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { addPhoto } from "@/lib/dj-photos";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type AssignResult = { ok: boolean; message: string };

/**
 * Putting a face to a name.
 *
 * Assigning is the only thing that writes `djs.press_photo_url`, and all it
 * writes is the reference the pool row already holds — nothing is copied or
 * moved, so a mistake is undone by assigning the right photograph rather than
 * by repairing storage.
 *
 * A competitor holds as many photographs as the venue has taken of them. The
 * one just assigned leads — on the profile, the board, the emails and the
 * share posters — and the earlier ones stay behind it in their gallery and
 * stay marked as theirs in the pool. Nothing an assignment does releases,
 * removes or overwrites a photograph.
 */
export async function assignPoolPhoto(
  _prev: AssignResult | null,
  form: FormData,
): Promise<AssignResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };

  const photoId = String(form.get("photo_id") ?? "").trim();
  const djId = String(form.get("dj_id") ?? "").trim();
  if (!photoId) return { ok: false, message: "Which photograph?" };

  const supabase = createSupabaseAdminClient();

  const { data: photo } = await supabase
    .from("press_photo_pool")
    .select("id, original_ref, assigned_dj_id, source_name")
    .eq("id", photoId)
    .maybeSingle();
  if (!photo) return { ok: false, message: "That photograph is gone." };

  // Unassigning: put it back in the pool and clear the DJ's press photo.
  if (!djId) {
    if (photo.assigned_dj_id) {
      await supabase
        .from("djs")
        .update({ press_photo_url: null })
        .eq("id", photo.assigned_dj_id)
        .eq("press_photo_url", photo.original_ref);
    }
    await supabase
      .from("press_photo_pool")
      .update({ assigned_dj_id: null, assigned_at: null, assigned_by: null })
      .eq("id", photoId);

    await recordAudit("dj.update", { photo_unassigned: photo.source_name }, admin);
    revalidatePath("/admin/photos");
    revalidatePath("/djs");
    return { ok: true, message: "Back in the pool." };
  }

  const { data: dj } = await supabase
    .from("djs")
    .select("id, stage_name, slug")
    .eq("id", djId)
    .maybeSingle();
  if (!dj) return { ok: false, message: "That DJ is gone." };

  /*
   * Whatever they were already holding stays theirs.
   *
   * This used to release the competitor's previous photograph back into the
   * pool, on the rule that a DJ holds exactly one press photograph. That rule
   * is gone: they hold a gallery now, and every earlier shot is still on their
   * profile. Releasing it put a photograph that is published on somebody's
   * page back into the queue of unassigned work — so a second round of
   * portraits refilled the queue with the first round, and every assignment
   * looked like it had undone the last one.
   *
   * The pool row keeps pointing at the competitor it belongs to. More than one
   * row per DJ is the normal case now, not an orphan.
   */

  const { error: djError } = await supabase
    .from("djs")
    .update({ press_photo_url: photo.original_ref })
    .eq("id", djId);
  if (djError) {
    return { ok: false, message: `Couldn't set the photo: ${djError.message}` };
  }

  const { error } = await supabase
    .from("press_photo_pool")
    .update({
      assigned_dj_id: djId,
      assigned_at: new Date().toISOString(),
      assigned_by: admin.email ?? "unknown",
    })
    .eq("id", photoId);
  if (error) return { ok: false, message: `Couldn't record it: ${error.message}` };

  /*
   * Into the gallery as well, and out in front.
   *
   * Assigning used to write `press_photo_url` and nothing else, which made it
   * the one way of adding a photograph that did not add a photograph: the
   * competitor's gallery still held whatever it held, and the shot just
   * assigned was not in it. A second round of portraits assigned that way
   * would have replaced the picture on the profile while leaving the gallery
   * describing the first round.
   *
   * `addPhoto` never removes, and the key is (dj_id, ref), so re-assigning the
   * same photograph is a no-op rather than a duplicate. It leads because the
   * newest one is the one staff just chose — which is exactly what assigning
   * means — and the earlier shots stay behind it.
   */
  const { error: galleryError } = await addPhoto({
    djId,
    ref: photo.original_ref as string,
    source: "venue",
    sourceName: (photo.source_name as string | null) ?? null,
    by: admin.email ?? null,
    makeDefault: true,
  });
  if (galleryError) {
    return {
      ok: false,
      message: `Set as their photo, but not added to the gallery: ${galleryError}`,
    };
  }

  await recordAudit(
    "dj.update",
    { photo_assigned: photo.source_name, to: dj.stage_name, ref: photo.original_ref },
    admin,
  );

  revalidatePath("/admin/photos");
  revalidatePath("/djs");
  revalidatePath(`/djs/${dj.slug}`);
  revalidatePath("/");

  return { ok: true, message: `Tagged ${dj.stage_name}. It's on their page now.` };
}

export type UploadResult = { ok: boolean; message: string };

/**
 * Adding photographs to the pool from the admin panel.
 *
 * The first eighteen went in from a script on a developer's laptop, which is
 * fine once and useless every week after. A night produces a camera roll and
 * the people holding it are the managers, so uploading has to be something
 * they can do without anybody else being awake.
 *
 * Nothing here applies a watermark: the mark is composited when the photograph
 * is served, so the file that lands in storage is the clean original and every
 * route that shows it — the pool preview, the DJ card, the profile — marks it
 * on the way out. One rule, one place, and no watermarked duplicates to keep
 * in sync when the mark changes.
 */
export async function uploadPoolPhotos(
  _prev: UploadResult | null,
  form: FormData,
): Promise<UploadResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };

  const files = form
    .getAll("photos")
    .filter((f): f is File => f instanceof File && f.size > 0);

  if (files.length === 0) return { ok: false, message: "Pick at least one photograph." };

  const supabase = createSupabaseAdminClient();
  const { storePhoto } = await import("@/lib/storage");

  let added = 0;
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const file of files) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      failed.push(`${file.name}: not a JPEG, PNG or WebP`);
      continue;
    }
    if (file.size > 8_000_000) {
      failed.push(`${file.name}: over 8MB`);
      continue;
    }

    // The file name is the only identity a camera roll gives us, so it is what
    // "already uploaded" is checked against — dragging the same folder in
    // twice should not double the pool.
    const { data: seen } = await supabase
      .from("press_photo_pool")
      .select("id")
      .eq("source_name", file.name)
      .maybeSingle();
    if (seen) {
      skipped.push(file.name);
      continue;
    }

    try {
      // Stored upright: a camera's "this way up" note is applied now, because
      // the watermark renderer ignores it and would show the shot sideways.
      const { uprightPhoto } = await import("@/lib/photo-edit");
      const upright = await uprightPhoto(Buffer.from(await file.arrayBuffer()), file.type);
      const ref = await storePhoto(upright.bytes, upright.contentType, `pool-${Date.now()}`, "press");
      const { error } = await supabase.from("press_photo_pool").insert({
        original_ref: ref,
        source_name: file.name,
        uploaded_by: admin.email ?? "unknown",
      });
      if (error) {
        failed.push(`${file.name}: ${error.message}`);
        continue;
      }
      added += 1;
    } catch (error) {
      failed.push(
        `${file.name}: ${error instanceof Error ? error.message : "upload failed"}`,
      );
    }
  }

  if (added > 0) {
    await recordAudit("dj.update", { photos_pooled: added, by: admin.email }, admin);
    revalidatePath("/admin/photos");
  }

  const parts: string[] = [];
  if (added) parts.push(`${added} added`);
  if (skipped.length) parts.push(`${skipped.length} already in the pool`);
  if (failed.length) parts.push(`${failed.length} failed`);

  return {
    // Anything landing is a success; a partial failure still needs saying.
    ok: added > 0,
    message:
      (parts.join(", ") || "Nothing to add") +
      (failed.length ? `. ${failed.slice(0, 3).join("; ")}` : "."),
  };
}

/**
 * Saving an edit from the photo editor: a turn, and the 4:5 frame (zoom and
 * position). Rendered from the untouched upload, so editing again never
 * loses quality (see photo-edit.ts).
 */
export async function savePhotoEdit(_prev: AssignResult | null, form: FormData): Promise<AssignResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };
  const id = String(form.get("photo_id") ?? "");
  let raw: unknown = null;
  try {
    raw = JSON.parse(String(form.get("edit") ?? "null"));
  } catch {
    raw = null;
  }
  if (!id) return { ok: false, message: "No photo given." };
  try {
    const { editPoolPhoto } = await import("@/lib/photo-edit");
    const done = await editPoolPhoto(id, raw);
    if (!done.ok) return { ok: false, message: done.message };
    await recordAudit("dj.update", { photo_edited: done.name, edit: raw, by: admin.email }, admin);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Couldn't save that edit." };
  }
  revalidatePath("/admin/photos");
  revalidatePath("/");
  return { ok: true, message: "Saved. The public pages catch up within a few minutes." };
}

/**
 * Removing a photograph for good.
 *
 * Deletes the row and the file, not just the row: these are pictures of people
 * who did not choose to be photographed by us, and "we took it down" has to
 * mean the original is gone rather than merely unreferenced.
 *
 * A photograph that is currently on a competitor's page is cleared from it
 * first. Deleting the file while `press_photo_url` still pointed at it would
 * leave the profile asking storage for something that no longer exists — the
 * route falls back rather than breaking, but the DJ would silently lose their
 * picture with nothing in the panel explaining why.
 */
export async function deletePoolPhoto(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const photoId = String(form.get("photo_id") ?? "").trim();
  if (!photoId) return;

  const supabase = createSupabaseAdminClient();
  const { data: photo } = await supabase
    .from("press_photo_pool")
    .select("id, original_ref, source_ref, source_name, assigned_dj_id")
    .eq("id", photoId)
    .maybeSingle();
  if (!photo) return;

  // Take it off the profile before it stops existing.
  if (photo.assigned_dj_id) {
    await supabase
      .from("djs")
      .update({ press_photo_url: null })
      .eq("id", photo.assigned_dj_id)
      .eq("press_photo_url", photo.original_ref);
  }

  const { removePressOriginal } = await import("@/lib/storage");
  const fileGone = await removePressOriginal(photo.original_ref as string);
  // An edited photo also has its untouched upload: that goes too.
  if (photo.source_ref && photo.source_ref !== photo.original_ref) {
    await removePressOriginal(photo.source_ref as string);
  }

  await supabase.from("press_photo_pool").delete().eq("id", photoId);

  await recordAudit(
    "dj.delete",
    {
      photo_deleted: photo.source_name,
      was_assigned: Boolean(photo.assigned_dj_id),
      file_removed: fileGone,
    },
    admin,
  );

  revalidatePath("/admin/photos");
  revalidatePath("/djs");
  revalidatePath("/");
}
