import { getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { resolvePoster } from "@/lib/post-data";
import { posterMp4 } from "@/lib/post-video";
import { POST_SIZES, POST_TEMPLATES, type PostSize, type PostTemplate } from "@/lib/post-templates";

export const dynamic = "force-dynamic";
// Rendering ~200 frames takes well past the default ceiling.
export const maxDuration = 300;

/**
 * Renders a poster as a looping MP4: the Warehouse logo sting, a dissolve, then
 * the poster with the record turning. Stories and reels only — a feed post is a
 * still, and encoding one would just be a slower way to get the same picture.
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured()) return new Response("Not connected", { status: 503 });
  if (!(await getSuperadminUser())) return new Response("Not authorized", { status: 401 });

  const { searchParams } = new URL(request.url);
  const template = searchParams.get("template") ?? "prize";
  const size = searchParams.get("size") ?? "story";
  if (!(template in POST_TEMPLATES) || !(size in POST_SIZES)) {
    return new Response("Unknown template or size", { status: 400 });
  }
  if (!POST_SIZES[size as PostSize].animated) {
    return new Response("That size is a still", { status: 400 });
  }

  const content = await resolvePoster({
    template: template as PostTemplate,
    size: size as PostSize,
    subject: searchParams.get("subject"),
    variant: Number(searchParams.get("variant") ?? 0) || 0,
  });

  const mp4 = await posterMp4(content, {
    sting: searchParams.get("sting") !== "0",
  });

  return new Response(new Uint8Array(mp4), {
    headers: {
      "content-type": "video/mp4",
      "content-disposition": `attachment; filename="open-decks-${template}-story.mp4"`,
      "cache-control": "no-store",
    },
  });
}
