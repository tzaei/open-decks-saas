/**
 * Which venue a request is for, from its web address alone.
 *
 * Pure: no database. The proxy runs it on every request and passes the
 * answer on (see docs/saas-architecture.md). A custom domain can only be
 * matched against the database, so it comes back as `{ kind: "domain" }`
 * for the caller to look up.
 */

export type VenueHost =
  /** A venue's own subdomain, or the dev venue. */
  | { kind: "venue"; slug: string }
  /** Someone's own domain (Pro): look it up by `custom_domain`. */
  | { kind: "domain"; host: string }
  /** The bare platform address: the sales site, no venue. */
  | { kind: "platform" };

export type VenueHostConfig = {
  /** e.g. "opendecks.app". Unset until the domain is bought. */
  platformDomain?: string | null;
  /** The venue for localhost, preview deploys and while there's no platform domain. */
  devVenue?: string | null;
  /**
   * A venue picked with /switch-venue, for testing many venues before the
   * platform domain exists. Only used where devVenue would be (localhost,
   * previews, no platform domain); a real venue address always wins.
   */
  switchedVenue?: string | null;
};

/** Slugs a venue can't take: they're the platform's own addresses. */
export const RESERVED_SLUGS = new Set(["www", "app", "admin", "api", "mail", "email", "help", "support", "status", "docs", "blog"]);

/** A venue slug: lowercase letters, digits and single hyphens, 3 to 40 long. */
export function isVenueSlug(s: string): boolean {
  return /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,39}$/.test(s) && !RESERVED_SLUGS.has(s);
}

/** "My Bar & Grill!" → "my-bar-grill". May still need a number added if taken. */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** Lowercase, no port, no trailing dot. Null for nothing usable. */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const host = raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return host || null;
}

const isLocal = (host: string) =>
  host === "localhost" || host.endsWith(".localhost") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === "[::1]";

export function venueFromHost(rawHost: string | null | undefined, config: VenueHostConfig): VenueHost {
  const host = normalizeHost(rawHost);
  const platform = normalizeHost(config.platformDomain ?? null);
  const switched = config.switchedVenue && isVenueSlug(config.switchedVenue) ? config.switchedVenue : null;
  const dev = switched ?? (config.devVenue && isVenueSlug(config.devVenue) ? config.devVenue : null);
  const fallback: VenueHost = dev ? { kind: "venue", slug: dev } : { kind: "platform" };

  if (!host) return fallback;

  // `<slug>.localhost` picks a venue in local development.
  if (host.endsWith(".localhost")) {
    const sub = host.slice(0, -".localhost".length);
    return isVenueSlug(sub) ? { kind: "venue", slug: sub } : fallback;
  }
  if (isLocal(host)) return fallback;

  // No platform domain yet, or a hosting preview address: everything is the dev venue.
  if (!platform || host.endsWith(".vercel.app")) return fallback;

  if (host === platform || host === `www.${platform}`) return { kind: "platform" };
  if (host.endsWith(`.${platform}`)) {
    const sub = host.slice(0, -(platform.length + 1));
    // One level only: a.b.platform is not a venue.
    return isVenueSlug(sub) ? { kind: "venue", slug: sub } : { kind: "platform" };
  }
  return { kind: "domain", host };
}

/** The request header the proxy sets. Anything a browser sends under this name is dropped. */
export const VENUE_HEADER = "x-od-venue";

/** How the proxy writes a VenueHost into the header, and how the server reads it back. */
export function encodeVenueHost(v: VenueHost): string {
  return v.kind === "venue" ? `venue:${v.slug}` : v.kind === "domain" ? `domain:${v.host}` : "platform";
}

export function decodeVenueHost(raw: string | null | undefined): VenueHost {
  if (!raw || raw === "platform") return { kind: "platform" };
  if (raw.startsWith("venue:")) {
    const slug = raw.slice(6);
    return isVenueSlug(slug) ? { kind: "venue", slug } : { kind: "platform" };
  }
  if (raw.startsWith("domain:")) {
    const host = normalizeHost(raw.slice(7));
    return host ? { kind: "domain", host } : { kind: "platform" };
  }
  return { kind: "platform" };
}

/** The cookie /switch-venue sets (testing only, see switchedVenue). */
export const SWITCH_COOKIE = "od-venue";
