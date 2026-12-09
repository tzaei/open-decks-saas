import { readEmailArt } from "@/lib/crypto";
import { bannerPng, BANNER_HEIGHT, BANNER_WIDTH } from "@/lib/email-art";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The headline picture at the top of an email.
 *
 * Public on purpose — it is fetched by whichever mail client the recipient
 * happens to use, and by Gmail's image proxy on their behalf, none of which
 * carry a session. What keeps it from being an open image generator is the
 * signature: the words are set by us, signed, and refused if a single
 * character of the link is altered.
 *
 * Cached hard and forever. The link contains the words, so a different banner
 * is a different URL and there is nothing that can go stale.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const spec = readEmailArt(searchParams.get("t") ?? undefined);
  if (!spec?.title) return new Response("Not found", { status: 404 });

  try {
    const png = bannerPng({
      kicker: spec.kicker || null,
      title: spec.title,
      note: spec.note || null,
    });
    return new Response(new Uint8Array(png), {
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=31536000, immutable",
        // Stated so a client laying out the message before the bytes arrive
        // reserves the right box instead of reflowing the email underneath it.
        "x-image-width": String(BANNER_WIDTH * 2),
        "x-image-height": String(BANNER_HEIGHT * 2),
      },
    });
  } catch (error) {
    console.error("email art render failed", error);
    return new Response("Render failed", { status: 500 });
  }
}
