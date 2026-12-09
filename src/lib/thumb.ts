/**
 * A small photograph asked for at the size it will be drawn.
 *
 * Every `<Image>` on the site used to hand its URL to Next's image optimizer,
 * which fetches it, resizes it and caches the result. For a photograph we are
 * already rendering ourselves that is a second resizer stacked on the first,
 * and it has been failing: the optimizer lambda has been throwing
 * `Cannot find module './.next/server/pages/_next/image.js'` intermittently
 * since early August. One challenger board is forty thumbnails, so a single
 * cold instance took every face on the page out at once, which is what the
 * 5xx spike on the photo route actually was.
 *
 * Our own route already renders to a requested width, so the optimizer buys
 * nothing here. Asking it for 120 pixels and marking it `unoptimized` removes
 * the hop, the failure mode, and forty optimizer invocations per page view.
 *
 * Only for small fixed-size images. A full-width portrait still goes through
 * the optimizer, where the format conversion is worth having.
 */

/** The smallest render the photo route will produce. */
const THUMB = 120;

export function thumbUrl(src: string | null | undefined, width = THUMB): string | null {
  if (!src) return null;
  // Only our own photo route understands the size suffix. Anything else, a
  // competitor's own upload on Storage or a generated placeholder, is returned
  // untouched and keeps whatever handling it already had.
  if (!/\/djs\/[^/]+\/photo\//.test(src)) return src;
  return `${src.replace(/@\d+$/, "")}@${Math.max(THUMB, Math.round(width))}`;
}

/**
 * Whether this src is one our own route renders, and can therefore skip the
 * optimizer. A Storage URL or a placeholder SVG still wants optimizing.
 */
export function isOwnPhoto(src: string | null | undefined): boolean {
  return Boolean(src && /\/djs\/[^/]+\/photo\//.test(src));
}
