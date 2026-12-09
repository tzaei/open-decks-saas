import "server-only";

import { resolveGallery } from "./dj-gallery";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Each DJ's lead photo id, so pages can address the exact photo.
 *
 * The public views don't carry it, so pages used to ask for "whichever photo
 * leads" (`press-v5`). The image optimiser caches that address for a week,
 * so a photo edited or replaced in the admin took up to a week to show.
 * The exact photo's address (`p<id>`) changes whenever the photo does (an
 * edit gives it a new id), so it shows at once and can still be cached for
 * good. Same rule as the photo route: the chosen lead, else the newest.
 *
 * Never throws: on any failure the rows come back as they were, and the
 * pages fall back to the old address.
 */
export async function withLeadPhotos<T extends { id: string }>(rows: T[]): Promise<(T & { default_photo_id?: string | null })[]> {
  const ids = [...new Set(rows.map((r) => r.id))];
  if (!ids.length) return rows;
  try {
    const supabase = createSupabaseAdminClient();
    const [{ data: photos, error }, { data: djs, error: djError }] = await Promise.all([
      supabase.from("dj_photos").select("id, dj_id, ref, source, source_name, created_at").in("dj_id", ids),
      supabase.from("djs").select("id, default_photo_id").in("id", ids),
    ]);
    if (error || djError) return rows;
    const chosen = new Map((djs ?? []).map((d) => [d.id as string, (d.default_photo_id as string | null) ?? null]));
    const byDj = new Map<string, NonNullable<typeof photos>>();
    for (const p of photos ?? []) {
      const list = byDj.get(p.dj_id as string) ?? [];
      list.push(p);
      byDj.set(p.dj_id as string, list);
    }
    const lead = new Map<string, string | null>();
    for (const id of ids) {
      const g = resolveGallery(
        (byDj.get(id) ?? []).map((p) => ({
          id: p.id as string,
          djId: p.dj_id as string,
          ref: p.ref as string,
          source: (p.source as "venue" | "own") ?? "venue",
          sourceName: (p.source_name as string | null) ?? null,
          createdAt: p.created_at as string,
        })),
        chosen.get(id) ?? null,
      );
      lead.set(id, g.leadId);
    }
    return rows.map((r) => (lead.get(r.id) ? { ...r, default_photo_id: lead.get(r.id) } : r));
  } catch {
    return rows;
  }
}
