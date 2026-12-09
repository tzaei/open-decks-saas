import { denverNightOf } from "./dates";

/**
 * The night a competitor was actually drawn.
 *
 * There is exactly one right answer to this and the site was deriving it three
 * different ways. All three walked back from `voting_opens_at`, which was
 * correct only while a window opened at the moment of the draw. A week's window
 * now opens on the Friday for everyone in it, so that read gave "played Friday
 * 14 August" for a DJ who played on the Wednesday, and put every competitor in
 * the week on the second night.
 *
 * `entered_at` is when the DJ row was created — the moment their name came out
 * of the hat in the room. It is the only record of the night itself.
 *
 * The 4 AM boundary comes with it, from `denverNightOf`: a show runs past
 * midnight, so a name drawn at 1:30 AM belongs to the night that started the
 * evening before, not to the one that has not happened yet.
 */

export type Drawable = {
  /** When the DJ row was created, i.e. the night they were drawn. */
  entered_at?: string | null;
};

export type Windowed = {
  voting_opens_at?: string | null;
};

/**
 * The instant they were drawn, falling back to the window start.
 *
 * The fallback only matters for rows created before `entered_at` was reliable;
 * for anything drawn under the two-night format it is never reached.
 */
export function drawnAt(dj?: Drawable, standing?: Windowed): string | null {
  return dj?.entered_at ?? standing?.voting_opens_at ?? null;
}

/** The night they were drawn, as a venue-time date, on the 4 AM boundary. */
export function playedNight(dj?: Drawable, standing?: Windowed): string | null {
  const at = drawnAt(dj, standing);
  return at ? denverNightOf(at) : null;
}
