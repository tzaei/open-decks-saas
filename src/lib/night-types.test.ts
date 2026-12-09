import { test } from "node:test";
import assert from "node:assert/strict";

import {
  NIGHT_KINDS,
  NIGHT_TYPES,
  SEASON2_NIGHT_TYPES,
  defaultNightName,
  denverClock,
  denverDateTime,
  isNightKind,
  kindFromLabel,
  nightSlug,
  nightTypeLabel,
  nightTypeLabelFor,
  nightTypePublicLabel,
  nightTypePublicLabelFor,
  nightTypesFor,
  clockLabel,
  nightKindForRound,
  nightTypeCopyKey,
  nightTypeNamesFrom,
} from "./night-types.ts";

test("every database kind has exactly one friendly type", () => {
  assert.deepEqual(
    [...NIGHT_TYPES.map((t) => t.kind)].sort(),
    [...NIGHT_KINDS].sort(),
  );
});

test("friendly labels map to the right enum values", () => {
  assert.equal(nightTypeLabel("lottery"), "Draw night");
  assert.equal(nightTypeLabel("challenger"), "Challenger night");
  assert.equal(nightTypeLabel("showdown"), "Knockout");
  assert.equal(nightTypeLabel("showcase"), "Showcase");
  assert.equal(nightTypeLabel("special"), "Final / special");
  assert.equal(nightTypePublicLabel("special"), "Final");
});

test("labels round-trip back to kinds", () => {
  for (const t of NIGHT_TYPES) {
    assert.equal(kindFromLabel(t.label), t.kind);
    assert.equal(kindFromLabel(t.publicLabel.toUpperCase()), t.kind);
  }
  assert.equal(kindFromLabel("karaoke"), null);
});

test("every type has a default public name", () => {
  for (const kind of NIGHT_KINDS) assert.ok(defaultNightName(kind).length > 0);
  assert.equal(defaultNightName("showdown"), "Quarter Finals");
  assert.equal(defaultNightName("challenger"), "Knockout Night");
});

test("isNightKind only accepts enum values", () => {
  assert.equal(isNightKind("showdown"), true);
  assert.equal(isNightKind("Knockout"), false);
  assert.equal(isNightKind(undefined), false);
});

test("unknown kinds fall back to special rather than throwing", () => {
  assert.equal(nightTypeLabel("mystery"), "Final / special");
});

test("slugs read as date plus type", () => {
  assert.equal(nightSlug("2027-01-13", "showdown"), "2027-01-13-knockout");
  assert.equal(nightSlug("2027-01-13", "lottery"), "2027-01-13-draw-night");
});

test("Denver wall clock across both offsets", () => {
  // Summer, UTC-6.
  assert.deepEqual(denverDateTime("2026-10-22T02:00:00Z"), { date: "2026-10-21", time: "20:00" });
  // Winter, UTC-7.
  assert.deepEqual(denverDateTime("2027-01-14T03:00:00Z"), { date: "2027-01-13", time: "20:00" });
  assert.equal(denverClock("2027-01-14T03:00:00Z"), "8 PM");
  assert.equal(denverClock("2027-01-14T03:30:00Z"), "8:30 PM");
});

test("Season 2 nights use Season 2 words; Season 1 nights keep Season 1's", () => {
  assert.deepEqual(nightTypesFor(2).map((t) => t.label), ["Open Decks night", "Knockout night", "Quarter / Semi Final", "The Final Remix", "Special"]);
  assert.equal(nightTypesFor(1), NIGHT_TYPES);
  assert.equal(nightTypesFor(null), NIGHT_TYPES);
  // One option per kind, and every kind a real database kind.
  const kinds = SEASON2_NIGHT_TYPES.map((t) => t.kind);
  assert.equal(new Set(kinds).size, kinds.length);
  for (const k of kinds) assert.equal(isNightKind(k), true);
  assert.equal(nightTypeLabelFor("challenger", 2), "Knockout night");
  assert.equal(nightTypeLabelFor("special", 2), "The Final Remix");
  assert.equal(nightTypeLabelFor("showdown", 2), "Quarter / Semi Final");
  assert.equal(nightTypeLabelFor("mystery", 2), "Special");
  assert.equal(nightTypeLabelFor("challenger", 1), "Challenger night");
  assert.equal(nightTypePublicLabelFor("showcase", 2), "Special night");
  assert.equal(nightTypePublicLabelFor("special", 1), "Final");
});

test("staff's names for Season 2's types replace the defaults, admin and public apart", () => {
  const stored: Record<string, string> = {
    "night_type.lottery": "Hat night",
    "night_type.lottery.public": "  The Draw  ",
    "night_type.special.public": "Grand Final",
    "night_type.showcase": "   ", // blank keeps the default
  };
  const names = nightTypeNamesFrom((k) => stored[k] ?? "");
  assert.equal(nightTypeLabelFor("lottery", 2, names), "Hat night");
  assert.equal(nightTypePublicLabelFor("lottery", 2, names), "The Draw");
  assert.equal(nightTypeLabelFor("special", 2, names), "The Final Remix");
  assert.equal(nightTypePublicLabelFor("special", 2, names), "Grand Final");
  // A Season 2 "showdown" night is a Quarter or Semi Final.
  assert.equal(nightTypePublicLabelFor("showdown", 2, names), "Quarter / Semi Final");
  assert.equal(nightTypeLabelFor("showcase", 2, names), "Special");
  assert.deepEqual(nightTypesFor(2, names).map((t) => t.label), ["Hat night", "Knockout night", "Quarter / Semi Final", "The Final Remix", "Special"]);
  // Season 1 nights keep Season 1's words whatever staff call this season's.
  assert.equal(nightTypeLabelFor("lottery", 1, names), "Draw night");
  assert.equal(nightTypeCopyKey("lottery", "label"), "night_type.lottery");
  assert.equal(nightTypeCopyKey("lottery", "publicLabel"), "night_type.lottery.public");
});

test("Season setup rounds map to the night type they're played as", () => {
  assert.equal(nightKindForRound("draw"), "lottery");
  assert.equal(nightKindForRound("scored"), "showdown");
  assert.equal(nightKindForRound("final"), "special");
  for (const k of ["draw", "scored", "final"] as const) {
    assert.ok(SEASON2_NIGHT_TYPES.some((t) => t.kind === nightKindForRound(k)));
  }
});

test("clock labels read the way the room says them", () => {
  assert.equal(clockLabel("20:00"), "8 PM");
  assert.equal(clockLabel("20:30"), "8:30 PM");
  assert.equal(clockLabel("00:15"), "12:15 AM");
  assert.equal(clockLabel("12:00"), "12 PM");
});

test("the round chip is only shown when it says something the type chip and name don't", async () => {
  const { roundChipAddsSomething } = await import("./night-types.ts");
  assert.equal(roundChipAddsSomething("Draw nights", "Draw night", "Draw Night 4"), false);
  assert.equal(roundChipAddsSomething("Round 1", "Round", "Round 1"), false);
  assert.equal(roundChipAddsSomething("Final", "Final", "The Final"), false);
  assert.equal(roundChipAddsSomething("Round 2 (Semis)", "Round", "Round 2"), true);
  assert.equal(roundChipAddsSomething("Round 1", "Round", "Opening night"), true);
});
