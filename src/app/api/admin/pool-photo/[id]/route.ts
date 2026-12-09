import { getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { readPressOriginal } from "@/lib/storage";
import { watermarkedPhoto } from "@/lib/watermark";

export const maxDuration = 30;

/**
 * A pooled photograph, watermarked, for the person assigning it.
 *
 * The originals are unwatermarked pictures of people who have not been told
 * they are online yet, so there is no route that serves one. Even the admin
 * preview goes through the same mark the public pages use — the same opacity,
 * the same grid, the same corner logo — so what a manager approves is exactly
 * what a competitor will see, and a screenshot of this page is no more useful
 * to anybody than the live page is.
 *
 * Superadmin only, and never cached: an unassigned photograph should not sit
 * in an edge cache after it has been assigned or deleted.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) return new Response("Not connected", { status: 503 });
  if (!(await getSuperadminUser())) return new Response("Not authorized", { status: 403 });

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Bad id", { status: 400 });

  const supabase = createSupabaseAdminClient();
  const { data: row } = await supabase
    .from("press_photo_pool")
    .select("original_ref, source_ref")
    .eq("id", id)
    .maybeSingle();
  if (!row) return new Response("Not found", { status: 404 });

  /*
   * `?editor=1`: the untouched upload, upright and at most 1400px, for the
   * photo editor to frame. Unmarked because the editor has to show the whole
   * picture beyond the 4:5 frame, which the mark can't cover. Still
   * superadmin only and never cached; the public only ever sees the marked
   * frame.
   */
  if (new URL(request.url).searchParams.get("editor") === "1") {
    const upload = await readPressOriginal(((row.source_ref as string | null) ?? row.original_ref) as string);
    if (!upload) return new Response("Not found", { status: 404 });
    const { editorPreview } = await import("@/lib/photo-edit");
    const jpeg = await editorPreview(upload.bytes);
    return new Response(new Uint8Array(jpeg), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, no-store" },
    });
  }

  const original = await readPressOriginal(row.original_ref as string);
  if (!original) return new Response("Not found", { status: 404 });

  const png = await watermarkedPhoto(original, undefined, {
    width: 800,
    caption: "OPEN DECKS AT THE WAREHOUSE",
    signature: true,
  });
  if (!png) return new Response("Could not render", { status: 500 });

  return new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "cache-control": "private, no-store",
    },
  });
}
