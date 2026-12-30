import assert from "node:assert/strict";
import test from "node:test";

import { BRAND, fillBrand, hasPlaceholders } from "./brand.ts";

const warehouse = { name: "The Warehouse at the Tavern", addressLine: "2301 Blake St #200", city: "Denver", site: "https://the-warehouse.opendecks.app/" };
const grill = { name: "Bar & Grill", addressLine: "", city: "", site: "https://bar-and-grill.opendecks.app" };

test("each placeholder becomes the venue's own detail", () => {
  assert.equal(fillBrand(`${BRAND.site}/knockouts`, warehouse), "https://the-warehouse.opendecks.app/knockouts");
  assert.equal(fillBrand(BRAND.host, warehouse), "the-warehouse.opendecks.app");
  assert.equal(fillBrand(`Where: ${BRAND.venueLine}.`, warehouse), "Where: The Warehouse at the Tavern, 2301 Blake St #200, Denver.");
  assert.equal(fillBrand(BRAND.address, warehouse), "The Warehouse at the Tavern · 2301 Blake St #200 · Denver");
});

test("a venue with no address shows just its name, with no stray commas", () => {
  assert.equal(fillBrand(`Where: ${BRAND.venueLine}.`, grill), "Where: Bar & Grill.");
  assert.equal(fillBrand(BRAND.address, grill), "Bar & Grill");
});

test("HTML gets escaped values, text doesn't", () => {
  assert.equal(fillBrand(`<p>${BRAND.name}</p>`, grill, { html: true }), "<p>Bar &amp; Grill</p>");
  assert.equal(fillBrand(`Hi from ${BRAND.name}`, grill), "Hi from Bar & Grill");
});

test("two venues never get each other's details", () => {
  const tpl = `${BRAND.name} ${BRAND.site}`;
  assert.ok(!fillBrand(tpl, grill).includes("Warehouse"));
  assert.ok(!fillBrand(tpl, warehouse).includes("Grill"));
});

test("a placeholder left in is caught", () => {
  assert.ok(hasPlaceholders(`see ${BRAND.site}`));
  assert.ok(!hasPlaceholders(fillBrand(`see ${BRAND.site}`, warehouse)));
  assert.ok(hasPlaceholders("{{od:unknown-thing}}"));
  assert.ok(!hasPlaceholders("plain {{ text }}"));
  assert.ok(!hasPlaceholders(null));
});
