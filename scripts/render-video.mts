import { writeFileSync } from "node:fs";
import { posterMp4 } from "../src/lib/post-video.ts";
import type { PosterContent } from "../src/lib/post-render.tsx";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";

const post: PosterContent = {
  template: "vote", size: "story", eyebrow: "Every day until the finale",
  headline: "VOTE", subhead: "One vote per person, per day.", centered: true,
  ticker: "Every Wednesday at The Warehouse",
  url: "taverndenver.com", footnote: "Resets midnight, Denver time.",
};

const t = Date.now();
const mp4 = await posterMp4(post, { fps: 20, sting: true });
writeFileSync(`${OUT}/story.mp4`, mp4);
console.log(`${Date.now() - t}ms`, (mp4.length / 1024).toFixed(0) + "kb");
