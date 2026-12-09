import "server-only";
import { revalidatePath } from "next/cache";

import { recordAudit } from "./audit";
import { isMissingSchema } from "./rounds-data";
import { nightOrder, normalize } from "./s2-challengers";
import { loadAdminChallengers } from "./s2-challengers-data";
import { CURRENT_SEASON } from "./signup-terms";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Saving Knockout door tickets, shared by the staff door sheet and door
 * iPads. Not a server action: each caller checks who's asking first (a
 * signed-in admin, or a door iPad's pass) and passes who to log it as.
 * The database (challenger_add_tickets, migration 0053) adds them under a
 * lock, refuses once the night's results are published, and never lets a
 * count go below zero. Every change is in the activity log as "door.ticket".
 */

export type TicketResult =
  | { ok: true; djId: string; delta: number; tickets: number }
  | { ok: false; djId: string; delta: number; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** More than this many at once is a typo, not a group at the door. */
export const MAX_AT_ONCE = 50;

export function readTicketForm(form: FormData) {
  const djId = String(form.get("dj_id") ?? "");
  const eventId = String(form.get("event_id") ?? "");
  const delta = Number(form.get("delta"));
  const fail = (message: string): TicketResult => ({ ok: false, djId, delta: Number.isFinite(delta) ? delta : 0, message });
  return { djId, eventId, delta, fail };
}

export async function saveKnockoutTickets(
  form: FormData,
  actor: { id?: string; email?: string | null },
): Promise<TicketResult> {
  const { djId, eventId, delta, fail } = readTicketForm(form);
  if (!UUID.test(djId) || !UUID.test(eventId)) return fail("Something's off with this page. Reload it and try again.");
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_AT_ONCE) {
    return fail(`Type a number from 1 to ${MAX_AT_ONCE}.`);
  }

  const supabase = createSupabaseAdminClient();
  // The DJ's battle has to be on this night, so a page left open from another
  // night can't put tickets on the wrong one.
  const { data: battle } = await supabase
    .from("challenger_battles")
    .select("event_id")
    .eq("season", CURRENT_SEASON)
    .or(`dj_a.eq.${djId},dj_b.eq.${djId},dj_c.eq.${djId}`)
    .maybeSingle();
  if (!battle) return fail("That DJ isn't in a battle any more. Reload the page.");
  if (battle.event_id !== eventId) return fail("That DJ's battle has moved to another night. Reload the page.");

  const { data, error } = await supabase.rpc("challenger_add_tickets", {
    p_season: CURRENT_SEASON,
    p_dj: djId,
    p_delta: delta,
  });
  if (error) {
    if (isMissingSchema(error)) {
      return fail("Door tickets aren't switched on yet: a database update (migration 0053) needs applying first.");
    }
    if (error.code === "P0001" || error.code === "23514") return fail(error.message);
    return fail("That didn't save. Check the signal and tap again.");
  }
  const tickets = Number(data ?? 0);
  await recordAudit("door.ticket", { dj_id: djId, delta, tickets, event_id: eventId }, actor);
  revalidatePath("/admin/door");
  revalidatePath("/admin/tonight");
  revalidatePath("/door");
  return { ok: true, djId, delta, tickets };
}

export type DoorBattle = {
  id: string;
  n: number;
  djs: { id: string; name: string; tickets: number }[];
};

/** One night's battles in running order, with each DJ's door tickets. */
export async function loadDoorBattles(nightId: string): Promise<{ ok: true; battles: DoorBattle[] } | { ok: false; error: string }> {
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) return { ok: false, error: state.error };
  const name = (id: string) => state.djs.get(id)?.name ?? "Unknown DJ";
  const mine = state.battles.filter((b) => b.eventId === nightId && b.b !== null);
  const order = nightOrder(normalize(mine.map((b) => ({ id: b.id, eventId: b.eventId, position: b.position }))), nightId);
  return {
    ok: true,
    battles: order.map((slot, i) => {
      const b = mine.find((x) => x.id === slot.id)!;
      return {
        id: b.id,
        n: i + 1,
        djs: [
          { id: b.a, name: name(b.a), tickets: b.ticketsA },
          { id: b.b!, name: name(b.b!), tickets: b.ticketsB },
          ...(b.c ? [{ id: b.c, name: name(b.c), tickets: b.ticketsC }] : []),
        ],
      };
    }),
  };
}
