import "server-only";
import { headers } from "next/headers";

import { createSupabaseAdminClient } from "./supabase/server";
import { isSupabaseConfigured } from "./data";
import { hashIp } from "./crypto";
import { denverToday } from "./dates";
import { isPlatformOwner } from "./membership";

/**
 * The admin activity log.
 *
 * Written through the service role because the log has to outlast the person
 * who triggered it — an admin cannot suppress their own entry, and RLS gives
 * read access to superadmins only.
 *
 * Recording never blocks the action it describes. If the log write fails, the
 * DJ still gets saved; losing an audit line is bad, but refusing to do the
 * work because we couldn't write about it is worse.
 */

export type AuditAction =
  | "sign_in"
  | "sign_in_denied"
  /* An admin page a staff member opened ({ path }). Seen only by the
     platform owner: every list of this log leaves these rows out for anyone
     else (see hidesPageViews), and the database policy does the same. */
  | "page.view"
  | "dj.create"
  | "dj.update"
  | "dj.delete"
  | "media.add"
  | "media.delete"
  | "event.create"
  | "event.update"
  /* Moving a deadline changes who wins, so it is never an untraceable edit. */
  | "week.edit"
  /* From the challenger nights on, a judge's number is the result. Who typed
     it and when is the only defence against a disputed score. */
  | "score.save"
  | "score.publish"
  /* Who was in the building, and when. Asked for whenever a running order is
     disputed, and the only record of a competitor who was marked here by
     mistake and unmarked a minute later. */
  | "round.checkin"
  | "settings.update"
  | "vote.remove"
  | "voter.flag"
  | "voter.unflag"
  | "voter.votes_void"
  | "admin.invite"
  | "voters.export"
  | "copy.update"
  | "dj.status"
  | "signup.draw"
  | "signup.status"
  | "signup.delete"
  | "signup.checkin"
  | "voting.window"
  /* Contact details corrected by staff. Records both values, so a fixed
     typo is still traceable to what was originally entered. */
  | "signup.edit"
  | "door.add"
  /* Season 2 Knockout door tickets: 2 points each in the DJ's battle. */
  | "door.ticket"
  /* Door iPads (migration 0065): a setup code made, a code used on an
     iPad, an iPad turned off. */
  | "door.device_create"
  | "door.device_claim"
  | "door.device_revoke"
  /* Knockout DJ check-in on the night ({ dj_id, event_id, here }). */
  | "challenger.checkin"
  | "email.send"
  | "email.unsubscribe"
  /* Season 2 rounds: the format, set up in Season setup. */
  | "round.create"
  | "round.update"
  | "round.delete"
  | "round.move"
  | "round.standard"
  /* Run the night: every step that changes who goes through. */
  | "night.lineup"
  | "night.checkin"
  | "night.score"
  | "night.votes"
  | "night.vote_window"
  | "night.cut"
  | "night.save"
  | "night.publish"
  | "night.unpublish"
  | "challenger.lock"
  | "challenger.unlock"
  | "challenger.split"
  | "challenger.move"
  | "challenger.swap"
  | "challenger.drop"
  | "challenger.confirm"
  | "challenger.publish_changes"
  | "challenger.result"
  | "challenger.judges"
  | "challenger.publish"
  | "challenger.unpublish"
  | "challenger.save"
  | "challenger.unsave";

/** The action a page view is logged as. */
export const PAGE_VIEW: AuditAction = "page.view";

/**
 * Whether a reader of the log must not see page views: everyone but the
 * platform owner. Any query that lists admin_audit for a person to read
 * adds `.neq("action", PAGE_VIEW)` when this is true.
 */
export function hidesPageViews(viewer: { app_metadata?: unknown } | null | undefined): boolean {
  return !isPlatformOwner(viewer);
}

/** Coarse device class from the user agent — the useful question is phone-or-not. */
export function deviceFrom(userAgent: string | null): string {
  if (!userAgent) return "unknown";
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android.*mobile|windows phone/.test(ua)) return "mobile";
  if (/mozilla|chrome|safari|firefox|edge/.test(ua)) return "desktop";
  return "unknown";
}

export async function recordAudit(
  action: AuditAction,
  detail: Record<string, unknown> = {},
  actor?: { id?: string; email?: string | null },
): Promise<void> {
  if (!isSupabaseConfigured()) return;

  try {
    const h = await headers();
    const userAgent = h.get("user-agent");
    const forwarded = h.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0]!.trim() : h.get("x-real-ip");

    await createSupabaseAdminClient()
      .from("admin_audit")
      .insert({
        actor_id: actor?.id ?? null,
        actor_email: actor?.email ?? null,
        action,
        detail,
        device: deviceFrom(userAgent),
        user_agent: userAgent,
        // Same daily-salted hash the vote log uses — enough to group a session,
        // useless as a long-term tracker.
        ip_hash: ip ? hashIp(ip, denverToday()) : null,
      });
  } catch {
    // Deliberately swallowed: see the note above.
  }
}
