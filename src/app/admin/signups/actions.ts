"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { addPhoto } from "@/lib/dj-photos";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { getCopy } from "@/lib/copy";
import { denverNightOf } from "@/lib/dates";
import {
  DEFAULT_VOTE_HOURS,
  drawNightLabel,
  drawNightTimes,
  drawNightWindow,
  drawRefusal,
  drawTarget,
  findDrawNight,
  type CalendarNight,
} from "@/lib/draw-night";
import { loadDrawTarget, nightWords } from "@/lib/draw-target";
import { nightSlug } from "@/lib/night-types";

/** Tonight's draw night: where a draw belongs, and the window it gives. */
type DrawNight = {
  id: string | null;
  label: string | null;
  opensAt: string;
  closesAt: string;
  /** "runs Fri Nov 13, 12:00 PM to Mon Nov 16, 12:00 PM MT". */
  runs: string;
};

const fmtDenver = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * Tonight's draw night on the calendar, made if it isn't there.
 *
 * Every Season 2 draw belongs to the draw night it happens on (Denver night,
 * 4 AM rollover). If staff haven't put tonight on the calendar, this adds it,
 * named "Night N" after the earlier draw nights, 7:30 PM doors and 8 PM start,
 * on the season's draw round when there is one. The night owns its voting
 * window: the first draw sets it to the Friday noon after the night, for the
 * season's hours (Admin → Content, s2.vote_hours, 72 by default), and every
 * later draw that night reuses it. Staff change a night's window on the
 * Voting page. If the calendar can't be read the draw still goes ahead, with
 * the same window and no night.
 *
 * Refused (nothing made, nothing changed) when tonight is already another of
 * the season's nights, a judged round or the final, say: draws only happen on
 * draw nights (drawRefusal).
 */
async function tonightsDrawNight(
  season: number,
  admin: { id?: string; email?: string | null },
  /**
   * From the draw form. On a day that isn't an Open Decks night the draw
   * must name the night it's for (this week's, `eventId`) and be confirmed,
   * or a new night for today must be confirmed: see `drawTarget`.
   */
  ask: { eventId?: string | null; confirmed?: boolean } = {},
): Promise<DrawNight | { refused: string }> {
  const t = await getCopy();
  const hours = Number(t("s2.vote_hours")) || DEFAULT_VOTE_HOURS;
  const nowMs = Date.now();
  const tonight = denverNightOf(new Date(nowMs));
  const usual = drawNightWindow(tonight, hours);
  const runs = (o: string, c: string) => `runs ${fmtDenver(Date.parse(o))} to ${fmtDenver(Date.parse(c))} MT`;
  const noNight: DrawNight = { id: null, label: null, ...usual, runs: runs(usual.opensAt, usual.closesAt) };

  const supabase = createSupabaseAdminClient();
  const cols = "id, label, kind, starts_at, status, round_id, vote_opens_at, vote_closes_at";
  const read = () => supabase.from("events").select(cols).eq("season", season);
  const [{ data: events, error }, { data: rounds }] = await Promise.all([
    read(),
    supabase.from("season_rounds").select("id, position").eq("season", season).eq("kind", "draw").order("position"),
  ]);
  if (error) {
    console.error("draw: couldn't read the calendar:", error.message);
    return noNight;
  }
  const drawRounds = new Set((rounds ?? []).map((r) => r.id as string));
  const refused = drawRefusal((events ?? []) as CalendarNight[], tonight, drawRounds);
  if (refused) return { refused };
  // Today isn't an Open Decks night: a last-minute add to this week's night,
  // or a new night for today. Either way, only once staff have confirmed which.
  const target = drawTarget((events ?? []) as CalendarNight[], tonight, drawRounds, nowMs);
  if (target.kind !== "tonight") {
    const what =
      target.kind === "late"
        ? `${target.night.label.trim() || "this week's night"} (${nightWords(target.date)})`
        : `a new night for today (${nightWords(target.date)})`;
    if (!ask.confirmed || (target.kind === "late" && ask.eventId !== target.night.id)) {
      return {
        refused: `Today isn't an Open Decks night. Tick the box to confirm this draw is for ${what}, then draw again.`,
      };
    }
  }
  let night = target.kind === "new" ? null : target.night;

  if (!night) {
    const label = drawNightLabel((events ?? []) as CalendarNight[], tonight, drawRounds);
    const times = drawNightTimes(tonight);
    const base = nightSlug(tonight, "lottery");
    for (let n = 1; n <= 9 && !night; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      const { data: made, error: makeError } = await supabase
        .from("events")
        .insert({
          slug,
          kind: "lottery",
          label,
          starts_at: times.startsAt,
          doors_at: times.doorsAt,
          season,
          round_id: (rounds?.[0]?.id as string | undefined) ?? null,
          hidden: false,
          vote_opens_at: usual.opensAt,
          vote_closes_at: usual.closesAt,
        })
        .select(cols)
        .maybeSingle();
      if (made) {
        night = made as CalendarNight;
        await recordAudit("event.create", { label, kind: "lottery", date: tonight, slug, via: "draw" }, admin);
        break;
      }
      if (makeError?.code !== "23505") {
        console.error("draw: couldn't add tonight's night:", makeError?.message);
        return noNight;
      }
      // Taken: another draw may have just made tonight's night. Use it if so.
      const { data: again } = await read();
      night = findDrawNight((again ?? []) as CalendarNight[], tonight, drawRounds);
    }
    if (!night) return noNight;
  }

  // A late add uses its own night's usual window, not one counted from today.
  const nightUsual = target.kind === "late" ? drawNightWindow(target.date, hours) : usual;
  if (!night.vote_opens_at || !night.vote_closes_at) {
    // First draw of a night with no window yet: give it the usual one. Only
    // if it's still empty, so two draws at once can't disagree.
    await supabase
      .from("events")
      .update({ vote_opens_at: nightUsual.opensAt, vote_closes_at: nightUsual.closesAt })
      .eq("id", night.id)
      .is("vote_opens_at", null)
      .is("vote_closes_at", null);
    const { data: fresh } = await supabase.from("events").select(cols).eq("id", night.id).maybeSingle();
    if (fresh) night = fresh as CalendarNight;
  }
  const opensAt = night.vote_opens_at ?? nightUsual.opensAt;
  const closesAt = night.vote_closes_at ?? nightUsual.closesAt;
  return { id: night.id, label: night.label, opensAt, closesAt, runs: runs(opensAt, closesAt) };
}

