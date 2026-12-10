import assert from "node:assert/strict";
import test from "node:test";

import { decodeVenueHost, encodeVenueHost, isVenueSlug, slugify, venueFromHost } from "./venue-host.ts";

const live = { platformDomain: "opendecks.app", devVenue: "demo" };

test("a venue's subdomain picks that venue", () => {
  assert.deepEqual(venueFromHost("the-warehouse.opendecks.app", live), { kind: "venue", slug: "the-warehouse" });
  assert.deepEqual(venueFromHost("The-Warehouse.OpenDecks.app:443", live), { kind: "venue", slug: "the-warehouse" });
});

test("the bare platform address is the sales site", () => {
  assert.deepEqual(venueFromHost("opendecks.app", live), { kind: "platform" });
  assert.deepEqual(venueFromHost("www.opendecks.app", live), { kind: "platform" });
});

test("reserved and malformed subdomains are never venues", () => {
  assert.deepEqual(venueFromHost("admin.opendecks.app", live), { kind: "platform" });
  assert.deepEqual(venueFromHost("a.b.opendecks.app", live), { kind: "platform" });
  assert.deepEqual(venueFromHost("-x-.opendecks.app", live), { kind: "platform" });
});

test("any other host is a custom domain to look up", () => {
  assert.deepEqual(venueFromHost("opendecks.mybar.com", live), { kind: "domain", host: "opendecks.mybar.com" });
  // A look-alike of the platform domain is not the platform.
  assert.deepEqual(venueFromHost("evilopendecks.app", live), { kind: "domain", host: "evilopendecks.app" });
});

test("local development and previews use the dev venue", () => {
  assert.deepEqual(venueFromHost("localhost:3000", live), { kind: "venue", slug: "demo" });
  assert.deepEqual(venueFromHost("127.0.0.1", live), { kind: "venue", slug: "demo" });
  assert.deepEqual(venueFromHost("open-decks-saas-git-main.vercel.app", live), { kind: "venue", slug: "demo" });
  assert.deepEqual(venueFromHost("neon-bar.localhost:3000", live), { kind: "venue", slug: "neon-bar" });
});

test("before the domain is bought, everything is the dev venue", () => {
  assert.deepEqual(venueFromHost("anything.example.com", { devVenue: "demo" }), { kind: "venue", slug: "demo" });
  assert.deepEqual(venueFromHost(null, { devVenue: "demo" }), { kind: "venue", slug: "demo" });
  assert.deepEqual(venueFromHost("localhost", {}), { kind: "platform" });
});

test("slugs", () => {
  assert.ok(isVenueSlug("the-warehouse"));
  assert.ok(!isVenueSlug("ab"));
  assert.ok(!isVenueSlug("double--hyphen"));
  assert.ok(!isVenueSlug("www"));
  assert.ok(!isVenueSlug("Caps"));
  assert.equal(slugify("Mötley's Bar & Grill!"), "motley-s-bar-and-grill");
  assert.equal(slugify("  The Warehouse  "), "the-warehouse");
});

test("the header round-trips, and junk reads as the platform", () => {
  for (const v of [venueFromHost("x-y.opendecks.app", live), venueFromHost("mybar.com", live), venueFromHost("opendecks.app", live)]) {
    assert.deepEqual(decodeVenueHost(encodeVenueHost(v)), v);
  }
  assert.deepEqual(decodeVenueHost("venue:WWW"), { kind: "platform" });
  assert.deepEqual(decodeVenueHost("nonsense"), { kind: "platform" });
  assert.deepEqual(decodeVenueHost(null), { kind: "platform" });
});

test("a switched venue stands in for the dev venue, and never for a real address", () => {
  assert.deepEqual(venueFromHost("open-decks-saas.vercel.app", { devVenue: "demo", switchedVenue: "bar-two" }), { kind: "venue", slug: "bar-two" });
  assert.deepEqual(venueFromHost("localhost:3000", { devVenue: "demo", switchedVenue: "bar-two" }), { kind: "venue", slug: "bar-two" });
  assert.deepEqual(venueFromHost("bar-one.opendecks.app", { ...live, switchedVenue: "bar-two" }), { kind: "venue", slug: "bar-one" });
  assert.deepEqual(venueFromHost("opendecks.app", { ...live, switchedVenue: "bar-two" }), { kind: "platform" });
  assert.deepEqual(venueFromHost("localhost", { devVenue: "demo", switchedVenue: "NOT A SLUG" }), { kind: "venue", slug: "demo" });
});
