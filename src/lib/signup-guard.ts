/**
 * Keeps scripts out of the draw.
 *
 * In November someone sent ~40 fake entries through the sign-up form from a
 * rotating proxy network: throwaway addresses, curl and python, probes named
 * "Canary". Real entries look nothing like that, so the form now turns away:
 *  - addresses at throwaway-mail services;
 *  - requests from scripting tools rather than a browser;
 *  - a flood: more than MAX_PER_HOUR entries site-wide in an hour (the real
 *    busiest hour, a draw night, was 22; dozens more is still fine).
 *
 * No limit per connection: on a show night dozens of DJs sign up on the
 * venue's one wifi, and a script just rotates addresses anyway.
 *
 * Pure checks here; the counts are read by the sign-up action. Each refusal
 * says something a real person can act on, and never which rule caught them.
 */

export const MAX_PER_HOUR = 200;

/** Throwaway-mail services, including the one used in the November probe. */
const DISPOSABLE = new Set([
  "euploading.com",
  "example.com",
  "example.org",
  "example.net",
  "example.invalid",
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "sharklasers.com",
  "grr.la",
  "10minutemail.com",
  "10minutemail.net",
  "temp-mail.org",
  "tempmail.com",
  "tempmail.net",
  "tempmailo.com",
  "throwawaymail.com",
  "yopmail.com",
  "yopmail.net",
  "getnada.com",
  "nada.email",
  "trashmail.com",
  "dispostable.com",
  "maildrop.cc",
  "mailnesia.com",
  "mintemail.com",
  "fakeinbox.com",
  "emailondeck.com",
  "mohmal.com",
  "moakt.com",
  "burnermail.io",
  "spamgourmet.com",
  "mail.tm",
  "inboxkitten.com",
  "tmpmail.org",
  "tmail.ws",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (!domain) return false;
  if (DISPOSABLE.has(domain)) return true;
  // Reserved test domains never receive mail.
  return /\.(invalid|test|example|localhost)$/.test(domain);
}

/** Scripting tools and empty agents; any real phone or computer browser passes. */
export function isScriptAgent(agent: string | null | undefined): boolean {
  const a = (agent ?? "").trim();
  if (!a) return true;
  return /\b(curl|wget|python-requests|python-urllib|aiohttp|httpx|go-http-client|okhttp|node-fetch|undici|axios|java\/|libwww-perl|httpie|postmanruntime|insomnia|scrapy|headlesschrome|phantomjs)\b/i.test(a);
}

export type GuardCounts = { lastHour: number };

/**
 * Test-probe names: "Canary 7016 HdrProbe", "Canary Tester", "NameTest5597".
 * Whole words only, so a DJ called "Testarossa" or "Probes" still gets in.
 */
export function looksLikeProbe(...names: (string | null | undefined)[]): boolean {
  return names.some((n) => /(^|[^a-z])(canary|probe|hdrprobe|selftest|nametest|tester)([^a-z]|$)|canary\d|test\d{3,}/i.test(n ?? ""));
}

/** Why an entry is refused, or null to let it through. */
export function signupBlocked(
  input: { email: string; agent: string | null; names?: (string | null | undefined)[] },
  counts: GuardCounts,
): string | null {
  if (looksLikeProbe(...(input.names ?? []))) {
    return "Something went wrong sending your entry. Please try again from your phone's browser.";
  }
  if (isDisposableEmail(input.email)) {
    return "Please use your real email address. We send your draw news there.";
  }
  if (isScriptAgent(input.agent)) {
    return "Something went wrong sending your entry. Please try again from your phone's browser.";
  }
  if (counts.lastHour >= MAX_PER_HOUR) {
    return "Lots of entries right now. Please try again in a few minutes.";
  }
  return null;
}