/**
 * Pulling a name out of the hat.
 *
 * Drawing is the moment an application becomes a competitor, so it does three
 * things at once and must not half-happen: it creates the DJ row, links the
 * entry to it, and marks the entry drawn. The link is what lets staff answer
 * "where did this DJ come from" months later, and it is what stops the same
 * person being drawn twice — a second draw finds the existing `dj_id` and stops.
 *
 * The DJ is created as a draft, not active. Drawing decides who plays; putting
 * them on the public board is a separate, deliberate act, and it is the one that
 * starts their 72-hour voting window.
 */

export type DrawResult = { ok: boolean; message: string };

/** A URL-safe slug, made unique against what is already on the board. */
async function uniqueSlug(stageName: string): Promise<string> {
  const base =
    stageName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "dj";

  const supabase = createSupabaseAdminClient();
  const { data } = await supabase.from("djs").select("slug").like("slug", `${base}%`);
  const taken = new Set((data ?? []).map((r) => r.slug as string));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function drawSignup(
  _prev: DrawResult | null,
  formData: FormData,
): Promise<DrawResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, message: "No entry given." };

  const supabase = createSupabaseAdminClient();
  const { data: entry, error } = await supabase
    .from("signups")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!entry) return { ok: false, message: "That entry has gone." };
  if (entry.dj_id) {
    return { ok: false, message: `${entry.stage_name} is already on the board.` };
  }

  // Season 2 draws go straight on the board: a live profile on the front page
  // with the season's shared voting window (Admin → Content → Season 2), and
  // none of Season 1's weekly clock or drawn email, whatever the form sends.
  const season = (entry.season as number | null) ?? 1;
  const seasonTwo = season >= 2;
  // Tonight's draw night (made if need be) and the window it owns. A draw is
  // never refused over a window: see `tonightsDrawNight`.
  const tonightsNight = seasonTwo
    ? await tonightsDrawNight(season, admin, {
        eventId: String(formData.get("event_id") ?? "") || null,
        confirmed: formData.get("confirm_night") === "yes",
      })
    : null;
  if (tonightsNight && "refused" in tonightsNight) return { ok: false, message: tonightsNight.refused };
  const drawNight = tonightsNight;
  const voteWindow = drawNight ? { opensAt: drawNight.opensAt, closesAt: drawNight.closesAt } : null;

  const links = (entry.links ?? {}) as Record<string, string>;

  // Put back in the hat earlier this season? Their profile is still there
  // (withdrawn): bring it back rather than making a second DJ beside it.
  const { returnedProfileFor } = await import("@/lib/redraw");
  const { data: withdrawn } = seasonTwo
    ? await supabase
        .from("djs")
        .select("id, slug, stage_name, booking_email, status, season, updated_at")
        .eq("season", season)
        .eq("status", "withdrawn")
    : { data: [] };
  const previous = returnedProfileFor(
    { email: (entry.email as string | null) ?? null, season },
    (withdrawn ?? []) as Parameters<typeof returnedProfileFor>[1],
  );

  const { data: dj, error: djError } = previous
    ? await supabase
        .from("djs")
        .update({
          status: "active",
          ...(voteWindow ? { voting_opens_at: voteWindow.opensAt, voting_closes_at: voteWindow.closesAt } : {}),
          entered_at: new Date().toISOString(),
          signed_agreement: true,
        })
        .eq("id", previous.id)
        .eq("status", "withdrawn")
        .select("id, slug")
        .maybeSingle()
    : await supabase
        .from("djs")
        .insert({
          slug: await uniqueSlug(entry.stage_name as string),
          stage_name: entry.stage_name,
          real_name: entry.real_name,
          city: entry.city ?? "Denver",
          genres: entry.genres ?? [],
          bio_short: entry.bio_short,
          photo_url: entry.photo_url,
          socials: links,
          booking_email: entry.email,
          // Season 1: drawn, not published; going live was a separate act.
          // Season 2: live at the draw, with the shared window already set.
          status: seasonTwo ? "active" : "draft",
          season,
          ...(voteWindow ? { voting_opens_at: voteWindow.opensAt, voting_closes_at: voteWindow.closesAt } : {}),
          entered_at: new Date().toISOString(),
          // They signed on the way in, so this is already true — and it is the
          // whole point of collecting the signature.
          signed_agreement: true,
        })
        .select("id, slug")
        .maybeSingle();

  if (djError) return { ok: false, message: `Couldn't add them: ${djError.message}` };
  if (!dj) return { ok: false, message: "Couldn't add them. Refresh the page and try again." };

  // Opening voting is a separate decision from drawing, and it is the one with
  // a clock on it: the 72 hours start here and cannot be restarted without
  // giving that DJ more time than everyone else got.
  let windowNote = "";
  /* The window the DJ actually gets, so the email states real dates rather
     than restating a rule that may have been edited in the Weeks panel. */
  let drawnWindow: { opensAt: string | null; closesAt: string | null } = {
    opensAt: null,
    closesAt: null,
  };
  if (!seasonTwo && formData.get("open_voting") === "on" && dj?.id) {
    const { error: pubError } = await supabase
      .from("djs")
      .update({ status: "active" })
      .eq("id", dj.id);
    // Their week's window, not 72 hours from this moment. See `open_week_voting_for`.
    const { error: openError } = await supabase.rpc("open_week_voting_for", { dj: dj.id });
    if (pubError || openError) {
      windowNote = ", but voting didn't open, do it from the DJ page.";
    } else {
      const { data: row } = await supabase
        .from("djs")
        .select("voting_opens_at, voting_closes_at")
        .eq("id", dj.id)
        .maybeSingle();
      drawnWindow = {
        opensAt: (row?.voting_opens_at as string | null) ?? null,
        closesAt: (row?.voting_closes_at as string | null) ?? null,
      };
      // What staff see in the panel has to match what the DJ is told, so it
      // says when voting opens rather than implying it already has.
      windowNote = row?.voting_closes_at
        ? ` Voting runs ${new Date(row.voting_opens_at as string).toLocaleString("en-US", {
            timeZone: "America/Denver",
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })} to ${new Date(row.voting_closes_at).toLocaleString("en-US", {
            timeZone: "America/Denver",
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })} MT.`
        : "";
    }
  }

  if (!seasonTwo && formData.get("notify") === "on") {
    const { sendDrawnNotice } = await import("@/lib/email");
    const sent = await sendDrawnNotice(
      String(entry.email),
      String(entry.stage_name),
      drawnWindow,
      dj?.slug ?? undefined,
    );
    if (!sent.sent) windowNote += " (couldn't email them)";
  }

  /*
   * Their own photograph, carried across as theirs.
   *
   * This is the only path in the whole site that produces an unmarked
   * photograph: a picture the competitor uploaded on the sign-up form, which
   * is theirs and is served untouched. Everything the venue puts in is marked,
   * and the venue never uploads a DJ's photograph on their behalf.
   */
  if (dj?.id && entry.photo_url) {
    const { error: photoError } = await addPhoto({
      djId: dj.id as string,
      ref: entry.photo_url as string,
      source: "own",
      by: "sign-up form",
    });
    if (photoError) console.error("signup photo not added to gallery:", photoError);
  }

  const { error: linkError } = await supabase
    .from("signups")
    .update({
      status: "drawn",
      dj_id: dj?.id ?? null,
      drawn_at: new Date().toISOString(),
      drawn_event_id: drawNight?.id ?? (String(formData.get("event_id") ?? "") || null),
    })
    .eq("id", id);

  if (linkError) {
    return {
      ok: false,
      message: `Added to the board, but the entry didn't link: ${linkError.message}`,
    };
  }

  await recordAudit("signup.draw", { signup_id: id, stage_name: entry.stage_name, dj_id: dj?.id }, admin);

  /*
   * Season 2: the you've-been-drawn email is not sent here. A draw can be a
   * mistake, and an email can't be taken back, so the hourly check sends it
   * at 8 AM the morning after the night, to whoever is still drawn then
   * (s2-drawn-mail.ts). Put someone back in the hat tonight and they never
   * hear a thing.
   */
  let emailNote = "";
  if (seasonTwo && dj?.id) {
    // A late add (this week's night, after the fact): the 8 AM send has
    // already passed for that night, so the next hourly check sends it.
    const late = formData.get("confirm_night") === "yes" && Boolean(formData.get("event_id"));
    emailNote = late
      ? " Their “You've been drawn” email goes within the hour."
      : " Their “You've been drawn” email goes at 8 AM tomorrow.";
  }

  revalidatePath("/admin/signups");
  revalidatePath("/admin/djs");
  revalidatePath("/admin");
  revalidatePath("/admin/checkin");
  if (drawNight?.id) {
    // The night it went on, which the draw may have just added.
    revalidatePath("/");
    revalidatePath("/admin/events");
    revalidatePath("/admin/voting");
    revalidatePath("/admin/board");
    revalidatePath("/shows");
  }
  return {
    ok: true,
    message: seasonTwo
      ? `${entry.stage_name} is drawn${drawNight?.label ? ` on ${drawNight.label}` : ""} and on the front page. Voting ${drawNight?.runs ?? "opens on the night's window"}.${
          drawNight && Date.parse(drawNight.closesAt) <= Date.now()
            ? ` That window has already closed, so nobody can vote for them yet: change ${drawNight.label ?? "it"} on the Voting page.`
            : ""
        }${previous ? " Their profile from before is back, same page and photos." : ""}${emailNote}`
      : formData.get("open_voting") === "on"
        ? `${entry.stage_name} is on the board.${windowNote}`
        : `${entry.stage_name} is on the board as a draft, publish them to put them on their week's clock.`,
  };
}

