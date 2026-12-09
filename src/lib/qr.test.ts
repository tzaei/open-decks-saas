import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { qrMatrix, qrPath } from "./qr.ts";

const LINK = "https://opendecks.taverndenver.com/door?code=K7QM4TZP";
const hash = (m: boolean[][]) => createHash("sha256").update(m.map((r) => r.map((b) => (b ? 1 : 0)).join("")).join("\n")).digest("hex");

test("the door link fits a version 4 code with finder, timing and dark module in place", () => {
  const m = qrMatrix(LINK);
  assert.equal(m.length, 33);
  const n = m.length;
  for (const [x0, y0] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    for (let i = 0; i < 7; i++) {
      assert.equal(m[y0][x0 + i], true);
      assert.equal(m[y0 + 6][x0 + i], true);
      assert.equal(m[y0 + 3][x0 + 3], true);
      assert.equal(m[y0 + 1][x0 + 1], false);
    }
  }
  for (let i = 8; i < n - 8; i++) assert.equal(m[6][i], i % 2 === 0);
  assert.equal(m[n - 8][8], true);
});

// Checked with a real QR reader (OpenCV) when written; this keeps it from changing by accident.
test("same output as the scanned-and-checked version", () => {
  assert.equal(hash(qrMatrix(LINK)), HASH);
});

test("bigger texts use bigger codes; too long is refused", () => {
  assert.equal(qrMatrix("A").length, 21);
  assert.equal(qrMatrix("z".repeat(213)).length, 57);
  assert.throws(() => qrMatrix("z".repeat(214)));
  assert.equal(qrPath("A").size, 29);
});

const HASH = "1972f9fdd01167ee4e46fb90cfc009843844bf1620bab026e8d8dced943b922c";
