// Dumps a composited video frame as a PNG so the upscale+composite path can be
// looked at, not just trusted.
import { writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { videoFrameRgba } from "../src/lib/post-video.ts";
import type { PosterContent } from "../src/lib/post-render.tsx";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";
const post: PosterContent = {
  template: "vote", size: "story", eyebrow: "Every day until the finale",
  headline: "VOTE", subhead: "One vote per person, per day.", centered: true,
  ticker: "Every Wednesday at The Warehouse",
  url: "opendecks.live", footnote: "Resets midnight, Denver time.",
};

const { data, width, height } = await videoFrameRgba(post, 0.4);
const png = new PNG({ width, height });
data.copy(png.data);
writeFileSync(`${OUT}/frame-check.png`, PNG.sync.write(png));
console.log("wrote", width, height);
