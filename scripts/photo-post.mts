// Renders the DJ spotlight with a real photograph, both variants.
import { readFile, writeFile } from "node:fs/promises";
import { posterPng, type PosterContent } from "../src/lib/post-render.tsx";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";
const buf = await readFile(process.env.PHOTO!);
const photo = `data:image/jpeg;base64,${buf.toString("base64")}`;

const base: PosterContent = {
  template: "dj", size: "feed", eyebrow: "Vote today", headline: "NITE SHIFT",
  subhead: "Warehouse techno built for the last hour of the night.",
  detail: "Denver · techno / industrial", chip: "Rank 01", photo,
  ticker: "Every Wednesday at The Warehouse",
  url: "taverndenver.com", footnote: "One vote per person, per day.",
};

for (const v of [0, 1]) {
  await writeFile(`${OUT}/photo-dj-${v}.png`, await posterPng({ ...base, variant: v }));
  console.log("variant", v);
}
await writeFile(`${OUT}/photo-dj-story.png`, await posterPng({ ...base, size: "story" }));
console.log("story");
