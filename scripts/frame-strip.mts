// Dumps a strip of composited frames so the move can be looked at without
// waiting on an encode.
import { writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { videoFrameRgba } from "../src/lib/post-video.ts";
import type { PosterContent } from "../src/lib/post-render.tsx";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";
const post: PosterContent = {
  template: "vote", size: "story", eyebrow: "Every day until the finale",
  headline: "Vote", subhead: "One vote per person, per day.", centered: true,
  ticker: "Every Wednesday at The Warehouse",
  url: "taverndenver.com", footnote: "Resets midnight, Denver time.",
};

const times = (process.env.TIMES ?? "3.2,4.0,4.4,4.8,5.2,5.6,6.2,7.5").split(",").map(Number);
for (const t of times) {
  const { data, width, height } = await videoFrameRgba(post, t);
  const png = new PNG({ width, height });
  data.copy(png.data);
  writeFileSync(`${OUT}/pull-${t}.png`, PNG.sync.write(png));
  console.log("t=" + t);
}
