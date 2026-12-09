/**
 * What saving the Content page really changes.
 *
 * The form posts every box in the section. Only a box whose wording differs
 * from what is live now is a change; a blank box (or one put back to the
 * original words) resets an override only if there was one. The summary
 * counts those, so saving one edited line says "1 line changed" rather than
 * "1 edited, 11 back to default" for eleven boxes nobody touched.
 */
export type CopySavePlan = {
  /** Keys to store with their new wording. */
  upsert: [string, string][];
  /** Keys whose override is removed (back to the original wording). */
  reset: string[];
  /** Overrides that exist only to be cleaned up (blank or same as the original), not counted. */
  tidy: string[];
  summary: string;
};

export function planCopySave(
  submitted: Record<string, string>,
  defaults: Record<string, string>,
  existing: Map<string, string>,
): CopySavePlan {
  const upsert: [string, string][] = [];
  const reset: string[] = [];
  const tidy: string[] = [];
  for (const [key, raw] of Object.entries(submitted)) {
    if (!(key in defaults)) continue;
    // Textareas post CRLF; the defaults use LF.
    const value = raw.replace(/\r\n/g, "\n").trim();
    const original = defaults[key]!;
    const live = existing.get(key);
    if (!value || value === original) {
      if (live === undefined) continue;
      if (live === original) tidy.push(key);
      else reset.push(key);
      continue;
    }
    if (value === live) continue;
    upsert.push([key, value]);
  }
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  const parts: string[] = [];
  if (upsert.length) parts.push(`${n(upsert.length, "line")} changed`);
  if (reset.length) parts.push(`${n(reset.length, "line")} back to the original wording`);
  return {
    upsert,
    reset,
    tidy,
    summary: parts.length ? `Saved: ${parts.join(", ")}.` : "Nothing had changed, so nothing was saved.",
  };
}
