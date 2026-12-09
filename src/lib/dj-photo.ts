/**
 * The stand-in portrait, for competitors who haven't given us a photo yet.
 *
 * A DJ drawn at midnight goes on the board before anyone has chased them for
 * a picture, and an empty gray box makes the site look broken on exactly the
 * night it gets shared. The generated portrait fills the gap in the brand's
 * own record-label style, carrying the competitor's real initials.
 *
 * The seed is a hash of the DJ's id, not random: the same competitor shows
 * the same colorway on the grid, the standings, and their profile, across
 * every visit and every render.
 *
 * Deliberately NOT applied in the data layer: these are SVGs, and the
 * poster/share-card pipeline (satori) cannot rasterise SVG photos — feeding
 * placeholders in at the source would 500 every share card for a photoless
 * DJ. Browsers render them fine, so the fill happens only in components.
 */
/**
 * Bumped whenever the watermark itself changes.
 *
 * The route composites the mark fresh, but the image optimiser in front of it
 * caches by source URL for a day and a deploy does not clear that — so a fixed
 * watermark stayed broken on every page that renders through `next/image`
 * while the raw route served the corrected one. Changing the URL is the only
 * thing that reliably changes the answer. Bump this in the same commit as any
 * change to `watermark.ts`.
 *
 * It lives in the path rather than in a query string on purpose. Next 16
 * rejects local images with a query unless `images.localPatterns` names the
 * exact search, and naming any pattern turns local images into an allow-list
 * that every other path then has to satisfy. That config went out and 400'd
 * photographs in production while passing locally. A path segment needs no
 * configuration and cannot fail that way.
 */
export const PRESS_PHOTO_VERSION = 5;

/** The public, watermarked URL for a competitor's venue photograph. */
export function pressPhotoUrl(slug: string): string {
  return `/djs/${slug}/photo/press-v${PRESS_PHOTO_VERSION}`;
}

/**
 * The same photograph, addressed by its own id rather than by the alias.
 *
 * `press-v5` means "whichever one leads", which can become a different picture
 * at any moment, so the route may only cache it for a minute. On a page of
 * sixty faces that minute is the whole problem: every visit past it refetches
 * every thumbnail, and each one is a watermark composited on demand.
 *
 * A photograph's own id can never mean a different picture, so that URL is
 * cached for a year. Staff assigning a new lead changes the id, which changes
 * the URL, which is a cache bust that needs nobody to remember anything. Same
 * image either way: this is only how it is addressed.
 */
export function photoByIdUrl(slug: string, photoId: string): string {
  return `/djs/${slug}/photo/p${photoId}`;
}

export function djPhoto(
  dj: {
    id: string;
    stage_name: string;
    photo_url?: string | null;
    slug?: string;
    press_photo_url?: string | null;
    /** The standings view's form of the same fact — see migration 0019. */
    has_press_photo?: boolean | null;
    /**
     * The photograph staff chose to lead, when the caller has read it.
     *
     * Optional so that every existing caller keeps the alias it already used.
     * Where it is supplied the URL becomes cacheable for a year instead of a
     * minute, which on a board of sixty faces is the difference between one
     * fetch and one fetch per visit.
     */
    default_photo_id?: string | null;
  },
): string {
  // The venue's shot leads wherever a competitor appears — it was taken on a
  // real camera under the real lights, and a grid of them is the difference
  // between a line-up that looks booked and one that looks assembled from
  // whatever people had on their phones. Their own upload isn't discarded;
  // it's the second photograph on their profile.
  if ((dj.press_photo_url || dj.has_press_photo) && dj.slug) {
    // Same picture the alias resolves to, addressed so it can be cached.
    return dj.default_photo_id
      ? photoByIdUrl(dj.slug, dj.default_photo_id)
      : pressPhotoUrl(dj.slug);
  }
  if (dj.photo_url) return dj.photo_url;

  let h = 0;
  for (let i = 0; i < dj.id.length; i++) h = (h * 31 + dj.id.charCodeAt(i)) >>> 0;

  const initials =
    dj.stage_name
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9]/g, "")[0] ?? "")
      .join("")
      .slice(0, 3)
      .toUpperCase() || "DJ";

  return `/dj-placeholder/${h}-${initials}.svg`;
}
