import { test } from "node:test";
import assert from "node:assert/strict";

import { flagWords } from "./flag-words.ts";

test("stored flag reasons read as plain words", () => {
  assert.equal(
    flagWords("auto: fresh-account cluster on one network, votes under inspection", true),
    "Flagged: one of several new accounts voting from one network",
  );
  assert.equal(flagWords("duplicate-identity: same name at a different domain", true), "Flagged: looks like a copy of another voter's address");
  assert.equal(flagWords("disposable-domain", true), "Flagged: throwaway email address");
  assert.equal(flagWords("manual review", true), "Flagged by staff");
  assert.equal(flagWords(null, true), "Flagged, no reason recorded");
  assert.equal(flagWords("something new", true), "Flagged");
});

test("a note without a flag stops nobody", () => {
  assert.equal(flagWords("review: shares a name", false), "Worth a look, not blocked");
  assert.equal(flagWords("looks like a@b.com, but that address never confirmed", false), "Worth a look, not blocked");
  assert.equal(flagWords(null, false), "OK");
});
