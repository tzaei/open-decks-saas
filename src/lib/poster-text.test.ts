import assert from "node:assert/strict";
import test from "node:test";

import { renderableWith } from "./poster-text.ts";

/** Stand-in for the shipped faces: Latin, digits, common punctuation. */
const COVERED = /^[\x20-\x7E\u00b0]$/;

test("emoji the poster fonts cannot draw are removed", () => {
  const bio =
    "--\u{1F415} Dog Girl \u{1F43E}\u{1F43E}\u{1F43E} \u00b0\u00b0,\u{1F43E},\u00b0,\u{1F43E},\u{1F43E}\u{1F43E}\u00b0\u{1F43E}\u{1F43E}\u{1F43E}, --\u{1F415} Trap Music DJ \u{1F415} --\u{1F415} Contact: daddycollarme@gmail.com \u{1F415}\u{1F415} \u{1F415}\u{1F415}\u{1F415}";
  const out = renderableWith(bio, (c) => COVERED.test(c));

  assert.ok(!/[\u{1F400}-\u{1FAFF}]/u.test(out), "no emoji survive");
  // The words are all still there, in order.
  assert.match(out, /Dog Girl/);
  assert.match(out, /Trap Music DJ/);
  assert.match(out, /daddycollarme@gmail\.com/);
  // And the punctuation that was spacing the emoji out has gone with them.
  assert.ok(!out.includes(",,"), "no orphaned punctuation runs");
});

test("ordinary writing is left alone", () => {
  const plain =
    "21 year Colorado dj. I love to play breaks, dnb, jungle, Footwork and juke. All hard-hitting in your face beats. See you all in the dance!";
  assert.equal(renderableWith(plain, (c) => COVERED.test(c)), plain);
});

test("an ellipsis is writing, not decoration", () => {
  assert.equal(renderableWith("Wait for it... it's worth it", (c) => COVERED.test(c)), "Wait for it... it's worth it");
});

test("an email and a URL survive intact", () => {
  assert.equal(
    renderableWith("Contact: me@example.com or opendecks.taverndenver.com", (c) => COVERED.test(c)),
    "Contact: me@example.com or opendecks.taverndenver.com",
  );
});
