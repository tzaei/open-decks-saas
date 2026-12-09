import { loadAdminChallengers } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

import type { SeedBattle } from "@/lib/knockout-seeding";

import { KnockoutBoard } from "./KnockoutBoard";
import { KnockoutChanges, type ByeSpot, type ChangeBattle, type ChangeNight, type WaitingDj } from "./KnockoutChanges";
import { PublishChangesBox } from "./PublishChangesBox";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });

/**
 * "Someone can't make it?" for the Knockouts, for any admin: swap two DJs,
 * move a battle to another night, or take someone out of the three-way.
 * Only battles that haven't started (no scores, tickets or result) can change.
 * Shows nothing until the battles are locked.
 */
export async function KnockoutChangesPanel({
  open = false,
  board,
}: {
  open?: boolean;
  /** Show the drag-and-drop battle board first, opening on this night (with who's checked in). */
  board?: { eventId?: string; arrivals?: Record<string, string> };
}) {
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready || !state.record?.lockedAt) return null;

  const { data: events } = await createSupabaseAdminClient()
    .from("events")
    .select("id, label, starts_at, status, results_published_at")
    .eq("season", CURRENT_SEASON)
    .eq("kind", "challenger")
    .neq("status", "cancelled")
    .order("starts_at");
  const nights: ChangeNight[] = (events ?? [])
    .filter((e) => !e.results_published_at)
    .map((e) => ({ id: e.id as string, label: e.label as string, day: day(e.starts_at as string) }));
  const nightOf = new Map(nights.map((n) => [n.id, n]));

  const name = (id: string | null) => (id ? (state.djs.get(id)?.name ?? "Unknown DJ") : null);
  const battles: ChangeBattle[] = state.battles
    .filter((b) => b.b && b.eventId && nightOf.has(b.eventId))
    // Door tickets don't stop a change (they go with their DJ); judges' scores or a result do.
    .filter((b) => !b.winner && !b.publishedAt && b.scoreA === null && b.scoreB === null && b.scoreC === null)
    .sort((x, y) => x.position - y.position)
    .map((b) => ({
      id: b.id,
      eventId: b.eventId!,
      position: b.position,
      tickets: b.ticketsA + b.ticketsB + b.ticketsC,
      djs: [
        { id: b.a, name: name(b.a)!, seed: b.seedA },
        { id: b.b!, name: name(b.b)!, seed: b.seedB ?? 0 },
        ...(b.c ? [{ id: b.c, name: name(b.c)!, seed: b.seedC ?? 0 }] : []),
      ],
    }));
  if (battles.length === 0 && !nights.length) return null;
  // Every battle on a night, started or not: the seeding as it stands, for the warnings.
  const all: SeedBattle[] = state.battles
    .filter((b) => b.b && b.eventId)
    .map((b) => ({
      id: b.id,
      eventId: b.eventId,
      djs: [
        { id: b.a, name: name(b.a)!, seed: b.seedA },
        { id: b.b!, name: name(b.b)!, seed: b.seedB ?? 0 },
        ...(b.c ? [{ id: b.c, name: name(b.c)!, seed: b.seedC ?? 0 }] : []),
      ],
    }));

  // The waiting list (no night yet), who's out but could come back, and who's straight through.
  const { data: holdRows } = await createSupabaseAdminClient()
    .from("challenger_holds")
    .select("dj_id, seed, note, created_at")
    .eq("season", CURRENT_SEASON)
    .order("seed");
  const waiting: WaitingDj[] = (holdRows ?? []).map((h) => ({
    id: h.dj_id as string,
    name: name(h.dj_id as string) ?? "Unknown DJ",
    seed: Number(h.seed ?? 0),
    note: (h.note as string | null) ?? null,
  }));
  const inBattle = new Set(state.battles.flatMap((b) => [b.a, b.b, b.c]).filter(Boolean));
  const out: WaitingDj[] = state.seeds
    .filter((s) => !inBattle.has(s.djId) && !waiting.some((w) => w.id === s.djId) && state.djs.get(s.djId)?.status === "eliminated")
    .map((s) => ({ id: s.djId, name: name(s.djId) ?? "Unknown DJ", seed: s.seed, note: null }));
  const byes: ByeSpot[] = state.battles
    .filter((b) => !b.b && b.eventId && nightOf.has(b.eventId))
    .map((b) => ({ battleId: b.id, eventId: b.eventId!, dj: { id: b.a, name: name(b.a)!, seed: b.seedA } }));

  const confirmed = Boolean(state.record.confirmedAt);

  const changes = (
    <KnockoutChanges
      battles={battles}
      all={all}
      nights={nights}
      waiting={waiting}
      out={out}
      byes={byes}
      confirmed={confirmed}
      open={open || waiting.length > 0}
    />
  );
  // Saved changes email nobody until they're published.
  const publish = confirmed ? <PublishChangesBox /> : null;
  if (!board)
    return (
      <>
        {publish}
        {changes}
      </>
    );
  return (
    <>
      {publish}
      <KnockoutBoard
        battles={battles}
        all={all}
        nights={nights}
        waiting={waiting}
        byes={byes}
        confirmed={confirmed}
        arrivals={board.arrivals}
        arrivalsEvent={board.eventId ?? null}
        startNight={board.eventId ?? null}
      />
      {changes}
    </>
  );
}
