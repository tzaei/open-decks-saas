import assert from "node:assert/strict";
import { test } from "node:test";

import { personTones, scrubHelper, staffName } from "./staff-display.ts";

test("staff show by first name; the helper login is the Assistant", () => {
  assert.equal(staffName("kevin@taverndenver.com"), "Kevin");
  assert.equal(staffName("jamie.grittner@me.com"), "Jamie");
  assert.equal(staffName("jamie.grittner@me.com (admin script)"), "Jamie (admin script)");
  assert.equal(staffName("claude-test@example.com"), "Assistant");
  assert.equal(staffName("Open Decks team"), "Open Decks team");
  assert.equal(staffName(null), "Unknown");
  assert.equal(scrubHelper("Done by Claude for the owner"), "Done by the assistant for the owner");
});

test("each person gets their own colour; the assistant is grey", () => {
  const who = ["kevin@taverndenver.com", "jake@taverndenver.com", "claude-test@example.com", "chris@taverndenver.com", "kevin@taverndenver.com"];
  const tone = personTones(who);
  const people = ["chris@taverndenver.com", "jake@taverndenver.com", "kevin@taverndenver.com"].map((w) => tone(w).text);
  assert.equal(new Set(people).size, 3);
  assert.equal(tone("claude-test@example.com").text, "text-bone-dim");
  assert.equal(tone("Superadmin").text, "text-bone-dim");
});
