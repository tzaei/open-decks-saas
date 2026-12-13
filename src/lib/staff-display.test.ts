import assert from "node:assert/strict";
import { test } from "node:test";

import { assignColors, personKey, scrubHelper, staffName, toneFrom } from "./staff-display.ts";

test("staff show by first name; the helper login is the Assistant", () => {
  assert.equal(staffName("kevin@taverndenver.com"), "Kevin");
  assert.equal(staffName("jamie.grittner@me.com"), "Jamie");
  assert.equal(staffName("jamie.grittner@me.com (admin script)"), "Jamie (admin script)");
  assert.equal(staffName("claude-test@example.com"), "Assistant");
  assert.equal(staffName("Open Decks team"), "Open Decks team");
  assert.equal(staffName(null), "Unknown");
  assert.equal(scrubHelper("Done by Claude for the owner"), "Done by the assistant for the owner");
});

test("a colour is given once and never moves; the assistant is grey", () => {
  const saved = { "chris@taverndenver.com": "haze", "kevin@taverndenver.com": "gold" };
  const who = ["kevin@taverndenver.com", "jake@taverndenver.com", "claude-test@example.com", "Chris@taverndenver.com", "Superadmin"];
  const { colors, added } = assignColors(saved, who, () => 0);
  assert.ok(added);
  assert.equal(colors["chris@taverndenver.com"], "haze");
  assert.equal(colors["kevin@taverndenver.com"], "gold");
  assert.ok(colors["jake@taverndenver.com"] && !["haze", "gold"].includes(colors["jake@taverndenver.com"]!));
  assert.equal(Object.keys(colors).length, 3);
  // Nothing new: nothing changes.
  assert.deepEqual(assignColors(colors, who), { colors, added: false });
  const tone = toneFrom(colors);
  assert.equal(tone("chris@taverndenver.com").text, "text-haze");
  assert.equal(tone("claude-test@example.com").text, "text-bone-dim");
  assert.equal(tone("Superadmin").text, "text-bone-dim");
  assert.equal(personKey("jamie.grittner@me.com (admin script)"), "jamie.grittner@me.com");
});

test("once every colour is taken, a new person still gets one", () => {
  const full = { a: "haze", b: "acid", c: "reflection", d: "gold", e: "amber", f: "laser" };
  const { colors } = assignColors(full, ["new@x.com"], () => 0.99);
  assert.equal(colors["new@x.com"], "laser");
});
