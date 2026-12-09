import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Whether a competitor is still in the competition, and why not.
 *
 * Read here rather than off `public_djs` because the view would have to be
 * dropped and rebuilt to gain a column, and everything on the site reads
 * through it. Two small facts do not justify that.
 *
 * Neither state deletes anybody. A profile that has been shared, printed on a
 * poster and linked from sixty-six emails should still answer when somebody
 * opens it — it just has to say what happened rather than presenting a
 * competitor who is no longer competing as though nothing had changed.
 */

export type DjStanding = {
  /** Out of the competition entirely. */
  withdrawn: boolean;
  /** Nights they were on the bill for and did not appear. */
  missed: string[];
  /** Lost a knockout match that has been published, with no way back. */
  knockedOut: boolean;
  /** True when the page should be drawn back. */
  out: boolean;
  /** One line saying what happened, for the banner. */
  note: string | null;
};

export async function djStanding(djId: string): Promise<DjStanding> {
  const supabase = createSupabaseAdminClient();

  const [{ data: dj }, { data: rows }, { data: knockoutEvents }] = await Promise.all([
    supabase.from("djs").select("withdrawn_at, slug").eq("id", djId).maybeSingle(),
    supabase
      .from("round_scores")
      .select("event_id, no_show")
      .eq("dj_id", djId)
      .eq("no_show", true),
    supabase
      .from("events")
      .select("id, label")
      .in("label", ["Knockout Round One", "Knockout Round Two", "Knockout Round Three", "Knockout Round Four", "Knockout Semi-Final, Second Set", "Knockout Round of 16", "Knockout Quarter-Final Play-off", "Knockout Quarter-Final"]),
  ]);

  const withdrawn = Boolean(dj?.withdrawn_at);

  /*
   * Knocked out, once the room knows.
   *
   * Tied to the published result rather than to the called one, for the same
   * reason the bracket is: staff call a match the moment it ends, and a
   * profile that dimmed itself before the result was announced would give the
   * night away to anybody refreshing it.
   *
   * A published save cancels a published loss. Somebody the panel saved lost
   * a match and is still competing, and a greyed-out profile would tell every
   * person they sent the link to that they are finished.
   */
  let knockedOut = false;
  const knockoutIds = (knockoutEvents ?? []).map((e) => e.id as string);
  if (knockoutIds.length > 0) {
    const { data: lost } = await supabase
      .from("round_scores")
      .select("saved, saved_published_at")
      .eq("dj_id", djId)
      .eq("advanced", false)
      .not("published_at", "is", null)
      .in("event_id", knockoutIds);
    knockedOut = (lost ?? []).some((r) => !(r.saved === true && r.saved_published_at));
  }

  let missed: string[] = [];
  if (rows?.length) {
    const { data: events } = await supabase
      .from("events")
      .select("id, label")
      .in("id", rows.map((r) => r.event_id as string));
    missed = (events ?? []).map((e) => (e.label as string) ?? "a night");
  }

  /*
   * Withdrawing outranks a missed night.
   *
   * Somebody who withdrew after failing to appear is both, and "did not appear
   * at Challenger Week 2" is the smaller of the two facts — leading with it
   * would read as the competition still expecting them back.
   */
  const note = withdrawn
    ? "No longer competing"
    : missed.length
      ? `Did not appear · ${missed.join(" · ")}`
      : knockedOut
        ? "Knocked out · Their run ended in the knockouts"
        : null;

  return {
    withdrawn,
    missed,
    knockedOut,
    out: withdrawn || missed.length > 0 || knockedOut,
    note,
  };
}
