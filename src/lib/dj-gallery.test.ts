import assert from "node:assert/strict";
import test from "node:test";

import { pickPhoto, resolveGallery, type DjPhoto } from "./dj-gallery.ts";

const at = (id: string, iso: string, source: "venue" | "own" = "venue"): DjPhoto => ({
  id,
  djId: "dj",
  ref: `press:${id}`,
  source,
  sourceName: null,
  createdAt: iso,
});

const AUG = at("aug", "2026-08-06T02:00:00Z");
const SEP = at("sep", "2026-09-03T02:00:00Z");
const OWN = at("own", "2026-08-01T02:00:00Z", "own");

test("newest first, so the most recent upload leads by itself", () => {
  const g = resolveGallery([AUG, OWN, SEP], null);
  assert.deepEqual(g.photos.map((p) => p.id), ["sep", "aug", "own"]);
  assert.equal(g.leadId, "sep");
});

test("a chosen default beats the newest", () => {
  // The whole point of being able to change it: a manager prefers the August
  // shot, and uploading a September one must not quietly override that.
  const g = resolveGallery([AUG, SEP], "aug");
  assert.equal(g.leadId, "aug");
});

test("adding a photo never removes one", () => {
  const before = resolveGallery([AUG, OWN], null);
  const after = resolveGallery([AUG, OWN, SEP], null);
  for (const p of before.photos) {
    assert.ok(after.photos.some((q) => q.id === p.id), `${p.id} survived`);
  }
  assert.equal(after.photos.length, 3);
});

test("a default that has been deleted falls back to the newest", () => {
  // Rather than leaving the competitor with no picture at all.
  const g = resolveGallery([AUG, SEP], "gone");
  assert.equal(g.leadId, "sep");
});

test("a competitor with no photographs has no lead, and does not crash", () => {
  const g = resolveGallery([], "anything");
  assert.deepEqual(g.photos, []);
  assert.equal(g.leadId, null);
});

test("the competitor's own upload can lead if somebody picks it", () => {
  const g = resolveGallery([AUG, SEP, OWN], "own");
  assert.equal(g.leadId, "own");
  assert.equal(g.photos.find((p) => p.id === "own")!.source, "own");
});

test("only the sign-up form can produce an unmarked photograph", () => {
  // The venue never uploads a competitor's photograph on their behalf, so
  // every venue-sourced picture is marked and the only clean ones are the DJ's
  // own submission. This is the invariant the route reads to decide whether to
  // stamp, so it is worth stating as a test rather than a comment.
  const staff = at("staff", "2026-09-03T02:00:00Z", "venue");
  const theirs = at("theirs", "2026-08-01T02:00:00Z", "own");
  const g = resolveGallery([staff, theirs], null);

  const marked = (p: DjPhoto) => p.source === "venue";
  assert.equal(marked(g.photos.find((p) => p.id === "staff")!), true);
  assert.equal(marked(g.photos.find((p) => p.id === "theirs")!), false);
});

test("versioned links follow the lead, a real id pins one photo", () => {
  const uuid = "44b39061-7491-430f-9037-434fc1b7cb68";
  const pinned = { ...AUG, id: uuid };
  const g = resolveGallery([pinned, SEP], null);

  // Every link already sitting in an inbox is one of these, and they must
  // keep meaning "this competitor's picture" rather than a fixed file.
  assert.equal(pickPhoto(g, "press")?.id, "sep");
  assert.equal(pickPhoto(g, "press-v4")?.id, "sep");

  // A share poster pins one so it cannot shift when the default moves.
  assert.equal(pickPhoto(g, `p${uuid}`)?.id, uuid);

  // Anything not id-shaped falls back to the lead rather than erroring; the
  // route rejects malformed segments before they ever reach here.
  assert.equal(pickPhoto(g, "nonsense")?.id, "sep");

  // An id for a photograph on somebody else's gallery is not found.
  assert.equal(pickPhoto(g, "p00000000-0000-0000-0000-000000000000"), null);
});
