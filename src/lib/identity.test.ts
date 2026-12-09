import assert from "node:assert/strict";
import test from "node:test";

import { findIdentityClash, localName } from "./identity.ts";

test("a provider's own aliases resolve to one name", () => {
  assert.equal(localName("j.chames+vote@gmail.com"), "jchames");
  assert.equal(localName("JChames@Gmail.com"), "jchames");
  assert.equal(localName("jordynchames@icloud.com"), "jordynchames");
});

test("the same name at another provider is a clash", () => {
  const clash = findIdentityClash("jordynchames@icloud.com", [
    "jordynchames@gmail.com",
  ]);
  assert.equal(clash?.kind, "same-name");
  assert.equal(clash?.existing, "jordynchames@gmail.com");
});

test("a one-character typo is a clash", () => {
  // The pair that prompted this: chames vs chamea, same provider.
  const clash = findIdentityClash("jordynchamea@gmail.com", [
    "jordynchames@gmail.com",
  ]);
  assert.equal(clash?.kind, "near-miss");

  // Insertions and deletions count too, not just substitutions.
  assert.ok(findIdentityClash("jordynchamess@gmail.com", ["jordynchames@gmail.com"]));
  assert.ok(findIdentityClash("jordynchme@gmail.com", ["jordynchmes@gmail.com"]));
});

test("the same person coming back is not a clash", () => {
  assert.equal(findIdentityClash("a@gmail.com", ["a@gmail.com"]), null);
  assert.equal(findIdentityClash("A@Gmail.com ", ["a@gmail.com"]), null);
});

test("short names are never matched on a single edit", () => {
  // Two real people, one edit apart. Blocking this would be a false accusation.
  assert.equal(findIdentityClash("dana@gmail.com", ["dan@gmail.com"]), null);
  assert.equal(findIdentityClash("sam@gmail.com", ["sammy@gmail.com"]), null);
});

test("unrelated names pass", () => {
  assert.equal(
    findIdentityClash("marlenach37@gmail.com", [
      "jordynchames@gmail.com",
      "kiara6363@icloud.com",
    ]),
    null,
  );
  // Two edits apart is a different person, not a typo.
  assert.equal(findIdentityClash("jordynchXXX@gmail.com", ["jordynchames@gmail.com"]), null);
});

test("the same mailbox at two Apple domains is caught", () => {
  // The case this rule exists for: @me.com and @icloud.com are one inbox.
  const clash = findIdentityClash("jamie.grittner@icloud.com", [
    "jamie.grittner@me.com",
  ]);
  assert.equal(clash?.kind, "same-name");

  // And the dotless spelling of the same address.
  assert.ok(findIdentityClash("jamiegrittner@icloud.com", ["jamie.grittner@me.com"]));
  assert.ok(findIdentityClash("jamie.grittner+od@gmail.com", ["jamiegrittner@me.com"]));
});

/**
 * The bar a collision has to clear before it flags anybody.
 *
 * Mirrors the check in the vote route: a look-alike address only counts as a
 * second identity if that address confirmed itself and cast a vote. A typo
 * cannot do either — `gmail.con` receives no mail — so correcting your own
 * address is not a duplicate.
 */
const isRealDuplicate = (other: { verified: boolean; votes: number }) =>
  other.verified && other.votes > 0;

test("a corrected typo is not a duplicate", () => {
  // finchxavier21@gmail.con was never deliverable, so it never confirmed.
  assert.equal(isRealDuplicate({ verified: false, votes: 0 }), false);
});

test("an address that confirmed but never voted is not a duplicate", () => {
  assert.equal(isRealDuplicate({ verified: true, votes: 0 }), false);
});

test("one person with two live mailboxes still counts", () => {
  // jamie.grittner@me.com and @icloud.com: the first confirmed and voted.
  assert.equal(isRealDuplicate({ verified: true, votes: 1 }), true);
});

test("shared role addresses (info@, booking@) at different domains are different people", () => {
  assert.equal(findIdentityClash("info@partywithstag.com", ["info@anniesellick.com"]), null);
  assert.equal(findIdentityClash("booking@djone.com", ["bookings@djtwo.com"]), null);
  assert.equal(findIdentityClash("hello@a.com", ["hello@b.com"]), null);
});

test("a real name at another provider still counts", () => {
  assert.equal(findIdentityClash("jdawg848484@gmail.comi", ["jdawg848484@gmail.com"])?.kind, "same-name");
});
