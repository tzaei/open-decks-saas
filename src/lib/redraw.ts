/**
 * Drawing someone who was put back in the hat.
 *
 * "Back to the hat" (On the board → More) takes a DJ off the board by marking
 * their profile withdrawn and unlinking their entry; it promises their
 * profile, photo and links are kept for when they're drawn again. This is the
 * other half of that promise: the draw looks for that withdrawn profile and
 * brings it back, instead of making a second DJ called "kaleido-2" next to a
 * withdrawn "kaleido" and emailing them a second "you're on the board".
 *
 * Plain data in, plain data out, so it is pinned by node:test.
 */

export type ProfileCandidate = {
  id: string;
  slug: string;
  stage_name: string;
  booking_email: string | null;
  status: string;
  season: number | null;
  updated_at?: string | null;
};

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/**
 * The withdrawn profile of this season with the entry's email, newest first.
 * Only "withdrawn" counts: that is what Back to the hat leaves behind. A DJ
 * who was knocked out (eliminated) or is still in is never reused.
 */
export function returnedProfileFor(
  entry: { email: string | null; season: number },
  djs: readonly ProfileCandidate[],
): ProfileCandidate | null {
  const email = norm(entry.email);
  if (!email) return null;
  const hits = djs
    .filter((d) => d.status === "withdrawn" && d.season === entry.season && norm(d.booking_email) === email)
    .sort((a, b) => Date.parse(b.updated_at ?? "") - Date.parse(a.updated_at ?? "") || 0);
  return hits[0] ?? null;
}