/** Withdrawn, no-showed, or a duplicate entry. */
export async function setSignupStatus(
  _prev: DrawResult | null,
  formData: FormData,
): Promise<DrawResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["pending", "drawn", "declined", "duplicate"].includes(status)) {
    return { ok: false, message: "Not a status an entry can be moved to." };
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("signups").update({ status }).eq("id", id);
  if (error) return { ok: false, message: error.message };
  await recordAudit("signup.status", { signup_id: id, status }, admin);

  revalidatePath("/admin/signups");
  return { ok: true, message: `Marked ${status}.` };
}


/**
 * Removing an entry outright.
 *
 * For mistakes and duplicates — the cases where the row should never have
 * existed, as opposed to a competitor who withdrew. Those keep their history by
 * being marked declined instead.
 *
 * If the entry was already drawn, the DJ row it created goes with it, but only
 * while that DJ has no votes. Once anyone has voted, deleting the DJ would take
 * real votes with it, and a duplicate is not worth that: the answer then is to
 * eliminate the DJ, not erase them.
 */
export async function deleteSignup(
  _prev: DrawResult | null,
  formData: FormData,
): Promise<DrawResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const id = String(formData.get("id") ?? "");
  const supabase = createSupabaseAdminClient();

  const { data: entry } = await supabase
    .from("signups")
    .select("stage_name, dj_id")
    .eq("id", id)
    .maybeSingle();
  if (!entry) return { ok: false, message: "That entry has already gone." };

  let note = "";
  if (entry.dj_id) {
    const { count } = await supabase
      .from("votes")
      .select("*", { count: "exact", head: true })
      .eq("dj_id", entry.dj_id);

    if (count && count > 0) {
      note = ` Their DJ page was kept, it already has ${count} vote${count === 1 ? "" : "s"}.`;
    } else {
      // A booked slot blocks the delete: the foreign key nulls the reference and
      // the slot's own constraint refuses a slot with no performer. Clear the
      // booking first or the delete fails with an error about event_slots.
      await supabase.from("event_slots").delete().eq("dj_id", entry.dj_id);
      await supabase.from("djs").delete().eq("id", entry.dj_id);
      note = " Their DJ page went with it.";
    }
  }

  const { error } = await supabase.from("signups").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  await recordAudit("signup.delete", { signup_id: id, stage_name: entry.stage_name }, admin);

  revalidatePath("/admin/signups");
  revalidatePath("/admin/djs");
  return { ok: true, message: `${entry.stage_name} deleted.${note}` };
}

