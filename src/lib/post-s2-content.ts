import type { PostSize, PostTemplate } from "./post-templates";
import type { S2Dj, S2Poster } from "./post-s2";

/**
 * What each Season 2 poster says, from plain inputs.
 *
 * Evergreen on purpose. The owner's rule: a post has to make sense whenever it
 * goes up, and not every week of the season is a voting week, so nothing here
 * carries a date, a day, a time, a countdown, or the word "vote". The live
 * data that does reach a poster is who is in it (names, photos, the order on
 * the board) and the prize line staff set in Admin → Content.
 *
 * Pure, so the local render script and the server build the same posters.
 */

export type S2Inputs = {
  /** The subject DJ, for the DJ post. */
  dj?: S2Dj | null;
  /** This season's board, already ordered and trimmed. */
  djs?: S2Dj[];
  /** `s2.hero_prize`, e.g. "6-Month Residency". */
  prize: string;
  /** `s2.hero_season`, e.g. "Season 2". */
  season: string;
  /** The address the posters print. */
  url: string;
};

/** Most photos the board can hold and stay legible on a phone. */
export const S2_BOARD_MAX = 8;

export function s2Sample(template: PostTemplate, size: PostSize, i: S2Inputs): S2Poster {
  const url = i.url.toUpperCase();
  const prize: S2Poster = {
    layout: "sign",
    size,
    script: i.season,
    blocks: [
      { kind: "label", text: "Grand prize" },
      { kind: "display", text: i.prize },
      { kind: "button", text: "Enter the draw" },
    ],
  };

  if (template === "dj") {
    return {
      layout: "dj",
      size,
      script: i.season,
      name: i.dj?.name ?? "Open Decks",
      photo: i.dj?.photo ?? null,
      button: url,
    };
  }

  if (template === "standings") {
    const djs = (i.djs ?? []).slice(0, S2_BOARD_MAX);
    // Nobody drawn yet: the board would be an empty frame, so it says the one
    // thing that is true before the first draw instead.
    if (djs.length === 0) return prize;
    return { layout: "board", size, script: i.season, title: "On the board", djs, line: url };
  }

  if (template === "vote") {
    // Kept under its old key so links and the studio's list stay stable; it
    // is the weekly post now, not a voting one.
    return {
      layout: "sign",
      size,
      script: i.season,
      blocks: [
        { kind: "pink", text: "Every Wednesday" },
        { kind: "tube", text: "The Warehouse · Denver" },
        { kind: "mono", text: url },
      ],
    };
  }

  if (template === "night") {
    return {
      layout: "sign",
      size,
      script: i.season,
      blocks: [
        { kind: "tube", text: "Draw nights" },
        { kind: "label", text: "Wednesdays · Doors 8 PM" },
        { kind: "mono", text: url },
      ],
    };
  }

  return prize;
}
