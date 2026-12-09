// Renders one template across several variants so each arrangement can be
// judged, rather than trusted.
import { writeFileSync } from "node:fs";
import { posterPng, type PosterContent } from "../src/lib/post-render.tsx";

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";
const BASES: Record<string, PosterContent> = {
  dj: {
    template: "dj", size: "feed", eyebrow: "Vote today", headline: "NITE SHIFT",
    subhead: "Warehouse techno built for the last hour of the night.",
    detail: "Denver · techno / industrial", chip: "Rank 01",
    ticker: "Every Wednesday at The Warehouse",
    url: "taverndenver.com", footnote: "One vote per person, per day.",
  },
  night: {
    template: "night", size: "feed", eyebrow: "Wed, Aug 5",
    headline: "Night One — Sign Up & Draw",
    subhead: "Put your name on a ball. Get a genre. Play it.",
    detail: "Doors 9:00 PM", chip: "Week 01", ghost: "01",
    ticker: "Every Wednesday at The Warehouse",
    url: "taverndenver.com", footnote: "The Warehouse · Blake Street, Denver",
  },
  standings: {
    template: "standings", size: "feed", eyebrow: "The running order",
    headline: "Standings",
    rows: [{rank:1,name:"NITE SHIFT"},{rank:2,name:"LA PERRA BRAVA"},{rank:3,name:"KIKI VHS"},{rank:4,name:"COLDFRONT"},{rank:5,name:"MILE HIGH MICKEY"}],
    ticker: "Every Wednesday at The Warehouse",
    url: "taverndenver.com", footnote: "Rank only — counts stay private.",
  },
};
const base = BASES[process.env.TEMPLATE ?? "dj"]!;
const which = base.template;
const COUNT = Number(process.env.COUNT ?? 8);
for (let v = 0; v < COUNT; v++) {
  const png = await posterPng({ ...base, size: (process.env.SIZE as never) ?? base.size, variant: v });
  writeFileSync(`${OUT}/var-${which}-${process.env.SIZE ?? "feed"}-${v}.png`, png);
  console.log("variant", v);
}
