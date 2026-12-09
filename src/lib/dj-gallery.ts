/**
 * A competitor's photographs, and which one leads.
 *
 * There used to be two slots and assigning a third meant losing one. These are
 * rows now, so a DJ shot on three nights keeps all three, and which one leads
 * is a decision recorded separately rather than a side effect of whichever
 * upload happened last.
 *
 * Pure ordering and selection, no database, so the rules that decide what a
 * competitor's face is can be pinned by tests.
 */

export type DjPhoto = {
  id: string;
  djId: string;
  /** The private original, `press:...`, or a plain URL hosted elsewhere. */
  ref: string;
  /** Venue shots carry the watermark. A competitor's own upload does not. */
  source: "venue" | "own";
  sourceName: string | null;
  createdAt: string;
};

export type Gallery = {
  photos: DjPhoto[];
  /** The one that leads, or null when the competitor has none at all. */
  leadId: string | null;
};

/**
 * Newest first, with the lead resolved.
 *
 * A null `defaultPhotoId` means nobody has chosen, and the newest wins — which
 * is what "the most recent upload is the default" means in practice, and it
 * stays true for the next upload without anything having to be set.
 */
export function resolveGallery(
  photos: DjPhoto[],
  defaultPhotoId: string | null,
): Gallery {
  const ordered = [...photos].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  // A chosen default that no longer exists falls back to the newest rather
  // than leaving the competitor with no picture at all.
  const chosen = ordered.find((p) => p.id === defaultPhotoId);
  return { photos: ordered, leadId: chosen?.id ?? ordered[0]?.id ?? null };
}

/** The photo an id-shaped URL segment is asking for, or the lead. */
export function pickPhoto(gallery: Gallery, which: string): DjPhoto | null {
  const byId = /^p([0-9a-f-]{36})$/i.exec(which);
  if (byId) return gallery.photos.find((p) => p.id === byId[1]) ?? null;
  return gallery.photos.find((p) => p.id === gallery.leadId) ?? null;
}
