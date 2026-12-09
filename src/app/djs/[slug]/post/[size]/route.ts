import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { resolvePoster } from "@/lib/post-data";
import { posterPng } from "@/lib/post-render";
import { POST_SIZES, type PostSize } from "@/lib/post-templates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * A competitor's share graphic, public and keyed on their slug.
 *
 * Deliberately not the `/kit/<token>` route. That token is the DJ's own
 * credential — putting it on a public page to render an image would hand every
 * visitor a permanent private link. Everything this poster shows (name, photo,
 * city, genres, rank) is already on the page around it, so there is nothing to
 * gate; the token buys nothing here and costs the DJ their private link.
 *
 * Draft competitors are unreachable, same as the profile page itself.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string; size: string }> },
) {
  if (!isSupabaseConfigured()) return new Response("Not connected", { status: 503 });

  const { slug, size } = await params;
  // The story size is Season 1's animated cut and isn't served here; Season
  // 2's posters are stills in every size, so a story is checked once the
  // competitor's season is known (below).
  if (!(size in POST_SIZES)) {
    return new Response("Unknown size", { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: dj, error } = await supabase
    .from("djs")
    .select("id, slug, stage_name, status")
    .eq("slug", slug)
    .maybeSingle();

  if (error || !dj || dj.status === "draft") {
    return new Response("Not found", { status: 404 });
  }

  // Five compositions per size. Three dress the frame; the last two strip it
  // back to the photograph and the name — D sets the type low, E sets it high
  // and right, for a subject standing low in their own picture.
  const query = new URL(request.url).searchParams;
  const variant = Math.min(4, Math.max(0, Number(query.get("v") ?? 0) || 0));

  // Which photograph. A `p<uuid>` names one row in their gallery; `own` and
  // `press` are the old two-slot names, still honored because links carrying
  // them are already out there. Anything unrecognized falls to the venue's
  // shot, which is the one every competitor now has.
  const asked = query.get("photo") ?? "press";
  const photo = /^(own|press|p[0-9a-f-]{36})$/i.test(asked) ? asked : "press";

  const content = await resolvePoster({
    template: "dj",
    size: size as PostSize,
    subject: dj.id,
    variant,
    photo,
  });

  if (POST_SIZES[size as PostSize].animated && !content.s2) {
    return new Response("Unknown size", { status: 400 });
  }

  return new Response(new Uint8Array(await posterPng(content)), {
    headers: {
      "content-type": "image/png",
      "content-disposition": `inline; filename="open-decks-${dj.slug}-${photo}-${variant + 1}.png"`,
      // An hour, not ten minutes. Every expiry is another five seconds of
      // satori and resvg, and with stale-while-revalidate behind it a busy
      // poster was regenerating six times an hour for a rank chip that rarely
      // moves. Stale by up to an hour is a fair price for not spending the
      // month's CPU on redrawing the same picture.
      // Season 2's posters are evergreen (no dates, no standings), so a day
      // is safe and saves the renders; a new photo shows up by tomorrow.
      "cache-control": content.s2
        ? "public, max-age=86400, stale-while-revalidate=604800"
        : "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
