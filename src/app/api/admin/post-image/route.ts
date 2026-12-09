import { getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { resolvePoster } from "@/lib/post-data";
import { posterPng } from "@/lib/post-render";
import { POST_SIZES, POST_TEMPLATES, type PostSize, type PostTemplate } from "@/lib/post-templates";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Renders a poster as a PNG from live competition data.
 *
 * Admin-gated: it reads the standings and the roster, and a public image
 * endpoint that renders arbitrary subjects is a defacement waiting to happen.
 */
export async function GET(request: Request) {
  if (!isSupabaseConfigured()) return new Response("Not connected", { status: 503 });
  if (!(await getSuperadminUser())) return new Response("Not authorized", { status: 401 });

  const { searchParams } = new URL(request.url);
  const template = searchParams.get("template") ?? "prize";
  const size = searchParams.get("size") ?? "feed";
  if (!(template in POST_TEMPLATES) || !(size in POST_SIZES)) {
    return new Response("Unknown template or size", { status: 400 });
  }

  const content = await resolvePoster({
    template: template as PostTemplate,
    size: size as PostSize,
    subject: searchParams.get("subject"),
    variant: Number(searchParams.get("variant") ?? 0) || 0,
  });

  return new Response(new Uint8Array(await posterPng(content)), {
    headers: {
      "content-type": "image/png",
      // Live data, so it can't be cached for long — but the studio re-requests
      // the same poster constantly while someone flips between sizes and
      // arrangements, and each of those is a fresh render on a cold function.
      // A short private cache makes going back to a variant instant without
      // ever showing a standing that is more than a minute stale.
      "cache-control": "private, max-age=60",
    },
  });
}