/**
 * The door toggle: they're in the room, or they're not.
 *
 * Deliberately changes nothing else — not status, not the hat, not any email
 * audience. It exists so whoever holds the phone during the draw can see at a
 * glance which names are actually present, per the rule that you have to be
 * in the room to be drawn. A timestamp rather than a flag, so it expires on
 * its own: last week's check-in never reads as tonight's.
 */
export async function toggleCheckin(
  _prev: DrawResult | null,
  formData: FormData,
): Promise<DrawResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const id = String(formData.get("id") ?? "");
  const on = formData.get("on") === "true";
  const supabase = createSupabaseAdminClient();

  // On a day that isn't an Open Decks night, a check-in confirmed for this
  // week's night (`for_night`) is stamped at that night's start, so it counts
  // as that night's: the draw page and the draw then agree on who was here.
  let at = new Date().toISOString();
  const forNight = String(formData.get("for_night") ?? "");
  if (on && forNight) {
    const { CURRENT_SEASON } = await import("@/lib/signup-terms");
    const target = await loadDrawTarget(CURRENT_SEASON, Date.now());
    if (target?.kind !== "late" || target.night.id !== forNight) {
      return { ok: false, message: "That night has changed since the page loaded. Refresh and try again." };
    }
    at = new Date(target.night.starts_at).toISOString();
  }

  const { data: row, error } = await supabase
    .from("signups")
    .update({ checked_in_at: on ? at : null })
    .eq("id", id)
    .select("stage_name")
    .maybeSingle();

  if (error) {
    if (/checked_in_at|schema cache/i.test(error.message)) {
      return { ok: false, message: "Check-in isn't switched on yet, run migration 0014." };
    }
    return { ok: false, message: error.message };
  }

  // Both directions land in the activity log: who was marked present, who was
  // un-marked, by which admin, when. The check-in record itself.
  await recordAudit(
    "signup.checkin",
    { signup_id: id, stage_name: row?.stage_name, here: on },
    admin,
  );

  revalidatePath("/admin/signups");
  // The control room and the door list show the same entries and toggle.
  revalidatePath("/admin");
  revalidatePath("/admin/checkin");
  return { ok: true, message: "" };
}


