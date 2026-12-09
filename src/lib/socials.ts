/**
 * Turning whatever someone typed into a link that actually goes somewhere.
 *
 * The sign-up form asks for "instagram.com/yourname" and people supply every
 * variation of that: the bare handle, `@handle`, the full URL, the mobile URL,
 * a share link with tracking on the end, or — the one that broke — the domain
 * and the handle run together with the slash missing. `new URL()` accepts
 * `https://instagram.comevasive303/` without complaint, because
 * `instagram.comevasive303` is a syntactically fine hostname. It just isn't a
 * real one, so the link 404'd at DNS and the DJ's Instagram button went
 * nowhere.
 *
 * So a hostname being *parseable* is not the test. The test is whether it is
 * one of the hosts that platform actually uses.
 */

export type SocialPlatform =
  | "instagram"
  | "soundcloud"
  | "youtube"
  | "twitch"
  | "tiktok"
  | "spotify"
  | "website";

type Spec = {
  /** Hosts this platform really serves from, including short-link domains. */
  hosts: string[];
  /** Where a bare handle gets appended. */
  base: string;
  /**
   * Hosts whose paths are opaque tokens rather than handles.
   *
   * A share shortener's path means nothing on the main domain, so these are
   * never rewritten — `on.soundcloud.com/XjUM9u…` is a working link and
   * `soundcloud.com/XjUM9u…` is a 404.
   */
  shorteners?: string[];
};

/**
 * First path segments that are a section of the site, not somebody's handle.
 *
 * Without this, `youtube.com/watch` would be treated as a username and
 * rewritten into `youtube.com/@watch`.
 */
const SECTION =
  /^(p|reel|reels|tv|stories|channel|c|user|watch|playlist|embed|shorts|artist|album|track|search|sets|discover)$/i;

const SPECS: Record<Exclude<SocialPlatform, "website">, Spec> = {
  instagram: {
    hosts: ["instagram.com", "www.instagram.com", "m.instagram.com"],
    base: "https://instagram.com/",
  },
  soundcloud: {
    // `on.soundcloud.com` is their share shortener and resolves fine — it must
    // survive, or every link copied from the mobile app gets rewritten into a
    // profile URL that doesn't exist.
    hosts: [
      "soundcloud.com",
      "www.soundcloud.com",
      "m.soundcloud.com",
      "on.soundcloud.com",
    ],
    base: "https://soundcloud.com/",
    shorteners: ["on.soundcloud.com"],
  },
  youtube: {
    hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"],
    base: "https://youtube.com/@",
    shorteners: ["youtu.be"],
  },
  twitch: {
    hosts: ["twitch.tv", "www.twitch.tv", "m.twitch.tv"],
    base: "https://twitch.tv/",
  },
  tiktok: {
    hosts: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "m.tiktok.com"],
    base: "https://tiktok.com/@",
    shorteners: ["vm.tiktok.com"],
  },
  spotify: {
    hosts: ["open.spotify.com", "spotify.com", "www.spotify.com"],
    base: "https://open.spotify.com/search/",
  },
};

/** Everything after the scheme, with the noise people paste taken off. */
function stripScheme(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, "");
}

/**
 * Pull a usable handle out of a mangled value.
 *
 * The run-together case is the reason this exists: `instagram.comevasive303`
 * has the platform's own domain sitting at the front of it, so removing that
 * prefix leaves exactly the handle the DJ meant to type.
 */
function handleFrom(value: string, spec: Spec): string {
  let rest = stripScheme(value).replace(/^www\./i, "");

  for (const host of [...spec.hosts].sort((a, b) => b.length - a.length)) {
    const bare = host.replace(/^www\./, "");
    if (rest.toLowerCase().startsWith(bare)) {
      rest = rest.slice(bare.length);
      break;
    }
  }

  return rest.replace(/^[/@]+/, "").replace(/\/+$/, "");
}

/**
 * A link that resolves, or null if there is nothing usable in there.
 *
 * A value already pointing at one of the platform's real hosts is returned as
 * it stands — deep links, share shorteners and query strings all mean
 * something to the platform, and rewriting them into a guessed profile URL
 * loses more than it fixes. Only a value whose host is *not* real gets rebuilt.
 */
export function canonicalSocial(
  platform: SocialPlatform,
  raw: string,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // A website is whatever they say it is; there is no canonical host to check.
  if (platform === "website") {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const u = new URL(withScheme);
      return u.hostname.includes(".") ? u.toString() : null;
    } catch {
      return null;
    }
  }

  const spec = SPECS[platform];

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withScheme);
    const host = u.hostname.toLowerCase();

    if (spec.hosts.includes(host)) {
      // A shortener's path is an opaque token — never touch it.
      if (spec.shorteners?.includes(host)) return u.toString();

      const segments = u.pathname.split("/").filter(Boolean);

      // Tracking or deep-link parameters mean something to the platform.
      if (u.search) return u.toString();

      // More than one segment is a section of the site, not a profile.
      if (segments.length > 1) return u.toString();

      if (segments.length === 1) {
        const seg = segments[0]!;
        // `youtube.com/watch` is not a person called "watch".
        if (SECTION.test(seg)) return u.toString();
        // A real host with a single handle segment still has to be rebuilt:
        // `tiktok.com/brose.mp3` parses perfectly and goes nowhere, because
        // TikTok profiles live at `/@handle`. This is where the missing `@`
        // gets put back, and where a trailing slash comes off.
        return spec.base + seg.replace(/^@+/, "");
      }
    }
  } catch {
    // Not parseable at all; fall through and treat the whole thing as a handle.
  }

  const handle = handleFrom(trimmed, spec);
  if (!handle) return null;
  // A handle with a space or another slashed segment isn't a handle.
  if (/\s/.test(handle)) return null;

  return spec.base + handle;
}
