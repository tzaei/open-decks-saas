import "server-only";
import { revalidatePath } from "next/cache";

import { recordAudit } from "./audit";
import { CURRENT_SEASON } from "./signup-terms";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Knockout DJ check-in (migration 0066): who has turned up for a night's
 * battles. Shared by the staff page and door devices; each caller checks who
 * is asking first and passes who to log it as.
 */

export type CheckInResult = { ok: true; djId: string; arrivedAt: string | null } | { ok: false; djId: string; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** DJ id → when they were checked in, for one night. */
export async function loadArrivals(eventId: string): Promise<Record<string, string>> {
  const { data } = await createSupabaseAdminClient()
    .from("challenger_arrivals")
    .select("dj_id, arrived_at")
    .eq("event_id", eventId);
  return Object.fromEntries((data ?? []).map((r) => [r.dj_id as string, r.arrived_at as string]));
}

export async function saveCheckIn(
  form: FormData,
  actor: { id?: string; email?: string | null },
): Promise<CheckInResult> {
  const djId = String(form.get("dj_id") ?? "");
  const eventId = String(form.get("event_id") ?? "");
  const here = form.get("here") === "1";
  const fail = (message: string): CheckInResult => ({ ok: false, djId, message });
  if (!UUID.test(djId) || !UUID.test(eventId)) return fail("Something's off with this page. Reload it and try again.");

  const supabase = createSupabaseAdminClient();
  // Only a DJ battling on this night can be checked in for it.
  const { data: battle } = await supabase
    .from("challenger_battles")
    .select("event_id")
    .eq("season", CURRENT_SEASON)
    .or(`dj_a.eq.${djId},dj_b.eq.${djId},dj_c.eq.${djId}`)
    .maybeSingle();
  if (!battle || battle.event_id !== eventId) return fail("That DJ isn't battling tonight any more. Reload the page.");

  let arrivedAt: string | null = null;
  if (here) {
    const { data, error } = await supabase
      .from("challenger_arrivals")
      .upsert(
        { season: CURRENT_SEASON, event_id: eventId, dj_id: djId, checked_in_by: actor.email ?? null },
        { onConflict: "event_id,dj_id", ignoreDuplicates: false },
      )
      .select("arrived_at")
      .single();
    if (error || !data) return fail("That didn't save. Check the signal and tap again.");
    arrivedAt = data.arrived_at as string;
  } else {
    const { error } = await supabase.from("challenger_arrivals").delete().eq("event_id", eventId).eq("dj_id", djId);
    if (error) return fail("That didn't save. Check the signal and tap again.");
  }
  await recordAudit("challenger.checkin", { dj_id: djId, event_id: eventId, here }, actor);
  revalidatePath("/admin/knockout-checkin");
  revalidatePath("/admin/knockout-nights");
  revalidatePath("/admin/tonight");
  revalidatePath("/door");
  return { ok: true, djId, arrivedAt };
}
