import "server-only";

import { cache } from "react";

import { getCopy } from "./copy";
import { nightTypeNamesFrom, nightTypePublicLabelFor } from "./night-types";
import { entriesOpen } from "./signup-window";
import { CURRENT_SEASON } from "./signup-terms";
import { createSupabaseAdminClient } from "./supabase/server";

export type SignupsStatus = {
  /** The form takes entries. */
  open: boolean;
  /**
   * Closed because the season's draw is over: every Open Decks (draw) night
   * on the calendar has been played. The pages then say to keep an eye out
   * for next season rather than "closed for now".
   */
  seasonOver: boolean;
  /** The venue's own public name for its draw nights, plural ("Open Decks nights"). */
  drawNights: string;
};

/**
 * Whether entries are open.
 *
 * Two things close the hat:
 *  - Staff: the switch on Admin → Sign-ups (or "Sign-ups, open or closed" in
 *    Admin → Content, the same stored value). Anything other than "closed"
 *    reads as open, so a typo can never shut the door by accident.
 *  - The calendar: once the season's last Open Decks night is over (4 AM the
 *    morning after it, as Season 1 did), nobody is drawn again this season,
 *    so the hat closes by itself. Adding another Open Decks night opens it
 *    again. A season with no Open Decks nights on the calendar yet is left to
 *    the switch.
 * A calendar that can't be read leaves it to the switch too.
 */
export const signupsStatus = cache(async (): Promise<SignupsStatus> => {
  const t = await getCopy();
  // Each venue names its own draw nights (Admin → Calendar); say it their way.
  const drawNights = plural(nightTypePublicLabelFor("lottery", CURRENT_SEASON, nightTypeNamesFrom(t)));
  const switchedOff = t("signups.state").trim().toLowerCase() === "closed";
  let seasonOver = false;
  try {
    const { data, error } = await createSupabaseAdminClient()
      .from("events")
      .select("starts_at")
      .eq("season", CURRENT_SEASON)
      .eq("kind", "lottery")
      .neq("status", "cancelled");
    if (!error && data && data.length > 0) {
      seasonOver = !entriesOpen(data.map((e) => String(e.starts_at)));
    }
  } catch {
    seasonOver = false;
  }
  return { open: !switchedOff && !seasonOver, seasonOver, drawNights };
});

/** "Open Decks night" → "Open Decks nights"; a name that's already plural stays. */
const plural = (name: string) => (/s$/i.test(name.trim()) ? name.trim() : `${name.trim()}s`);

export async function signupsOpen(): Promise<boolean> {
  return (await signupsStatus()).open;
}

/** What to say when the hat is closed, in one place so every page agrees. */
export function closedWords(status: SignupsStatus): { short: string; title: string; body: string } {
  return status.seasonOver
    ? {
        short: "Entries closed · see you next season",
        title: `Season ${CURRENT_SEASON}'s draw is over`,
        body: `The ${status.drawNights} have all been played, so the hat is closed for this season. Keep an eye out for next season: entries open again here and on our socials.`,
      }
    : {
        short: "Entries are closed",
        title: "Not taking entries right now",
        body: "The hat is closed for now. Keep an eye on the site and on our socials for when entries open again.",
      };
}
