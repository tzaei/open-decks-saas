import { BRAND } from "./brand.ts";
/**
 * "You've been drawn", sent the morning after the draw, not at the draw.
 *
 * A draw can be a mistake (the wrong name tapped, someone who has to pull
 * out), and an email can't be taken back. So the draw itself sends nothing;
 * the hourly check sends it from 8 AM Denver the day after the Open Decks
 * night, to every DJ still drawn and still on the board then. A DJ put back
 * in the hat that night is no longer drawn, so never hears.
 *
 * Logged in `auto_emails` as kind "drawn", seq 0: one per DJ, ever (a DJ put
 * back and drawn again later still gets it once). Respects the pause and the
 * "drawn" switch; while either is off nothing is claimed, so it goes on the
 * next check once they're back on. Stops for a DJ once their voting has
 * closed: by then "Voting closed" has told them everything.
 */

import type { createSupabaseAdminClient } from "./supabase/server";
import { denverNightOf } from "./dates.ts";
import { denverLocalToMs } from "./denver-time.ts";
import { readAutoSettings } from "./voting-mail.ts";

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

const SITE = BRAND.site;
const PACE_MS = 550;
const BUDGET_MS = 90_000;

/** The hour the drawn emails go, Denver, the day after the night. */
export const DRAWN_HOUR = 8;

