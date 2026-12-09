import type { NextConfig } from "next";

/** Host of the Supabase project, so DJ photos can be optimised. */
const supabaseHost = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
  } catch {
    return "localhost";
  }
})();

const nextConfig: NextConfig = {
  // The dev overlay badge sits exactly where the hero's platter is cropped,
  // which makes design review harder than it needs to be.
  devIndicators: false,

  experimental: {
    // The sign-up form takes a photo and tells people 8MB is fine. Server
    // Actions cap the request body at 1MB by default, so every entry sent from
    // a phone — where a normal camera roll photo is 2–5MB — was rejected by the
    // framework before `submitSignup` ran, and the browser showed a bare 500.
    // A competitor filling in a contract on their phone was told the site was
    // broken and had no way to know a smaller photo would have worked.
    //
    // The form now downscales in the browser, so real uploads land well under
    // this. The headroom is for the fallback path on any browser where the
    // canvas resize fails, and matches the 8MB the page promises plus the
    // boundary and header bytes multipart adds on top of the file itself.
    serverActions: { bodySizeLimit: "12mb" },
  },

  /**
   * Headers that actually protect something.
   *
   * They do not stop anyone reading the front-end code — nothing does, because
   * the browser has to be handed it to run it. What they do stop is the site
   * being framed inside somebody else's page and passed off as theirs, and
   * they stop a browser guessing at content types.
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Nobody embeds this site in theirs.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          // No sniffing a response into being something it is not.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Don't leak full admin URLs to anywhere a link goes.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
        ],
      },
      {
        // The admin panel should never be indexed or cached anywhere.
        source: "/admin/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },

  // The poster renderer leans on two packages the bundler can't take apart:
  // resvg ships a platform-native .node binary, and the H.264 encoder is an
  // emscripten CommonJS bundle that resolves its own .wasm at runtime. Both are
  // server-only, so they are required rather than bundled.
  serverExternalPackages: ["@resvg/resvg-js", "h264-mp4-encoder"],

  images: {
    // DJ photos are uploaded to Supabase Storage, and the image optimiser
    // refuses any remote host that isn't named here — an allow-list, so a
    // stray URL in the admin panel still can't turn this into an open proxy.
    // The exact project host, read from the same env var the app uses, rather
    // than a "*.supabase.co" wildcard: Vercel's optimiser rejects the wildcard
    // form (INVALID_IMAGE_OPTIMIZE_REQUEST) even though `next dev` accepts it,
    // so the looser pattern works locally and 400s in production.
    remotePatterns: [
      {
        protocol: "https",
        hostname: supabaseHost,
        pathname: "/storage/v1/object/public/**",
      },
    ],
    // The generated stand-in profiles are SVG; the optimiser leaves SVG alone
    // unless told otherwise, and these are files we produced ourselves.
    dangerouslyAllowSVG: true,
    // Uploads get a new file name every time (storage.ts), so a resized copy
    // can be kept for a week instead of the default four hours: far fewer
    // trips back to Storage for the same picture.
    minimumCacheTTL: 604800,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
};

export default nextConfig;
