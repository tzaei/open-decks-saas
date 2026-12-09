/**
 * Which outbox job kinds belong to which season.
 *
 * Every kind the outbox shipped with was written for Season 1: its letters
 * name Season 1 rounds (challenger weeks, knockouts, the October 21 quarter
 * final, the Final Remix) and its queries read the board without a season
 * filter, so firing one now would mail Season 1 competitors, or Season 2
 * people with Season 1 wording. They are retired: the outbox refuses them in
 * any other season. The code stays, because the Sent log still reads their
 * results and Season 1's records are still worth opening.
 *
 * Pure, so the rule is tested without a database.
 */

export const SEASON_ONE_JOB_KINDS = [
  "week_results",
  "week_voting_open",
  "week_final_hours",
  "last_night",
  "challenger_letters",
  "challenger_results",
  "challenger_reminder",
  "knockout_fixture",
  "knockout_results",
  "knockout_reminder",
  "round_three_fixture",
  "round_three_reminder",
  "quarter_final_results",
  "final_remix_reminder",
  "final_remix_thanks",
  "photo_delivery",
] as const;

/** Kinds that are season-neutral: they carry their own audience and words. */
export const ANY_SEASON_JOB_KINDS = ["campaign"] as const;

/** May a job of this kind run while `season` is the current season? */
export function jobKindAllowed(kind: string, season: number): boolean {
  if ((ANY_SEASON_JOB_KINDS as readonly string[]).includes(kind)) return true;
  if ((SEASON_ONE_JOB_KINDS as readonly string[]).includes(kind)) return season === 1;
  // Unknown kinds are never run.
  return false;
}

/** The refusal recorded on a job that was stopped by this rule. */
export function retiredKindMessage(kind: string, season: number): string {
  return `Refused: "${kind}" is a Season 1 job and this is Season ${season}. Its letters and recipient query are Season 1 only, so nothing was sent.`;
}
