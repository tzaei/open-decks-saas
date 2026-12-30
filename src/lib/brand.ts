/**
 * A venue's own details, as they appear in emails and on pages: its name,
 * address and site address. Each venue has its own, so templates never write
 * them in. They write a placeholder (BRAND.site, BRAND.venueLine, …) and the
 * sender fills it in for the venue it's sending for (fillBrand), just before
 * the email goes out. An email with a placeholder left in it is never sent.
 *
 * Pure: no database, so it's fully tested.
 */

export type Brand = {
  /** "The Warehouse at the Tavern" */
  name: string;
  /** "2301 Blake St #200"; empty when the venue hasn't given one. */
  addressLine: string;
  /** "Denver"; empty when not given. */
  city: string;
  /** "https://the-warehouse.opendecks.app", no trailing slash. */
  site: string;
};

/** The placeholders templates write in place of a venue's details. */
export const BRAND = {
  name: "{{od:name}}",
  site: "{{od:site}}",
  host: "{{od:host}}",
  /** "The Warehouse at the Tavern, 2301 Blake St #200, Denver" */
  venueLine: "{{od:venue-line}}",
  /** "The Warehouse at the Tavern · 2301 Blake St #200 · Denver" */
  address: "{{od:address}}",
} as const;

const TOKEN = /\{\{od:([a-z-]+)\}\}/g;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The value each placeholder stands for. */
export function brandValues(b: Brand): Record<string, string> {
  const parts = [b.name, b.addressLine, b.city].map((p) => p.trim()).filter(Boolean);
  const site = b.site.replace(/\/+$/, "");
  return {
    name: b.name.trim(),
    site,
    host: site.replace(/^https?:\/\//, ""),
    "venue-line": parts.join(", "),
    address: parts.join(" · "),
  };
}

/**
 * Every placeholder replaced with this venue's value. `html` escapes the
 * values for HTML (a venue called "Bar & Grill" stays valid markup); text,
 * subjects and URLs-in-text take them as they are.
 */
export function fillBrand(s: string, b: Brand, opts: { html?: boolean } = {}): string {
  const values = brandValues(b);
  return s.replace(TOKEN, (whole, key: string) => {
    const v = values[key];
    if (v === undefined) return whole;
    return opts.html ? escapeHtml(v) : v;
  });
}

/** True if any placeholder is still in it: such an email must not be sent. */
export function hasPlaceholders(s: string | null | undefined): boolean {
  return Boolean(s) && /\{\{od:[a-z-]+\}\}/.test(s as string);
}
