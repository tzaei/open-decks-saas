import assert from "node:assert/strict";
import test from "node:test";

/**
 * The rule `recentDuplicateSend` applies, without the database round trip:
 * a send is a repeat only when nobody on the list is new.
 */
const isRepeat = (already: string[], sending: string[]) => {
  const seen = new Set(already.map((e) => e.trim().toLowerCase()));
  return !sending.some((e) => !seen.has(e.trim().toLowerCase()));
};

test("pressing send twice on the same list is a repeat", () => {
  assert.equal(isRepeat(["a@x.com", "b@x.com"], ["a@x.com", "b@x.com"]), true);
});

test("a corrected address makes it a different send", () => {
  // The real case: two DJs' emails were wrong, fixed, and resent.
  assert.equal(isRepeat(["a@x.com", "typo@x.com"], ["a@x.com", "fixed@x.com"]), false);
});

test("one new person among many repeats still sends", () => {
  assert.equal(
    isRepeat(["a@x.com", "b@x.com", "c@x.com"], ["a@x.com", "b@x.com", "c@x.com", "new@x.com"]),
    false,
  );
});

test("case and whitespace do not create false differences", () => {
  assert.equal(isRepeat(["A@X.com"], [" a@x.com "]), true);
});

test("a smaller list of people who all already got it is a repeat", () => {
  assert.equal(isRepeat(["a@x.com", "b@x.com"], ["a@x.com"]), true);
});
