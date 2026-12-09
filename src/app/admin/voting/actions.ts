"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit, type AuditAction } from "@/lib/audit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { denverLocalToMs, formatDenver, hoursBetween } from "@/lib/denver-time";
import { CURRENT_SEASON } from "@/lib/signup-terms";

/**
 * Season 2 voting: the one place its times are set.
 *
 * - Each draw night owns its window (events.vote_opens_at/vote_closes_at).
 *   The first draw of the night sets it to the Friday noon after, for the
 *   season's hours (see tonightsDrawNight in ../signups/actions), and every
 *   DJ drawn that night gets it. saveDrawNightWindow moves a night's window
 *   and its DJs together. Nothing has to be set before a draw.
 * - Draw groups with no night on the calendar (drawn before draws were tied
 *   to a night) keep the windows stamped on their DJs, which are what
 *   /api/vote actually checks; changing those moves real deadlines.
 * - A scored night's window is saved by saveVoteWindow in ../tonight/actions
 *   (one database transaction, migration 0038), from this page's timeline.
 * - "Stop all voting now" is settings.voting_open, which overrides every
 *   window.
 */

export type VotingResult = { ok: boolean; message: string };

// Not yet in the AuditAction union in src/lib/audit.ts; the column is free text.
const AUDIT_ACTION = "voting.window" as AuditAction;

function readWindow(formData: FormData):
  | { ok: true; opens: number; closes: number }
  | { ok: false; message: string } {
  const opens = denverLocalToMs(String(formData.get("opens") ?? ""));
  const closes = denverLocalToMs(String(formData.get("closes") ?? ""));
  if (opens === null) return { ok: false, message: "Pick when voting opens." };
  if (closes === null) return { ok: false, message: "Pick when voting closes." };
  if (closes <= opens) return { ok: false, message: "Voting has to close after it opens." };
  return { ok: true, opens, closes };
}

function describe(opens: number, closes: number): string {
  const hours = hoursBetween(opens, closes);
  return `opens ${formatDenver(opens)}, closes ${formatDenver(closes)} (${hours} hour${hours === 1 ? "" : "s"})`;
}

function refresh() {
  revalidatePath("/admin/voting");
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/djs/[slug]", "page");
}

/**
 * The emergency switch: stop every vote for every DJ now, whatever their
 * window says, or let the windows decide again. Any signed-in admin can throw
 * it, since stopping is the safe direction and turning it back on only hands
 * control back to the windows. Logged as a settings change, so the Activity
 * log says "voting closed" / "voting opened".
 */
export async function setVotingStopped(
  _prev: VotingResult | null,
  formData: FormData,
): Promise<VotingResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };
  const stop = String(formData.get("stop") ?? "") === "true";

  const { error } = await createSupabaseAdminClient()
    .from("settings")
    .update({ voting_open: !stop })
    .eq("id", true);
  if (error) return { ok: false, message: `Couldn't change that: ${error.message}` };

  await recordAudit("settings.update", { voting_open: !stop, via: "voting page" }, admin);
  refresh();
  revalidatePath("/admin/settings");
  revalidatePath("/season-one");
  return {
    ok: true,
    message: stop
      ? "All voting is stopped. Nobody can vote for anyone until you turn it back on."
      : "Voting is back on. Each DJ can be voted for inside their own window again.",
  };
}

/**
 * Move one draw night's voting window: the night itself and the DJs drawn on
 * it who are still in that window. A DJ who has gone on to a round carries
 * the round's window and is left alone. Works before anyone is drawn too, so
 * a night can be set up ahead. Round nights are saved from Run the night
 * (round_set_vote_window), which refuses draw nights.
 */
