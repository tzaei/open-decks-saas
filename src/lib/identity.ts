/**
 * Catching one person signing up as several.
 *
 * The cheapest way to vote twice is not a bot — it is `jordynchames@gmail.com`
 * followed by `jordynchamea@gmail.com`, or the same name at a different
 * provider. The address is new, the mailbox is reachable, the code arrives, and
 * every existing check waves it through. Nothing about it looks automated,
 * because it isn't.
 *
 * So the comparison is on the *name*, not the address: strip the provider,
 * strip the parts providers ignore, and see whether we already know somebody by
 * that name.
 */

/**
 * The part of an address that identifies a person, as the mail system sees it.
 *
 * Dots and `+tags` are removed because Gmail — where most of these arrive —
 * delivers `j.chames+vote@gmail.com` and `jchames@gmail.com` to the same
 * inbox. Treating them as different people means the rule is defeated by a
 * full stop.
 */
export function localName(email: string): string {
  const at = email.trim().toLowerCase().indexOf("@");
  const local = at === -1 ? email.trim().toLowerCase() : email.trim().toLowerCase().slice(0, at);
  return local.split("+")[0]!.replace(/\./g, "");
}

/** Whether two strings differ by at most one insert, delete or substitution. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;

  // Walk both together; allow exactly one divergence, then require the rest to
  // line up. The shorter string's cursor only holds still on an insert.
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) {
      i += 1;
      j += 1;
      continue;
    }
    if (++edits > 1) return false;
    if (short.length === long.length) i += 1;
    j += 1;
  }
  return edits + (long.length - j) + (short.length - i) <= 1;
}

/**
 * Names lots of different people use: shared inboxes and role addresses
 * ("info@", "booking@", "hello@"). Two of these at different domains are two
 * businesses, not one person, so they never count as a clash.
 */
export const SHARED_NAMES = new Set([
  "info", "contact", "hello", "hi", "hey", "admin", "office", "mail", "email", "team",
  "support", "help", "sales", "press", "media", "booking", "bookings", "book", "events",
  "event", "music", "studio", "mgmt", "management", "manager", "marketing", "social",
  "inquiries", "enquiries", "enquiry", "inquiry", "general", "accounts", "billing",
  "reception", "frontdesk", "noreply", "me", "dj", "djs", "party", "parties",
]);

export type IdentityClash = {
  /** The address already on file that this one collides with. */
  existing: string;
  kind: "same-name" | "near-miss";
  reason: string;
};

/**
 * Whether an address belongs to somebody we already know.
 *
 * Deliberately not applied to short names. Below five characters an edit
 * distance of one stops meaning anything — `dan@` and `dana@` are one edit
 * apart and are obviously two people — so near-miss matching would generate
 * far more false accusations than catches. Exact name matches still count at
 * any length.
 *
 * Returns the collision rather than a boolean so the reason can be written
 * onto the record and read back by whoever reviews it.
 */
export function findIdentityClash(
  candidate: string,
  known: string[],
): IdentityClash | null {
  const name = localName(candidate);
  if (!name || SHARED_NAMES.has(name)) return null;

  for (const existing of known) {
    // The same full address is the same person coming back, not a clash.
    if (existing.trim().toLowerCase() === candidate.trim().toLowerCase()) continue;

    const other = localName(existing);
    if (!other || SHARED_NAMES.has(other)) continue;

    if (other === name) {
      return {
        existing,
        kind: "same-name",
        reason: `same name as ${existing}`,
      };
    }

    if (name.length >= 5 && other.length >= 5 && withinOneEdit(name, other)) {
      return {
        existing,
        kind: "near-miss",
        reason: `one character from ${existing}`,
      };
    }
  }

  return null;
}
