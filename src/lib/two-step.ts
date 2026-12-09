import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Which of these accounts have 2FA switched on (a verified authenticator).
 *
 * The user list Supabase returns doesn't reliably carry each account's 2FA
 * factors, so each one is asked for directly. Staff lists are a handful of
 * people, so that's a few quick calls. A lookup that fails falls back to
 * whatever the user list said.
 */
export async function twoStepOn(admin: SupabaseClient, users: User[]): Promise<Set<string>> {
  const on = new Set<string>();
  await Promise.all(
    users.map(async (u) => {
      let factors = u.factors ?? [];
      try {
        const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: u.id });
        if (!error && data) factors = data.factors;
      } catch {
        // Keep what the user list said.
      }
      if (factors.some((f) => f.status === "verified")) on.add(u.id);
    }),
  );
  return on;
}
