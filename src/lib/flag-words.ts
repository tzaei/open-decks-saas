/**
 * A voter's flag reason, in words a manager can read out.
 *
 * The stored reason is written by the code that set it ("auto: fresh-account
 * cluster…", "duplicate-identity: …", "disposable-domain", "manual review").
 * The detail after the colon stays available; this is the headline.
 */
export function flagWords(reason: string | null | undefined, flagged: boolean): string {
  const text = (reason ?? "").trim();
  const kind = (text.includes(":") ? text.slice(0, text.indexOf(":")) : text).trim().toLowerCase();
  if (!flagged) {
    if (kind === "review" || text.startsWith("looks like")) return "Worth a look, not blocked";
    return "OK";
  }
  switch (kind) {
    case "auto":
      return "Flagged: one of several new accounts voting from one network";
    case "duplicate-identity":
      return "Flagged: looks like a copy of another voter's address";
    case "disposable-domain":
      return "Flagged: throwaway email address";
    case "voided":
      return "Flagged: votes removed in a review";
    case "manual review":
      return "Flagged by staff";
    case "":
      return "Flagged, no reason recorded";
    default:
      return "Flagged";
  }
}