export async function saveDrawNightWindow(
  _prev: VotingResult | null,
  formData: FormData,
): Promise<VotingResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const eventId = String(formData.get("event_id") ?? "");
  if (!eventId) return { ok: false, message: "Which night?" };
  const w = readWindow(formData);
  if (!w.ok) return w;

  const supabase = createSupabaseAdminClient();
  const { data: night, error: nightError } = await supabase
    .from("events")
    .select("id, label, kind, status, season, round_id, vote_opens_at, vote_closes_at")
    .eq("id", eventId)
    .maybeSingle();
  if (nightError) return { ok: false, message: nightError.message };
  if (!night || (night.season as number | null) !== CURRENT_SEASON || night.status === "cancelled") {
    return { ok: false, message: "That night isn't on this season's calendar any more." };
  }
  let drawRound = !night.round_id && night.kind === "lottery";
  if (night.round_id) {
    const { data: round } = await supabase.from("season_rounds").select("kind").eq("id", night.round_id).maybeSingle();
    drawRound = round?.kind === "draw";
  }
  if (!drawRound) {
    return { ok: false, message: "That's a round night. Rounds after the draw nights are judges only, so they have no voting times." };
  }

  const opensAt = new Date(w.opens).toISOString();
  const closesAt = new Date(w.closes).toISOString();
  const was = { opens_at: night.vote_opens_at as string | null, closes_at: night.vote_closes_at as string | null };

  // The DJs drawn on it, still in, and still on this night's window (or none).
  const { data: drawn } = await supabase
    .from("signups")
    .select("dj_id")
    .eq("drawn_event_id", eventId)
    .not("dj_id", "is", null);
  const drawnIds = (drawn ?? []).map((r) => r.dj_id as string);
  const { data: djs, error: djError } = drawnIds.length
    ? await supabase
        .from("djs")
        .select("id, stage_name, voting_opens_at, voting_closes_at")
        .in("id", drawnIds)
        .eq("season", CURRENT_SEASON)
        .eq("status", "active")
    : { data: [], error: null };
  if (djError) return { ok: false, message: djError.message };
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    (!a && !b) || Boolean(a && b && Date.parse(a) === Date.parse(b));
  const onThisWindow = (djs ?? []).filter(
    (d) =>
      (!d.voting_opens_at && !d.voting_closes_at) ||
      (same(d.voting_opens_at as string | null, was.opens_at) && same(d.voting_closes_at as string | null, was.closes_at)) ||
      (!was.opens_at && !was.closes_at),
  );

  const { error } = await supabase
    .from("events")
    .update({ vote_opens_at: opensAt, vote_closes_at: closesAt })
    .eq("id", eventId);
  if (error) return { ok: false, message: `Couldn't save that: ${error.message}` };
  if (onThisWindow.length) {
    const { error: moveError } = await supabase
      .from("djs")
      .update({ voting_opens_at: opensAt, voting_closes_at: closesAt })
      .in(
        "id",
        onThisWindow.map((d) => d.id as string),
      )
      .eq("season", CURRENT_SEASON)
      .eq("status", "active");
    if (moveError) {
      return { ok: false, message: `The night moved, but its DJs didn't: ${moveError.message}. Save again.` };
    }
  }

  await recordAudit(
    AUDIT_ACTION,
    {
      scope: "draw_night",
      event_id: eventId,
      label: night.label,
      opens_at: opensAt,
      closes_at: closesAt,
      was,
      djs: onThisWindow.map((d) => ({
        id: d.id,
        stage_name: d.stage_name,
        was: { opens_at: d.voting_opens_at, closes_at: d.voting_closes_at },
      })),
    },
    admin,
  );
  refresh();
  revalidatePath("/admin/djs");
  revalidatePath("/admin/board");

  const who = onThisWindow.length ? ` and ${onThisWindow.length === 1 ? "its 1 DJ" : `its ${onThisWindow.length} DJs`}` : "";
  return { ok: true, message: `Saved. ${String(night.label)}${who}: votes ${describe(w.opens, w.closes)}.` };
}

/**
 * Move the window for DJs already on the board: a whole group, or one DJ.
 * Only Season 2 active rows are touched, whatever ids the form sends.
 */
export async function saveBoardWindow(
  _prev: VotingResult | null,
  formData: FormData,
): Promise<VotingResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const ids = String(formData.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length) return { ok: false, message: "No DJs given." };

  const w = readWindow(formData);
  if (!w.ok) return w;

  const opensAt = new Date(w.opens).toISOString();
  const closesAt = new Date(w.closes).toISOString();
  const supabase = createSupabaseAdminClient();

  const { data: before, error: readError } = await supabase
    .from("djs")
    .select("id, stage_name, voting_opens_at, voting_closes_at")
    .in("id", ids)
    .eq("season", 2)
    .eq("status", "active");
  if (readError) return { ok: false, message: readError.message };
  if (!before?.length) return { ok: false, message: "Those DJs aren't on the Season 2 board any more." };

  const { error } = await supabase
    .from("djs")
    .update({ voting_opens_at: opensAt, voting_closes_at: closesAt })
    .in(
      "id",
      before.map((r) => r.id as string),
    )
    .eq("season", 2)
    .eq("status", "active");
  if (error) return { ok: false, message: `Couldn't save that: ${error.message}` };

  const scope = String(formData.get("scope") ?? "group") === "dj" ? "dj" : "group";
  await recordAudit(
    AUDIT_ACTION,
    {
      scope,
      opens_at: opensAt,
      closes_at: closesAt,
      djs: before.map((r) => ({
        id: r.id,
        stage_name: r.stage_name,
        was: { opens_at: r.voting_opens_at, closes_at: r.voting_closes_at },
      })),
    },
    admin,
  );
  refresh();
  revalidatePath("/admin/djs");

  const who = before.length === 1 ? String(before[0]!.stage_name) : `${before.length} DJs`;
  return { ok: true, message: `Saved. ${who}: votes ${describe(w.opens, w.closes)}.` };
}
