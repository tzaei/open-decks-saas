import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";
import { withVenueRoles } from "./venue-staff";

/** The venue's membership row (migration 0045). */
export type Membership = {
  /** The venue's name, for its own pages; null falls back to "your venue". */
  venueName: string | null;
  planId: string;
  billingChoice: string | null;
  founding: boolean;
  discountPct: number;
  freeThroughSeason: number | null;
  onboardingId: string | null;
  onboardingStatus: string | null;
  renewsOn: string | null;
};

/** What this season has used, against the plan's limits. */
export type Usage = {
  signups: number;
  drawn: number;
  votes: number;
  emailsThisMonth: number;
  admins: number;
};

/** The membership, or null if it can't be read. */
export async function loadMembership(): Promise<Membership | null> {
  try {
    const { data, error } = await createSupabaseAdminClient().from("membership").select("*").eq("id", true).maybeSingle();
    if (error || !data) return null;
    return {
      venueName: ((data.venue_name as string | null) ?? "").trim() || null,
      planId: data.plan_id as string,
      billingChoice: (data.billing_choice as string | null) ?? null,
      founding: Boolean(data.founding),
      discountPct: Number(data.discount_pct) || 0,
      freeThroughSeason: (data.free_through_season as number | null) ?? null,
      onboardingId: (data.onboarding_id as string | null) ?? null,
      onboardingStatus: (data.onboarding_status as string | null) ?? null,
      renewsOn: (data.renews_on as string | null) ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Someone on the Open Decks team, not the venue: set by hand in their
 * account's app metadata (`platform: "owner"`). They keep their admin role
 * but don't count as one of the venue's admins.
 */
export function isPlatformOwner(user: { app_metadata?: unknown } | null | undefined): boolean {
  return (user?.app_metadata as { platform?: string } | undefined)?.platform === "owner";
}

const count = (r: { count: number | null } | null | undefined) => r?.count ?? 0;

/**
 * This season's numbers. Emails this month count every send the site logs:
 * campaigns and one-off notices, the automatic emails, and voter reminders
 * (the drawn email is logged twice, so it's counted once). Each read fails
 * soft to 0.
 */
export async function loadUsage(season: number, nowMs: number): Promise<Usage> {
  const supabase = createSupabaseAdminClient();
  const d = new Date(nowMs);
  // First of this month, Denver, as UTC (close enough for a monthly count).
  const monthStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 7)).toISOString();
  const soft = async <T>(p: PromiseLike<T>): Promise<T | null> => {
    try {
      return await p;
    } catch {
      return null;
    }
  };
  const head = { count: "exact" as const, head: true };
  const [signups, drawn, votes, logged, auto, reminders, users] = await Promise.all([
    soft(supabase.from("signups").select("id", head).eq("season", season)),
    soft(supabase.from("signups").select("id", head).eq("season", season).eq("status", "drawn")),
    soft(supabase.from("votes").select("id, djs!inner(season)", head).eq("djs.season", season)),
    soft(supabase.from("email_recipients").select("id", head).gte("sent_at", monthStart)),
    soft(supabase.from("auto_emails").select("id", head).eq("status", "sent").neq("kind", "drawn").gte("updated_at", monthStart)),
    soft(supabase.from("voter_reminder_log").select("voter_id", head).eq("status", "sent").gte("created_at", monthStart)),
    soft(supabase.auth.admin.listUsers({ perPage: 1000 })),
  ]);
  // The venue's own admins. The Open Decks team (platform owners) can sign in
  // everywhere but isn't one of the venue's seats.
  const admins = (await withVenueRoles(supabase, users?.data?.users ?? [])).filter((u) => {
    const role = (u.app_metadata as { role?: string } | undefined)?.role;
    return (role === "admin" || role === "superadmin") && !isPlatformOwner(u);
  }).length;
  return {
    signups: count(signups),
    drawn: count(drawn),
    votes: count(votes),
    emailsThisMonth: count(logged) + count(auto) + count(reminders),
    admins,
  };
}

/** The date of this season's final night, if it's on the calendar. */
export async function seasonFinalDate(season: number): Promise<string | null> {
  try {
    const { data } = await createSupabaseAdminClient()
      .from("events")
      .select("starts_at")
      .eq("season", season)
      .eq("kind", "special")
      .neq("status", "cancelled")
      .order("starts_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data?.starts_at as string | undefined) ?? null;
  } catch {
    return null;
  }
}
