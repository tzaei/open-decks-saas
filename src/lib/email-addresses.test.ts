import { strict as assert } from "node:assert";
import { test } from "node:test";

import { parseAddresses } from "./email-addresses.ts";

test("splits on commas, spaces, semicolons and newlines", () => {
  const { valid, invalid } = parseAddresses(
    "a@x.com, b@x.com; c@x.com\nd@x.com e@x.com",
  );
  assert.deepEqual(valid, ["a@x.com", "b@x.com", "c@x.com", "d@x.com", "e@x.com"]);
  assert.deepEqual(invalid, []);
});

test("lowercases and de-duplicates so nobody is mailed twice", () => {
  const { valid } = parseAddresses("Sam@X.com, sam@x.com, SAM@X.COM");
  assert.deepEqual(valid, ["sam@x.com"]);
});

test("rejects anything that isn't an address rather than passing it through", () => {
  const { valid, invalid } = parseAddresses("good@x.com, nope, also-bad@, @bad.com");
  assert.deepEqual(valid, ["good@x.com"]);
  assert.deepEqual(invalid, ["nope", "also-bad@", "@bad.com"]);
});

test("a bare domain with no TLD is refused", () => {
  const { valid, invalid } = parseAddresses("someone@localhost");
  assert.deepEqual(valid, []);
  assert.deepEqual(invalid, ["someone@localhost"]);
});

test("empty and whitespace-only input yields nobody", () => {
  for (const input of ["", "   ", "\n\n", " , ; "]) {
    const { valid, invalid } = parseAddresses(input);
    assert.deepEqual(valid, [], `input ${JSON.stringify(input)} produced recipients`);
    assert.deepEqual(invalid, []);
  }
});

/**
 * The one that matters most. A single malformed entry must surface as invalid
 * so the send is refused outright — never silently dropped, leaving the rest
 * of the list mailed under a headcount the staff member never agreed to.
 */
test("one bad address in a good list is reported, not skipped", () => {
  const { valid, invalid } = parseAddresses("a@x.com, oops, b@x.com");
  assert.deepEqual(valid, ["a@x.com", "b@x.com"]);
  assert.deepEqual(invalid, ["oops"]);
  assert.ok(invalid.length > 0, "caller must be able to refuse the whole send");
});
