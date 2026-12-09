import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";

/**
 * DJ photo uploads.
 *
 * Photos go to a public Storage bucket rather than being pasted in as a URL:
 * asking staff to find a hosting service before they can add a DJ is how a
 * roster ends up with no pictures in it. Uploads run through the service role,
 * so the bucket needs no anon write policy at all — the only way in is an
 * authenticated admin action.
 *
 * The bucket is created on first use. That keeps this working on a fresh
 * Supabase project without another SQL step to run by hand.
 */

export const PHOTO_BUCKET = "dj-photos";

/**
 * The venue's own photographs, and the one bucket on this project that is not
 * public.
 *
 * These are the shots the venue paid a photographer for, and the offer to the
 * DJs is that the clean file is *for sale*. A public bucket would make that
 * offer a fiction: the marked version would be what the page shows while the
 * original sat one URL away, and nothing about the URL being long makes it
 * private. So the originals are readable only through the service role, and
 * the only public version of a press photo is the one the watermark route
 * composites on the way out.
 */
export const PRESS_BUCKET = "dj-press";

/** How a private press original is recorded in `djs.press_photo_url`. */
const PRESS_SCHEME = "press:";

/** True for the private-bucket form, false for a plain pasted URL. */
export function isPressRef(value: string): boolean {
  return value.startsWith(PRESS_SCHEME);
}

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BYTES = 8_000_000;

const ensured = new Set<string>();

async function ensureBucket(bucket: string, isPublic: boolean): Promise<void> {
  if (ensured.has(bucket)) return;
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase.storage.getBucket(bucket);
  if (!data) {
    await supabase.storage.createBucket(bucket, {
      public: isPublic,
      fileSizeLimit: MAX_BYTES,
      allowedMimeTypes: [...ALLOWED],
    });
  }
  ensured.add(bucket);
}

/**
 * Stores an uploaded photo and returns its public URL.
 *
 * Returns null when there is no file to store, so a form submit that does not
 * touch the photo field leaves the existing picture alone.
 */
export async function uploadDjPhoto(
  file: File | null,
  slug: string,
  /**
   * Which picture this is. The venue's own shot is stored beside the DJ's
   * rather than over it — a better camera is not a reason to throw away the
   * image somebody chose to represent themselves with.
   */
  kind: "own" | "press" = "own",
): Promise<string | null> {
  if (!file || file.size === 0) return null;
  if (!ALLOWED.has(file.type)) {
    throw new Error("Photos must be a JPEG, PNG or WebP.");
  }
  if (file.size > MAX_BYTES) {
    throw new Error("That photo is over 8MB, please use a smaller one.");
  }

  return storePhoto(Buffer.from(await file.arrayBuffer()), file.type, slug, kind);
}

/**
 * The same store, for bytes that never came through a form — a batch of
 * photographs handed over on a drive, imported by a script.
 */
export async function storePhoto(
  bytes: Buffer,
  contentType: string,
  slug: string,
  kind: "own" | "press" = "own",
): Promise<string> {
  const press = kind === "press";
  const bucket = press ? PRESS_BUCKET : PHOTO_BUCKET;
  await ensureBucket(bucket, !press);

  const supabase = createSupabaseAdminClient();
  const ext =
    contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  // Stamped so a replacement photo doesn't sit behind a cached copy of the old.
  const path = `${slug}${press ? "-press" : ""}-${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`Couldn't upload that photo: ${error.message}`);

  return press
    ? `${PRESS_SCHEME}${path}`
    : supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/**
 * Reads a private press original back, for the one route allowed to.
 *
 * Returns null rather than throwing on anything missing — a DJ whose press
 * file has been deleted should fall back to their own photograph, not 500.
 */
export async function readPressOriginal(
  ref: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!isPressRef(ref)) return null;
  const path = ref.slice(PRESS_SCHEME.length);

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.storage.from(PRESS_BUCKET).download(path);
  if (error || !data) return null;

  return {
    bytes: Buffer.from(await data.arrayBuffer()),
    contentType: data.type || "image/jpeg",
  };
}

/**
 * Deletes a private press original.
 *
 * Used when a photograph is removed from the pool. Returns whether the file
 * actually went, so the audit row records the truth rather than an assumption
 * — a delete that silently failed would leave someone's photograph in storage
 * after they were told it had gone.
 */
export async function removePressOriginal(ref: string): Promise<boolean> {
  if (!isPressRef(ref)) return false;
  const path = ref.slice(PRESS_SCHEME.length);
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.storage.from(PRESS_BUCKET).remove([path]);
  return !error;
}
