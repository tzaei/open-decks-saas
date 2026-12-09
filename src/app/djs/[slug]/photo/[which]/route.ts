import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { photoForRequest } from "@/lib/dj-photos";
import { isPressRef, readPressOriginal } from "@/lib/storage";
import { watermarkedPhoto } from "@/lib/watermark";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * A competitor's photograph, marked.
 *
 * The venue's own shots are served only through here. The raw file stays in
 * storage behind the service role, so there is exactly one public version of a
 * press photo and it carries the mark — anyone who wants the clean one buys it.
 *
 * The DJ's own upload is served untouched: it is theirs, they supplied it, and
 * stamping somebody else's photograph with our name would be presumptuous.
 */
/**
 * How long a photograph URL may be cached.
 *
 * Two kinds of URL reach this route and they deserve opposite answers. A
 * `p<uuid>` names one specific photograph and can never mean a different
 * picture, so it is cached hard. `press-v4` means "whichever one leads", and
 * that moves the moment staff assign a new portrait — cached for a day, it
 * kept the whole board, every DJ card and every share poster showing the old
 * shot long after the new one was in place, with nothing on the site able to
 * say why.
 *
 * So the alias is cached briefly and revalidated behind the reader: a new
 * portrait shows up within the minute, and the compositing still happens once
 * per photograph rather than once per view.
 */
function cacheFor(which: string): string {
  return /^p[0-9a-f-]{36}(@\d+)?$/i.test(which)
    ? "public, max-age=31536000, immutable"
    : "public, max-age=60, stale-while-revalidate=86400";
}

/**
 * The same, for Vercel's own cache in front of this function.
 *
 * Without it every view past a browser's minute came back here, and each one
 * downloaded the full-size original from Storage to redraw it: most of the
 * project's Storage traffic. A pinned photograph is cached for good (its URL
 * can only ever mean one picture); "whichever leads" for ten minutes, served
 * stale while it refreshes, so a new portrait still shows up within minutes.
 */
function cdnCacheFor(which: string): string {
  return /^p[0-9a-f-]{36}(@\d+)?$/i.test(which)
    ? "max-age=31536000, immutable"
    : "max-age=600, stale-while-revalidate=86400";
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; which: string }> },
) {
  if (!isSupabaseConfigured()) return new Response("Not connected", { status: 503 });

  const { slug, which } = await params;
  /*
   * `press`, or `press-v3` — the version is a cache-buster in the path, and
   * means nothing to what gets rendered. See PRESS_PHOTO_VERSION.
   *
   * An optional `@360` asks for a smaller render. Email is why: the full
   * thousand-pixel plate is a two-megabyte PNG, which is right for a profile
   * page on wifi and wrong to push down a phone connection sixteen times so
   * it can be drawn at 168 pixels across in an inbox. Everything else keeps
   * asking for the full-size version, unchanged.
   */
  /*
   * Three shapes, one route.
   *
   *   press          whichever photograph currently leads
   *   press-v4       the same, the version being a cache-buster in the path
   *   p<uuid>        one specific photograph, pinned
   *
   * The version-shaped forms have always meant "this competitor's picture",
   * and thousands of them are sitting in inboxes pointing here — so they keep
   * resolving to the lead rather than to whichever row happens to be first.
   *
   * An optional `@360` asks for a smaller render. Email is why: the full
   * thousand-pixel plate is a two-megabyte PNG, which is right for a profile
   * page on wifi and wrong to push down a phone connection sixteen times so
   * it can be drawn at 168 pixels across in an inbox.
   */
  const form = /^(press(?:-v\d+)?|p[0-9a-f-]{36})(?:@(\d{2,4}))?$/i.exec(which);
  if (!form) {
    return new Response("Unknown photo", { status: 400 });
  }
  // Clamped, so the path cannot be used to ask this function for a
  // ten-thousand-pixel render.
  const width = Math.min(1000, Math.max(120, Number(form[2] ?? 1000)));

  const found = await photoForRequest(slug, form[1]!);
  if (!found) return new Response("Not found", { status: 404 });

  const { data: dj } = await createSupabaseAdminClient()
    .from("djs")
    .select("stage_name")
    .eq("slug", slug)
    .maybeSingle();

  /*
   * A competitor's own upload is served as it is.
   *
   * The mark says the venue shot it. Stamping it on a photograph the DJ took
   * and supplied would be claiming something that is not true, and it is the
   * rule the route has always followed — it just used to be implied by there
   * being only one markable slot.
   *
   * Handled before the private-bucket read, because an own upload is always a
   * plain public URL and there is nothing to read out of storage.
   */
  if (!found.watermark) {
    if (isPressRef(found.photo.ref)) {
      return new Response("Not found", { status: 404 });
    }
    const raw = await fetch(found.photo.ref).catch(() => null);
    if (!raw?.ok) return new Response("Not found", { status: 404 });
    return new Response(raw.body, {
      headers: {
        "content-type": raw.headers.get("content-type") ?? "image/jpeg",
        "cache-control": cacheFor(which),
        "vercel-cdn-cache-control": cdnCacheFor(which),
      },
    });
  }

  // The originals sit in a private bucket, so they are read through the
  // service role rather than fetched over HTTP. A photo pasted in as a plain
  // URL still works — some are hosted elsewhere — and goes down the fetch
  // path inside the watermarker.
  const source = isPressRef(found.photo.ref)
    ? await readPressOriginal(found.photo.ref)
    : found.photo.ref;
  if (!source) return new Response("Not found", { status: 404 });

  const png = await watermarkedPhoto(source, undefined, {
    width,
    // Short, because the full mark is now in the corner beside it. The old
    // caption spelled out the venue in type directly under a logo that says
    // the same thing.
    caption: `${dj?.stage_name ?? ""} · OPEN DECKS`,
    signature: true,
  });

  if (!png) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "cache-control": cacheFor(which),
      "vercel-cdn-cache-control": cdnCacheFor(which),
    },
  });
}