/**
 * Correcting the details on an entry.
 *
 * People mistype their own email at the door, and the address is the only way
 * they hear anything — the code that lets them vote, the notice that they were
 * drawn, their week's results. Making somebody sign up again to fix one
 * character would mean a second agreement, a second row, and a duplicate to
 * clean up afterwards.
 *
 * Deliberately narrow. This edits contact details and nothing else: not the
 * status, not the check-in, and above all not the agreement. The signature,
 * its text, its hash and its version are evidence of what somebody agreed to
 * and are never rewritten by an admin form — changing where we send their mail
 * does not change what they signed.
 *
 * When the entry has already been drawn, the DJ row carries its own copy of
 * the address, and that is the one the competition actually emails. Both move
 * together or the fix does nothing on the night it matters.
 */
export async function editSignupDetails(
  _prev: DrawResult | null,
  formData: FormData,
): Promise<DrawResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Not signed in." };

  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, message: "Which entry?" };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const stageName = String(formData.get("stage_name") ?? "").trim();
  const realName = String(formData.get("real_name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();

  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) {
    return { ok: false, message: "That doesn't look like an email address." };
  }
  if (!stageName) return { ok: false, message: "A stage name is required." };
  if (!realName) return { ok: false, message: "A real name is required." };

  const supabase = createSupabaseAdminClient();

  const { data: before } = await supabase
    .from("signups")
    .select("email, stage_name, real_name, phone, dj_id, season")
    .eq("id", id)
    .maybeSingle();
  if (!before) return { ok: false, message: "That entry is gone." };

  // Someone else already holds this address. Two entries with one email means
  // one of them never gets told anything.
  if (email !== before.email) {
    const { data: clash } = await supabase
      .from("signups")
      .select("stage_name")
      .eq("email", email)
      .eq("season", before.season ?? 1)
      .neq("id", id)
      .maybeSingle();
    if (clash) {
      return {
        ok: false,
        message: `${clash.stage_name} already uses that address. Fix theirs first, or use a different one.`,
      };
    }
  }

  const { error } = await supabase
    .from("signups")
    .update({
      email,
      stage_name: stageName,
      real_name: realName,
      phone: phone || null,
    })
    .eq("id", id);
  if (error) return { ok: false, message: `Couldn't save that, ${error.message}` };

  // The board's copy, when they are already on it.
  let djUpdated = false;
  if (before.dj_id) {
    const { error: djError } = await supabase
      .from("djs")
      .update({ booking_email: email, stage_name: stageName })
      .eq("id", before.dj_id);
    djUpdated = !djError;
  }

  await recordAudit(
    "signup.edit",
    {
      signup_id: id,
      was: {
        email: before.email,
        stage_name: before.stage_name,
        real_name: before.real_name,
        phone: before.phone,
      },
      now: { email, stage_name: stageName, real_name: realName, phone: phone || null },
      dj_row_updated: djUpdated,
    },
    admin,
  );

  revalidatePath("/admin/signups");
  if (djUpdated) revalidatePath("/admin/djs");

  return {
    ok: true,
    message: djUpdated
      ? "Saved, and their DJ page was updated to match."
      : "Saved.",
  };
}

/**
 * Opening or closing entries.
 *
 * Writes the same stored value as the "Sign-ups, open or closed" field in
 * Admin → Content, so the two can never disagree. Closing hides the form on
 * /signup and the sign-up action refuses new entries; nobody already in the
 * hat is touched.
 */
export async function setSignupsState(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;
  const open = String(form.get("open") ?? "") === "yes";
  const supabase = createSupabaseAdminClient();
  await supabase
    .from("site_copy")
    .upsert(
      {
        key: "signups.state",
        value: open ? "open" : "closed",
        updated_at: new Date().toISOString(),
        updated_by: admin.email,
      },
      { onConflict: "venue_id,key" },
    );
  await recordAudit("copy.update", { signups: open ? "open" : "closed" }, admin);
  revalidatePath("/admin/signups");
  revalidatePath("/signup");
}
