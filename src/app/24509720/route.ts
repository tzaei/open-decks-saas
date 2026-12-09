import { BRIEF_HTML } from "./brief";

/**
 * The challenger-rounds brief, on an unguessable path.
 *
 * A route handler rather than a page: the brief is a finished document with
 * its own type and palette, and running it through the site's layout would
 * fight both. It is served whole, exactly as written.
 *
 * Not linked from anywhere, not in the sitemap, and told not to be indexed.
 * That is obscurity rather than security — anyone who has the URL can read it,
 * which is the point, because the person who needs it has no account here.
 */
export const dynamic = "force-static";

export async function GET() {
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#0b0b0e">
${BRIEF_HTML}
</html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        // Belt and braces with the meta tag: a crawler that ignores one
        // usually honours the other.
        "x-robots-tag": "noindex, nofollow, noarchive",
        // Short cache. The brief changes as answers come back, and a stale
        // copy of an operations document is worse than a slow one.
        "cache-control": "public, max-age=60",
      },
    },
  );
}
