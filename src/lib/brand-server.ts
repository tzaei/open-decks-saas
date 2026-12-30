import "server-only";

import { Resend } from "resend";

import { fillBrand, hasPlaceholders, type Brand } from "./brand.ts";
import { findVenueById, requestVenue, scopedVenueId, type Venue } from "./venue-lookup";

/**
 * A venue's public site address: its own domain if it has one (Pro), else its
 * address on the platform. Before the platform domain is bought, the address
 * set for this deployment (NEXT_PUBLIC_SITE_URL).
 */
export function venueSiteUrl(v: Pick<Venue, "slug" | "customDomain">): string {
  if (v.customDomain) return `https://${v.customDomain}`;
  const platform = process.env.PLATFORM_DOMAIN?.trim();
  if (platform) return `https://${v.slug}.${platform}`;
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (site) return site.replace(/\/+$/, "");
  throw new Error("No site address: set PLATFORM_DOMAIN or NEXT_PUBLIC_SITE_URL");
}

export function brandOf(v: Venue): Brand {
  return { name: v.name, addressLine: v.addressLine, city: v.city, site: venueSiteUrl(v) };
}

/** The venue this work is for: a platform job's (asVenue), else the request's. */
async function venueHere(): Promise<Venue> {
  const scoped = scopedVenueId();
  const v = scoped ? await findVenueById(scoped) : await requestVenue();
  if (!v) throw new Error("No venue for this email");
  return v;
}

/** This venue's details, for filling in templates. */
export async function venueBrand(): Promise<Brand> {
  return brandOf(await venueHere());
}

/** A rendered page or preview, with this venue's details filled in. */
export async function brandedHtml(html: string): Promise<string> {
  return fillBrand(html, await venueBrand(), { html: true });
}

type SendArgs = Parameters<Resend["emails"]["send"]>[0];

/**
 * The email sender every send goes through. Fills in the venue's details
 * (name, address, site address) for the venue it's sending for, and refuses
 * to send anything with a placeholder left in it: better no email than one
 * pointing at the wrong venue, or at nothing.
 */
export function brandedResend(apiKey: string) {
  const resend = new Resend(apiKey);
  return {
    emails: {
      async send(args: SendArgs) {
        const brand = await venueBrand();
        const a = args as SendArgs & { html?: string; text?: string; subject?: string };
        const filled = {
          ...a,
          subject: a.subject === undefined ? undefined : fillBrand(a.subject, brand),
          html: a.html === undefined ? undefined : fillBrand(a.html, brand, { html: true }),
          text: a.text === undefined ? undefined : fillBrand(a.text, brand),
        } as SendArgs;
        const f = filled as { html?: string; text?: string; subject?: string };
        if (hasPlaceholders(f.subject) || hasPlaceholders(f.html) || hasPlaceholders(f.text)) {
          return { data: null, error: { name: "validation_error", message: "Email still has a placeholder in it; not sent." } } as Awaited<ReturnType<Resend["emails"]["send"]>>;
        }
        return resend.emails.send(filled);
      },
    },
  };
}

/** For a page that shows email previews: fills each one in as this venue, without waiting again. */
export async function htmlFiller(): Promise<(html: string) => string> {
  const brand = await venueBrand();
  return (html: string) => fillBrand(html, brand, { html: true });
}
