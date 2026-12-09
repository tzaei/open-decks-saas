import "server-only";

import { pickPhoto, resolveGallery, type DjPhoto, type Gallery } from "./dj-gallery";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Reading a competitor's photographs out of the database.
 *
 * The rules about ordering and which one leads live in `dj-gallery`, which has
 * no database in it and is tested on its own. This is only the fetching, so
 * the profile, the share tool, the admin gallery and the watermark route all
 * read the same rows the same way.
 */

export type { DjPhoto, Gallery };

/** Every photograph for one competitor, newest first. */
export async function galleryFor(djId: string): Promise<Gallery> {
  const supabase = createSupabaseAdminClient();
  const [{ data: rows }, { data: dj }] = await Promise.all([
    supabase
      .from("dj_photos")
      .select("id, dj_id, ref, source, source_name, created_at")
      .eq("dj_id", djId),
    supabase.from("djs").select("default_photo_id").eq("id", djId).maybeSingle(),
  ]);

  return resolveGallery(
    (rows ?? []).map((r) => ({
      id: r.id as string,
      djId: r.dj_id as string,
      ref: r.ref as string,
      source: (r.source as "venue" | "own") ?? "venue",
      sourceName: (r.source_name as string | null) ?? null,
      createdAt: r.created_at as string,
    })),
    (dj?.default_photo_id as string | null) ?? null,
  );
}

/**
 * The photograph a slug-and-which URL is asking for.
 *
 * `press`, `press-v4` and anything else version-shaped mean "whichever one
 * leads" — that is what those links have always meant, and thousands of them
 * are already sitting in inboxes. A specific photograph is addressed by its
 * own id, so a share poster can pin one without the page's default moving
 * underneath it.
 */
export async function photoForRequest(
  slug: string,
  which: string,
): Promise<{ photo: DjPhoto; watermark: boolean } | null> {
  const supabase = createSupabaseAdminClient();
  const { data: dj } = await supabase
    .from("djs")
    .select("id, status")
    .eq("slug", slug)
    .maybeSingle();

  if (!dj || dj.status === "draft") return null;

  const gallery = await galleryFor(dj.id as string);
  const wanted = pickPhoto(gallery, which);
  if (!wanted) return null;

  // The venue's shots are marked; a competitor's own upload is theirs and is
  // served untouched.
  return { photo: wanted, watermark: wanted.source === "venue" };
}

/**
 * Putting a photograph into a competitor's gallery.
 *
 * The one place a row is added, because the one rule that matters is decided
 * here: **anything staff put in is marked.** A photograph the venue uploaded
 * carries the watermark whichever field it arrived through, and the only
 * unmarked photographs on the site are the ones a competitor submitted
 * themselves on the sign-up form.
 *
 * That distinction used to be implied by which column a URL landed in, which
 * meant a manager replacing somebody's portrait through the DJ form produced
 * an unmarked venue photograph without anyone choosing that.
 *
 * Adding never removes. The unique key is (dj_id, ref), so re-saving a form
 * with the same photograph is a no-op rather than a duplicate, and a second
 * upload joins the first instead of replacing it.
 */
export async function addPhoto({
  djId,
  ref,
  source,
  sourceName,
  by,
  makeDefault = true,
}: {
  djId: string;
  ref: string;
  /** `own` only ever comes from the competitor's own sign-up submission. */
  source: "venue" | "own";
  sourceName?: string | null;
  by?: string | null;
  /**
   * The newest upload leads unless told otherwise, which is what staff asked
   * for — and it can be changed afterwards without touching the files.
   */
  makeDefault?: boolean;
}): Promise<{ id: string | null; error: string | null }> {
  const supabase = createSupabaseAdminClient();

  const { data, error } = await supabase
    .from("dj_photos")
    .upsert(
      {
        dj_id: djId,
        ref,
        source,
        source_name: sourceName ?? null,
        created_by: by ?? null,
      },
      { onConflict: "dj_id,ref" },
    )
    .select("id")
    .single();

  if (error) return { id: null, error: error.message };

  if (makeDefault && data?.id) {
    await supabase
      .from("djs")
      .update({ default_photo_id: data.id })
      .eq("id", djId);
  }

  return { id: (data?.id as string) ?? null, error: null };
}

/** Which photograph leads. Staff decision, changeable at any time. */
export async function setDefaultPhoto(
  djId: string,
  photoId: string,
): Promise<string | null> {
  const supabase = createSupabaseAdminClient();
  // Only a photograph that belongs to this competitor, so a mistyped id
  // cannot point one DJ's profile at another DJ's face.
  const { data: owned } = await supabase
    .from("dj_photos")
    .select("id")
    .eq("id", photoId)
    .eq("dj_id", djId)
    .maybeSingle();
  if (!owned) return "That photograph is not on this competitor.";

  const { error } = await supabase
    .from("djs")
    .update({ default_photo_id: photoId })
    .eq("id", djId);
  return error?.message ?? null;
}
