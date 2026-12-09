import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { resolvePoster } from "@/lib/post-data";
import { posterPng } from "@/lib/post-render";
import { POST_SIZES, type PostSize } from "@/lib/post-templates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * A competitor's own poster, rendered on demand.
 *
 * Token-gated rather than admin-gated: the kit link *is* the credential, and
 * it can only ever render the dj-spotlight template for the one competitor
 * the token belongs to — never an arbitrary subject, which is what keeps the
 * admin renderer's warning about defacement from applying here.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; size: string }> },
) {
  if (!isSupabaseConfigured()) return new Response("Not connected", { status: 503 });

  const { token, size } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response("Not found", { status: 404 });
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
    .eq("kit_token", token)
    .maybeSingle();

  if (error || !dj || dj.status === "draft") {
    return new Response("Not found", { status: 404 });
  }

  // Three looks per size, so a competitor whose photo has a face on the
  // right isn't stuck with the composition that puts type on the right.
  const variant = Math.min(
    4,
    Math.max(0, Number(new URL(request.url).searchParams.get("v") ?? 0) || 0),
  );

  const content = await resolvePoster({
    template: "dj",
    size: size as PostSize,
    subject: dj.id,
    variant,
  });

  if (POST_SIZES[size as PostSize].animated && !content.s2) {
    return new Response("Unknown size", { status: 400 });
  }

  return new Response(new Uint8Array(await posterPng(content)), {
    headers: {
      "content-type": "image/png",
      "content-disposition": `inline; filename="open-decks-${dj.slug}-${size}-${variant + 1}.png"`,
      // Same reasoning as the studio: live standings, short private cache so
      // reopening a size doesn't re-render on a cold function.
      // Season 2's posters are evergreen (no dates, no standings), so a day
      // is safe and saves the renders; a new photo shows up by tomorrow.
      "cache-control": content.s2
        ? "public, max-age=86400, stale-while-revalidate=604800"
        : "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
