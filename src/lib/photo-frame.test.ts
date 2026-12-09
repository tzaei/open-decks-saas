import { test } from "node:test";
import assert from "node:assert/strict";

import { centredView, cleanEdit, clampView, editToView, fullFrame, turnView, viewToEdit } from "./photo-frame.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test("zoom 1 is the biggest 4:5 frame, centred", () => {
  // Landscape 2000x1000: frame is 800x1000, centred.
  const e = viewToEdit(centredView(2000, 1000), 2000, 1000);
  near(e.w, 0.4);
  near(e.h, 1);
  near(e.x, 0.3);
  near(e.y, 0);
  assert.deepEqual(fullFrame(1000, 2000), { w: 1000, h: 1250 });
});

test("the frame can't leave the picture or zoom out past it", () => {
  const v = clampView({ rot: 0, zoom: 0.5, cx: -500, cy: 99999 }, 2000, 1000);
  assert.equal(v.zoom, 1);
  const e = viewToEdit(v, 2000, 1000);
  near(e.x, 0);
  near(e.y + e.h, 1);
});

test("save and reopen lands in the same place, turned or not", () => {
  for (const rot of [0, 90, 180, 270] as const) {
    const v = clampView({ rot, zoom: 2.5, cx: 600, cy: 700 }, 3000, 2000);
    const back = editToView(viewToEdit(v, 3000, 2000), 3000, 2000);
    near(back.zoom, v.zoom);
    near(back.cx, v.cx);
    near(back.cy, v.cy);
  }
});

test("turning right then left comes back", () => {
  const v = clampView({ rot: 0, zoom: 2, cx: 900, cy: 400 }, 3000, 2000);
  const r = turnView(v, 3000, 2000, 1);
  assert.equal(r.rot, 90);
  const back = turnView(r, 3000, 2000, -1);
  near(back.cx, v.cx);
  near(back.cy, v.cy);
  assert.equal(turnView(centredView(10, 10), 10, 10, -1).rot, 270);
});

test("an edit from a form is checked", () => {
  assert.deepEqual(cleanEdit({ rot: 90, x: 0.1, y: 0.2, w: 0.5, h: 0.5 }), { rot: 90, x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
  assert.equal(cleanEdit({ rot: 45, x: 0, y: 0, w: 1, h: 1 }), null);
  assert.equal(cleanEdit({ rot: 0, x: 0.8, y: 0, w: 0.5, h: 1 }), null);
  assert.equal(cleanEdit(null), null);
});
