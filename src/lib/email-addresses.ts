/**
 * Turning a hand-typed list into addresses.
 *
 * Deliberately in its own module with no `server-only` import, so it can be
 * unit tested directly. This is the function standing between a mistyped
 * address in the admin composer and a message arriving at a stranger's inbox,
 * which makes it exactly the thing that should have tests rather than a
 * reassuring comment.
 */
export function parseAddresses(raw: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const piece of raw.split(/[\s,;]+/)) {
    const email = piece.trim().toLowerCase();
    if (!email) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    // Deliberately loose: the job here is to catch a typo like a missing @,
    // not to adjudicate RFC 5322. Anything malformed enough to matter is
    // rejected by the mail provider and reported back as a failed send.
    if (/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(email)) valid.push(email);
    else invalid.push(piece.trim());
  }

  return { valid, invalid };
}
