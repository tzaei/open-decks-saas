/**
 * Post templates and canvas sizes.
 *
 * Shared between the admin UI and the render pipeline so the picker can't offer
 * something the generator doesn't know how to draw.
 *
 * The brand rules from brand/PLAN.md are enforced in the renderer rather than
 * left to whoever is posting: basement ground, neon as emission, acid in small
 * doses, gold reserved for the money and the venue. Nothing in the panel can
 * change a color — only which template and which subject.
 */

export const POST_SIZES = {
  feed: { width: 1080, height: 1350, label: "Feed post, 4:5", animated: false },
  square: { width: 1080, height: 1080, label: "Square, 1:1", animated: false },
  story: { width: 1080, height: 1920, label: "Story / Reel, 9:16", animated: true },
} as const;

export type PostSize = keyof typeof POST_SIZES;

/*
 * Season 2's set, in the order the studio lists them.
 *
 * Every one is evergreen: no dates, times, countdowns or voting, so any of
 * them makes sense on whatever day it goes up. The keys are older than the
 * wording (`vote` was the turn-up reminder, then "voting opens") and are kept
 * so links already out there still resolve.
 */
export const POST_TEMPLATES = {
  dj: {
    label: "DJ post",
    description: "One Season 2 DJ: their photo full bleed, their name in neon, and the site address.",
    needs: "dj" as const,
  },
  standings: {
    label: "On the board",
    description: "Up to eight of this season's DJs with their photos, newest draw first until the scores separate.",
    needs: "none" as const,
  },
  vote: {
    label: "Every Wednesday",
    description: "The sign, every Wednesday at The Warehouse, and the site address.",
    needs: "none" as const,
  },
  prize: {
    label: "Grand prize",
    description: "The sign, the grand prize as set in Admin → Content, and Enter the draw.",
    needs: "none" as const,
  },
  night: {
    label: "Draw nights",
    description: "The sign, draw nights on Wednesdays, doors at 8 PM.",
    needs: "none" as const,
  },
} as const;

export type PostTemplate = keyof typeof POST_TEMPLATES;