/** 8 AM Denver the day after the night a DJ was drawn on, ms. */
export function drawnSendAt(nightOf: string): number {
  const d = new Date(`${nightOf}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const next = d.toISOString().slice(0, 10);
  return denverLocalToMs(`${next}T${String(DRAWN_HOUR).padStart(2, "0")}:00`)!;
}

/** The night a draw belongs to: its event's, else the night of the draw itself. */
export function drawnNightOf(eventStartsAt: string | null | undefined, drawnAt: string | null | undefined): string | null {
  if (eventStartsAt) return denverNightOf(eventStartsAt);
  if (drawnAt) return denverNightOf(drawnAt);
  return null;
}

export type DrawnCandidate = {
  djId: string;
  stageName: string;
  email: string;
  slug: string;
  kitToken: string | null;
  opensAt: string | null;
  closesAt: string | null;
  /** When it goes, ms. */
  at: number;
};

/** Who is due now, from what was read. Pure. */
export function dueDrawn(list: DrawnCandidate[], logged: Set<string>, nowMs: number): DrawnCandidate[] {
  return list.filter(
    (c) => !logged.has(c.djId) && c.at <= nowMs && (!c.closesAt || Date.parse(c.closesAt) > nowMs),
  );
}

/** Every DJ still drawn and on the board this season, with when theirs goes. */
export async function loadDrawnCandidates(supabase: Supabase, season: number): Promise<DrawnCandidate[]> {
  const { data: signups, error } = await supabase
    .from("signups")
    .select("dj_id, email, stage_name, drawn_at, drawn_event_id")
    .eq("season", season)
    .eq("status", "drawn")
    .not("dj_id", "is", null);
  if (error) throw new Error(error.message);
  const ids = [...new Set((signups ?? []).map((s) => s.dj_id as string))];
  if (!ids.length) return [];
  const eventIds = [...new Set((signups ?? []).map((s) => s.drawn_event_id as string | null).filter(Boolean))] as string[];
  const [{ data: djs, error: djError }, { data: events }] = await Promise.all([
    supabase
      .from("djs")
      .select("id, stage_name, slug, status, kit_token, voting_opens_at, voting_closes_at")
      .in("id", ids)
      .eq("status", "active"),
    eventIds.length
      ? supabase.from("events").select("id, starts_at").in("id", eventIds)
      : Promise.resolve({ data: [] as { id: string; starts_at: string }[] }),
  ]);
  if (djError) throw new Error(djError.message);
  const startsOf = new Map((events ?? []).map((e) => [e.id as string, e.starts_at as string]));
  const djOf = new Map((djs ?? []).map((d) => [d.id as string, d]));
  const out: DrawnCandidate[] = [];
  const seen = new Set<string>();
  for (const s of signups ?? []) {
    const dj = djOf.get(s.dj_id as string);
    const email = ((s.email as string | null) ?? "").trim();
    if (!dj || seen.has(dj.id as string)) continue;
    const night = drawnNightOf(startsOf.get(s.drawn_event_id as string), s.drawn_at as string | null);
    if (!night) continue;
    seen.add(dj.id as string);
    out.push({
      djId: dj.id as string,
      stageName: (dj.stage_name as string) ?? (s.stage_name as string),
      email,
      slug: dj.slug as string,
      kitToken: (dj.kit_token as string | null) ?? null,
      opensAt: (dj.voting_opens_at as string | null) ?? null,
      closesAt: (dj.voting_closes_at as string | null) ?? null,
      at: drawnSendAt(night),
    });
  }
  return out;
}

/**
 * Drawn emails already handled. A "skipped" row from a draw made while the
 * switch was off doesn't count: that DJ still gets it once it's back on.
 */
async function loggedDrawn(supabase: Supabase): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("auto_emails")
    .select("dj_id, status, detail")
    .eq("kind", "drawn")
    .eq("seq", 0);
  if (error) throw new Error(error.message);
  return new Set(
    (data ?? [])
      .filter((r) => !(r.status === "skipped" && /switched off|paused/i.test((r.detail as string | null) ?? "")))
      .map((r) => r.dj_id as string),
  );
}

export type DrawnOutcome = { paused: boolean; sent: number; failed: { to: string; error: string }[]; deferred: number };

/** The hourly sweep for "You've been drawn". */
export async function runDrawnMail(supabase: Supabase, nowMs: number): Promise<DrawnOutcome> {
  const outcome: DrawnOutcome = { paused: false, sent: 0, failed: [], deferred: 0 };
  const settings = await readAutoSettings(supabase);
  if (settings.paused || !settings.on.drawn) return { ...outcome, paused: true };
  const { CURRENT_SEASON } = await import("./signup-terms");
  const due = dueDrawn(await loadDrawnCandidates(supabase, CURRENT_SEASON), await loggedDrawn(supabase), nowMs);
  if (!due.length) return outcome;
  const { sendDrawnNoticeS2 } = await import("./email");
  const started = Date.now();
  let first = true;
  for (const c of due) {
    if (Date.now() - started > BUDGET_MS) {
      outcome.deferred++;
      continue;
    }
    // Claim first (or take over a switched-off "skipped" row), so it only ever goes once.
    const row = {
      dj_id: c.djId,
      kind: "drawn",
      seq: 0,
      status: c.email ? "sending" : "skipped",
      email: c.email || null,
      detail: c.email ? null : "Not sent: no email address on file",
      updated_at: new Date(nowMs).toISOString(),
    };
    let claimId: string | null = null;
    const { data: claim } = await supabase
      .from("auto_emails")
      .upsert(row, { onConflict: "dj_id,kind,seq", ignoreDuplicates: true })
      .select("id");
    claimId = (claim?.[0]?.id as string | undefined) ?? null;
    if (!claimId) {
      const { data: took } = await supabase
        .from("auto_emails")
        .update(row)
        .eq("dj_id", c.djId)
        .eq("kind", "drawn")
        .eq("seq", 0)
        .eq("status", "skipped")
        .select("id");
      claimId = (took?.[0]?.id as string | undefined) ?? null;
    }
    if (!claimId || !c.email) continue;
    if (!first) await new Promise((resolve) => setTimeout(resolve, PACE_MS));
    first = false;
    const link = c.kitToken ? `${SITE}/kit/${c.kitToken}` : `${SITE}/djs/${c.slug}`;
    const mail = await sendDrawnNoticeS2(c.email, c.stageName, { opensAt: c.opensAt, closesAt: c.closesAt }, link);
    await supabase
      .from("auto_emails")
      .update({
        status: mail.sent ? "sent" : "failed",
        detail: mail.sent ? (mail.subject ?? "Sent") : `Didn't send: ${mail.error ?? "unknown error"}`,
        updated_at: new Date().toISOString(),
      })
      .eq("id", claimId);
    if (mail.sent) outcome.sent++;
    else outcome.failed.push({ to: c.stageName, error: mail.error ?? "unknown error" });
  }
  return outcome;
}
