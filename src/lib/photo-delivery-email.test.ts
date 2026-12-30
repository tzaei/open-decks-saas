import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import type { PhotoDrop } from "./photo-delivery-email.ts";
import * as __photo_delivery_email from "./photo-delivery-email.ts";
const { fileName, photoLetter } = branded(__photo_delivery_email);

const ONE: PhotoDrop = {
  stageName: "DA RA",
  slug: "da-ra",
  email: "dara@example.com",
  count: 1,
  photoUrl: "https://opendecks.taverndenver.com/djs/da-ra/photo/press-v5@480",
};

const MANY: PhotoDrop = { ...ONE, stageName: "Evasive", slug: "evasive", count: 3 };

test("one photograph is never described as several", () => {
  const letter = photoLetter(ONE);
  assert.match(letter.subject, /your photo from The Warehouse at the Tavern$/);
  assert.equal(letter.banner.title, "Your photo");
  const body = letter.paragraphs.join(" ");
  assert.ok(!/\bthem\b/.test(body), "nothing plural about a single file");
  assert.ok(/a \*\*photograph\*\* of you is attached/.test(body));
});

test("several are counted, so a missing one is noticed", () => {
  const letter = photoLetter(MANY);
  assert.match(letter.subject, /your photos from The Warehouse at the Tavern$/);
  assert.equal(letter.banner.title, "Your photos");
  assert.match(letter.preheader, /^3 full size files/);
  assert.ok(letter.paragraphs.join(" ").includes("**3 photographs**"));
});

test("the permission is given without conditions", () => {
  const body = photoLetter(ONE).paragraphs.join(" ");
  assert.ok(/No credit required/.test(body));
  assert.ok(/nothing to ask us first/.test(body));
  assert.ok(/not a condition/.test(body), "tagging the venue is invited, not required");
});

test("it explains why the public copies are marked", () => {
  const body = photoLetter(ONE).paragraphs.join(" ");
  assert.ok(/watermark/.test(body));
  assert.ok(/only goes to the person in the picture/.test(body));
});

test("no em dashes in anything a competitor reads", () => {
  const l = photoLetter(MANY);
  const read = [l.subject, l.preheader, ...l.paragraphs].join(" ");
  assert.ok(!read.includes("—"), "house voice: no em dashes");
});

test("the letter points at their own page", () => {
  assert.equal(
    photoLetter(ONE).cta.url,
    "https://opendecks.taverndenver.com/djs/da-ra",
  );
});

test("a competitor with no address is reported, not invented", () => {
  const letter = photoLetter({ ...ONE, email: null, photoUrl: null });
  assert.equal(letter.to, null);
  assert.equal(letter.photo, null);
});

test("it renders as blocks the email shell can lay out", () => {
  const blocks = parseBody(photoLetter(MANY).paragraphs.join("\n\n"));
  assert.equal(blocks.filter((b) => b.kind === "heading").length, 2);
  assert.ok(blocks.some((b) => b.kind === "fine"), "the fallback line stays quiet");
});

test("file names carry the DJ, and only number when there is more than one", () => {
  assert.equal(fileName("da-ra", 0, 1, "image/jpeg"), "da-ra-open-decks.jpg");
  assert.equal(fileName("evasive", 0, 3, "image/jpeg"), "evasive-open-decks-1.jpg");
  assert.equal(fileName("evasive", 2, 3, "image/png"), "evasive-open-decks-3.png");
  assert.equal(fileName("tldr", 1, 2, "image/webp"), "tldr-open-decks-2.webp");
});
