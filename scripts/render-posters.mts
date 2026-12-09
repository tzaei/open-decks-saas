// Renders posters straight from the library, no server, no auth — so design
// iteration is a two-second loop instead of a rebuild.
import { writeFileSync } from "node:fs";
import { posterPng, type PosterContent } from "../src/lib/post-render.tsx";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";

const base = { url: "taverndenver.com", footnote: "", ticker: "Every Wednesday at The Warehouse" };

const posts: PosterContent[] = [
  { ...base, template: "dj", size: "feed", eyebrow: "Vote today", headline: "NITE SHIFT",
    subhead: "Warehouse techno built for the last hour of the night.",
    detail: "Denver · techno / industrial", chip: "Rank 01", footnote: "One vote per person, per day." },
  { ...base, template: "prize", size: "feed", eyebrow: "", headline: "OPEN DECKS",
    subhead: "Best DJ in Denver", centered: true, footnote: "Ten Wednesdays · Aug 5 – Oct 14",
    prize: { label: "Grand prize", amount: "$12,000", terms: "Paid out as $1,000 per booked gig." } },
  { ...base, template: "night", size: "feed", eyebrow: "Wed, Aug 5", headline: "Night One — Sign Up & Draw",
    subhead: "Put your name on a ball. Get a genre. Play it.",
    detail: "Doors 9:00 PM", ghost: "01", chip: "Week 01", footnote: "Blake Street, Denver" },
  { ...base, template: "standings", size: "feed", eyebrow: "The running order", headline: "STANDINGS",
    rows: [ {rank:1,name:"NITE SHIFT"},{rank:2,name:"LA PERRA BRAVA"},{rank:3,name:"KIKI VHS"},{rank:4,name:"COLDFRONT"},{rank:5,name:"MILE HIGH MICKEY"} ],
    footnote: "Rank only — counts stay private." },
  { ...base, template: "vote", size: "story", eyebrow: "Every day until the finale", headline: "VOTE",
    subhead: "One vote per person, per day.", centered: true, footnote: "Resets midnight, Denver time." },
];

for (const p of posts) {
  const t = Date.now();
  const png = await posterPng(p);
  const f = `${OUT}/v2-${p.template}-${p.size}.png`;
  writeFileSync(f, png);
  console.log(p.template, p.size, `${Date.now() - t}ms`, (png.length / 1024).toFixed(0) + "kb");
}
