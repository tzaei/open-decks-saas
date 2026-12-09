import assert from "node:assert/strict";
import test from "node:test";

import { djPhoto, pressPhotoUrl } from "./dj-photo.ts";

const base = { id: "abc123", stage_name: "Test DJ", slug: "test-dj" };

/**
 * The venue's watermarked photograph leads, always.
 *
 * It is the one we paid for, the one carrying the mark, and the one the whole
 * licensing case rests on — if a DJ's own upload ever won by default, the
 * board would quietly fill with phone snaps and the marked photograph would
 * stop being what people see and share.
 */
test("the press photo wins whenever there is one", () => {
  assert.equal(
    djPhoto({ ...base, press_photo_url: "press://x.jpg", photo_url: "https://theirs/x.jpg" }),
    pressPhotoUrl("test-dj"),
  );
});

test("the standings view's boolean counts the same as the path", () => {
  // `standings` exposes `has_press_photo` rather than the private path.
  assert.equal(
    djPhoto({ ...base, has_press_photo: true, photo_url: "https://theirs/x.jpg" }),
    pressPhotoUrl("test-dj"),
  );
});

test("their own upload is used only when there is no press photo", () => {
  assert.equal(
    djPhoto({ ...base, photo_url: "https://theirs/x.jpg" }),
    "https://theirs/x.jpg",
  );
});

test("a generated portrait only when there is neither", () => {
  assert.match(djPhoto(base), /^\/dj-placeholder\//);
});

test("a press photo without a slug cannot be served, so it falls back", () => {
  // The route is keyed on the slug; without one there is no URL to point at.
  assert.equal(
    djPhoto({ id: "a", stage_name: "No Slug", press_photo_url: "press://x.jpg", photo_url: "https://theirs/x.jpg" }),
    "https://theirs/x.jpg",
  );
});
