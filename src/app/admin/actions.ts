"use server";

import { revalidatePath } from "next/cache";

import { addPhoto } from "@/lib/dj-photos";
import { after } from "next/server";

import { getAdminUser, getSuperadminUser, resolveMediaUrl } from "@/lib/admin";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { uploadDjPhoto } from "@/lib/storage";
import { siteOrigin } from "@/lib/site-url";
import { recordAudit } from "@/lib/audit";
import { denverToday, toDenverISO, voteDay } from "@/lib/dates";
import { canonicalSocial, type SocialPlatform } from "@/lib/socials";
import {
  DEFAULT_DOORS,
  DEFAULT_ROOM,
  DEFAULT_STARTS,
  NIGHT_TYPE_NAME_MAX,
  SEASON2_NIGHT_TYPES,
  defaultNightName,
  isNightKind,
  nightKindForRound,
  nightSlug,
  nightTypeCopyKey,
} from "@/lib/night-types";
import { hasAnyScore, isOneNightRound } from "@/lib/rounds";
import {
  ROUNDS_OFF_MESSAGE,
  getSeasonRound,
  isMissingSchema,
  listRounds,
  unmarkedNightIsSeason,
} from "@/lib/rounds-data";
import {
  MAX_PLANNED_NIGHTS,
  nightTimes,
  planProblems,
  type PlanExisting,
  type PlannedNight,
} from "@/lib/season-plan";
import { CURRENT_SEASON } from "@/lib/signup-terms";

/**
 * Every action re-checks the admin claim on the server. A hidden button in the
 * UI is not access control.
 */
async function requireAdmin() {
  const user = await getAdminUser();
  if (!user) throw new Error("Not authorized.");
  return user;
}

/**
 * The second tier.
 *
 * Staff accounts exist to run a night: publish a DJ, draw a name, tap the
 * door counter. Anything that rewrites the competition itself — settings,
 * site copy, voiding votes, deleting people — needs the superadmin claim.
 * Every destructive or org-level action below calls this instead of
 * requireAdmin, so hiding a button is never what the security rests on.
 */
async function requireSuperadmin() {
  const user = await getSuperadminUser();
  if (!user) throw new Error("Not authorized, this needs a superadmin.");
  return user;
}

/** What a save reports back to the form that triggered it. */
export type ActionResult = { ok: boolean; message: string };

/**
 * What one guest at the door is worth.
 *
 * Bringing people to the room counts for more than a tap from a sofa, and this
 * is the whole of that rule — one number, named, so the door screen and the
 * ledger can never drift from what actually gets added.
 */
const DOOR_VOTES_PER_GUEST = 2;

/**
 * Every link a competitor can have.
 *
 * `website` was missing from the old list, so even the platforms the code did
 * know about did not cover what the sign-up form collects.
 */
const SOCIAL_PLATFORMS = [
  "instagram",
  "soundcloud",
  "spotify",
  "youtube",
  "tiktok",
  "twitch",
  "website",
] as const;

/**
 * Draw every poster for a competitor, so nobody has to wait for the first one.
 *
 * Rendering one is about five seconds of satori and resvg, there are five
 * layouts across two shapes, and the edge only holds what somebody has already
 * asked for. That put the whole cost on the first visitor — usually the DJ
 * themselves, just off stage, trying to post something.
 *
 * Runs through `after`, so it happens once the response has gone and the draw
 * itself stays instant for whoever is working the room. All ten go at once:
 * they are independent, and in sequence they would take the better part of a
 * minute.
 *
 * Best effort throughout. A poster that fails to warm is merely slow later,
 * and that must never be allowed to fail a draw.
 */
function warmPosters(slug: string): void {
  // The address is read now, while the request is still here; `after` runs
  // once it has gone. Never a fixed address: each venue has its own.
  const base = siteOrigin().catch(() => null);
  after(async () => {
    const origin = await base;
    if (!origin) return;
    const urls = [0, 1, 2, 3, 4].flatMap((v) =>
      ["feed", "square"].map((size) => `${origin}/djs/${slug}/post/${size}?v=${v}`),
    );
    await Promise.allSettled(
      urls.map((url) =>
        fetch(url, { cache: "no-store", signal: AbortSignal.timeout(55_000) }),
      ),
    );
  });
}

export async function updateSettings(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await requireSuperadmin();
  const supabase = createSupabaseAdminClient();

  // Voting on/off isn't on this form any more: it is the "Stop all voting
  // now" switch on the Voting page (setVotingStopped), so it is left alone.
  const { error } = await supabase
    .from("settings")
    .update({
      challenges_enabled: formData.get("challenges_enabled") === "on",
      tally_visibility: String(formData.get("tally_visibility") ?? "rank_only"),
      current_round: Number(formData.get("current_round") ?? 0),
      challenge_range: Number(formData.get("challenge_range") ?? 10),
      ip_registration_cap: Number(formData.get("ip_registration_cap") ?? 25),
      announcement_banner:
        String(formData.get("announcement_banner") ?? "").trim() || null,
      competition_start: String(formData.get("competition_start")),
      competition_end: String(formData.get("competition_end")),
      finale_date: String(formData.get("finale_date")) || null,
    })
    .eq("id", true);

  if (error) {
    // The Final mode arrives with migration 0005. Until that has run, Postgres
    // rejects the label, and its own wording ("invalid input value for enum")
    // tells nobody here what to actually do about it.
    const missingFinal =
      /invalid input value for enum/i.test(error.message) &&
      /final/i.test(error.message);
    return {
      ok: false,
      message: missingFinal
        ? "Final standings need the pending SQL, run RUN-THIS-IN-SQL-EDITOR-pending.sql first"
        : `Couldn't save, ${error.message}`,
    };
  }

  await recordAudit("settings.update", {
    tally_visibility: String(formData.get("tally_visibility") ?? ""),
  }, admin);

  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/shows");
  revalidatePath("/rules");
  return { ok: true, message: "Saved, the site is updated" };
}

export async function upsertDj(formData: FormData) {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();

  const id = String(formData.get("id") ?? "").trim();
  const genres = String(formData.get("genres") ?? "")
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);

  /*
   * Links, merged onto what is already there — never rebuilt from the form.
   *
   * This used to start from an empty object and fill it from six inputs, while
   * the form only rendered one of them. Every save through the admin panel
   * therefore deleted a DJ's SoundCloud, Spotify, YouTube, TikTok and website
   * and kept only their Instagram. Twenty of the twenty-one competitors on the
   * board were one edit away from losing links they gave us at sign-up.
   *
   * A field that is absent from the form is left alone; a field that is
   * present and empty is a deliberate removal. That way a form which does not
   * render every platform can never silently drop the ones it omits.
   */
  const existing = id
    ? ((
        await supabase.from("djs").select("socials").eq("id", id).maybeSingle()
      ).data?.socials as Record<string, string> | null) ?? {}
    : {};
  const socials: Record<string, string> = { ...existing };
  for (const platform of SOCIAL_PLATFORMS) {
    const field = `social_${platform}`;
    if (!formData.has(field)) continue;
    const handle = String(formData.get(field) ?? "").trim();
    if (!handle) {
      delete socials[platform];
      continue;
    }
    // Through the same normaliser the sign-up form uses, so a link typed in
    // the admin panel can't reintroduce the broken-hostname bug by hand.
    const url = canonicalSocial(platform as SocialPlatform, handle);
    if (url) socials[platform] = url;
  }

  const slug = String(formData.get("slug") ?? "").trim();
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error("Slug must be lowercase letters, numbers, and dashes only.");
  }
  // An upload wins; otherwise keep whatever URL the field already holds.
  const uploaded = await uploadDjPhoto(formData.get("photo_file") as File | null, slug);
  const uploadedPress = await uploadDjPhoto(
    formData.get("press_photo_file") as File | null,
    slug,
    "press",
  );

  const row = {
    slug,
    stage_name: String(formData.get("stage_name") ?? "").trim(),
    real_name: String(formData.get("real_name") ?? "").trim() || null,
    city: String(formData.get("city") ?? "Denver").trim(),
    bio_short: String(formData.get("bio_short") ?? "").trim() || null,
    bio_long: String(formData.get("bio_long") ?? "").trim() || null,
    genres,
    /* An upload wins, then a deliberate removal, then whatever was already
       there. Without the middle case the hidden field resubmits the current
       URL every save, so a photo could be swapped but never taken down. */
    photo_url:
      uploaded ??
      (formData.get("photo_remove") === "on"
        ? null
        : String(formData.get("photo_url") ?? "").trim() || null),
    press_photo_url:
      uploadedPress ?? (String(formData.get("press_photo_url") ?? "").trim() || null),
    signed_agreement: formData.get("signed_agreement") === "on",
    booking_email: String(formData.get("booking_email") ?? "").trim() || null,
    socials,
    status: String(formData.get("status") ?? "draft"),
    display_order: Number(formData.get("display_order") ?? 0),
    ladder_rank: formData.get("ladder_rank")
      ? Number(formData.get("ladder_rank"))
      : null,
  };

  const save = (data: typeof row | Omit<typeof row, "signed_agreement">) =>
    id
      ? supabase.from("djs").update(data).eq("id", id)
      : supabase
          .from("djs")
          .insert({ ...data, entered_at: new Date().toISOString() });

  let { error } = await save(row);

  // The agreement column arrives with migration 0004. Until that has been run
  // against this project, saving a DJ should still work rather than fail on a
  // field nobody has asked for yet.
  // Same shape of guard as the agreement column: the press photo arrives with
  // migration 0017, and until that has run a DJ must still be savable.
  if (error && /press_photo_url/.test(error.message)) {
    const withoutPress = { ...row };
    delete (withoutPress as Partial<typeof row>).press_photo_url;
    ({ error } = await save(withoutPress));
  }

  if (error && /signed_agreement/.test(error.message)) {
    const withoutAgreement = { ...row };
    delete (withoutAgreement as Partial<typeof row>).signed_agreement;
    ({ error } = await save(withoutAgreement));
  }

  if (error) throw new Error(`Couldn't save that DJ: ${error.message}`);

  /*
   * Anything staff upload goes into the gallery, marked.
   *
   * Both file fields on this form are the venue putting a photograph in, so
   * both record as `venue` and both get the watermark. The venue never uploads
   * a competitor's own photograph on their behalf — the only unmarked pictures
   * on the site are the ones a DJ submitted themselves on the sign-up form,
   * and this is what keeps that true.
   *
   * The gallery is additive, so a second upload joins the first rather than
   * replacing it, and the newest becomes the one that leads.
   */
  if (uploaded || uploadedPress) {
    const { data: saved } = await supabase
      .from("djs")
      .select("id")
      .eq("slug", slug)
      .maybeSingle();

    if (saved?.id) {
      for (const ref of [uploadedPress, uploaded]) {
        if (!ref) continue;
        const { error: photoError } = await addPhoto({
          djId: saved.id as string,
          ref,
          source: "venue",
          by: admin?.email ?? "admin",
        });
        // The DJ is already saved and the columns already hold the URL, so a
        // gallery that is one migration behind must not fail the save.
        if (photoError) console.error("photo not added to gallery:", photoError);
      }
    }
  }

  // Putting a competitor on the board is what puts them on their week's clock.
  //
  // Done here rather than in the form because it is a consequence of going
  // live, not a thing staff should have to remember to do second — the window
  // is the fairness guarantee the agreement makes, and a DJ who was switched on
  // but whose clock was never started would collect votes forever.
  //
  // `open_week_voting_for` reads the week's own row, so a name made live on
  // Wednesday and one made live on Thursday land on the same Friday-to-Monday
  // window and therefore the same board. It is idempotent: saving this DJ
  // again, or toggling them off and back on to fix a typo, does not move their
  // window. Failures are logged and swallowed, because the migration may not
  // have run yet and a missing function must not stop staff saving a DJ.
  if (row.status === "active") {
    // On a create there is no id in hand, and the insert above doesn't return
    // one — the slug is unique, so it identifies the row either way.
    const { data: saved } = await supabase
      .from("djs")
      .select("id")
      .eq("slug", row.slug)
      .maybeSingle();
    if (saved?.id) {
      const { error: windowError } = await supabase.rpc("open_week_voting_for", {
        dj: saved.id,
      });
      if (windowError && !/could not find the function/i.test(windowError.message)) {
        console.error("open_week_voting_for failed:", windowError.message);
      }
    }
    // Going live is the moment they become shareable, so it is the moment
    // their posters should already exist.
    warmPosters(row.slug);
  }

  await recordAudit(id ? "dj.update" : "dj.create", { stage_name: row.stage_name, slug: row.slug }, admin);

  revalidatePath("/");
  revalidatePath("/admin/djs");
  revalidatePath(`/djs/${row.slug}`);
}

/** Paste any URL; the app works out what it is and how to embed it. */
export async function addMedia(formData: FormData) {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();

  const url = String(formData.get("url") ?? "").trim();
  const djId = String(formData.get("dj_id") ?? "");
  if (!url || !djId) throw new Error("A DJ and a URL are both required.");

  const { kind, providerId } = resolveMediaUrl(url);

  const { error } = await supabase.from("dj_media").insert({
    dj_id: djId,
    kind,
    url,
    provider_id: providerId,
    title: String(formData.get("title") ?? "").trim() || null,
    sort_order: Number(formData.get("sort_order") ?? 0),
  });

  if (error) throw new Error(`Couldn't attach that link: ${error.message}`);
  await recordAudit("media.add", { dj_id: djId, kind, url }, admin);
  revalidatePath("/admin/djs");
}

export async function deleteMedia(formData: FormData) {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();
  const id = String(formData.get("id") ?? "");
  const { error } = await supabase.from("dj_media").delete().eq("id", id);
  if (error) throw new Error(`Couldn't remove that link: ${error.message}`);
  await recordAudit("media.delete", { media_id: id }, admin);
  revalidatePath("/admin/djs");
}

export async function upsertEvent(formData: FormData) {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();

  const id = String(formData.get("id") ?? "").trim();

  const row = {
    slug: String(formData.get("slug") ?? "").trim(),
    kind: String(formData.get("kind") ?? "lottery"),
    label: String(formData.get("label") ?? "").trim(),
    tagline: String(formData.get("tagline") ?? "").trim() || null,
    round_number: formData.get("round_number")
      ? Number(formData.get("round_number"))
      : null,
    starts_at: toDenverISO(String(formData.get("starts_at"))),
    status: String(formData.get("status") ?? "scheduled"),
    twitch_url: String(formData.get("twitch_url") ?? "").trim() || null,
    youtube_url: String(formData.get("youtube_url") ?? "").trim() || null,
    recap_url: String(formData.get("recap_url") ?? "").trim() || null,
  };

  const { error } = id
    ? await supabase.from("events").update(row).eq("id", id)
    : await supabase.from("events").insert(row);

  if (error) throw new Error(`Couldn't save that night: ${error.message}`);
  await recordAudit(id ? "event.update" : "event.create", { label: row.label, slug: row.slug }, admin);

  revalidatePath("/");
  revalidatePath("/shows");
  revalidatePath("/admin/events");
}

/** Removing a vote also has to remove it from the aggregate. */
export async function removeVote(formData: FormData) {
  const admin = await requireSuperadmin();
  const supabase = createSupabaseAdminClient();
  const id = String(formData.get("id") ?? "");

  const { data: vote } = await supabase
    .from("votes")
    .select("dj_id, vote_date")
    .eq("id", id)
    .maybeSingle();

  const { error } = await supabase.from("votes").delete().eq("id", id);
  if (error) throw new Error(`Couldn't remove that vote: ${error.message}`);
  await recordAudit("vote.remove", { vote_id: id, dj_id: vote?.dj_id }, admin);

  if (vote?.dj_id) {
    // Compared against vote_date, so it has to be the vote day.
    const today = voteDay();
    const { data: tally } = await supabase
      .from("vote_tallies")
      .select("total_votes, today_votes")
      .eq("dj_id", vote.dj_id)
      .maybeSingle();

    if (tally) {
      await supabase
        .from("vote_tallies")
        .update({
          total_votes: Math.max(0, tally.total_votes - 1),
          today_votes: vote.vote_date === today
            ? Math.max(0, tally.today_votes - 1)
            : tally.today_votes,
        })
        .eq("dj_id", vote.dj_id);
    }
  }

  revalidatePath("/admin/votes");
  revalidatePath("/");
}

export async function updateDjStatus(formData: FormData) {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "draft");

  const { error } = await supabase.from("djs").update({ status }).eq("id", id);
  if (error) throw new Error(`Couldn't update status: ${error.message}`);

  // The dropdown is the fastest way a DJ goes live, and going live is what
  // puts them on their week's clock. The rpc is idempotent, so toggling
  // someone off and back on can never move their window.
  if (status === "active") {
    const { error: windowError } = await supabase.rpc("open_week_voting_for", { dj: id });
    if (windowError) console.error("open_week_voting_for failed:", windowError.message);

    // `alignWindowToCohort` is no longer called here. It existed to repair a
    // window computed from the moment of the draw — the bug DJ Hayze hit when
    // he was added the following afternoon and got a deadline a day later than
    // the people he was competing against. The week's row now answers that
    // directly: whenever in the week somebody is made live, they get the same
    // Friday-to-Monday window as everyone else in it, so there is nothing left
    // to realign afterwards.

    const { data: live } = await supabase
      .from("djs")
      .select("slug")
      .eq("id", id)
      .maybeSingle();
    if (live?.slug) warmPosters(live.slug);
  }

  await recordAudit("dj.status", { dj_id: id, status }, admin);

  revalidatePath("/");
  revalidatePath("/djs");
  revalidatePath("/admin/djs");
}

/** Add door votes for a DJ — every guest at the door is worth 2 votes. */
/**
 * One DJ's door guests, applied.
 *
 * Shared by the single add and the end-of-night batch so the two can never
 * disagree about what a guest is worth or which day it lands on.
 */
async function applyDoorGuests(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  djId: string,
  guests: number,
  admin: { id?: string; email?: string | null },
): Promise<number> {
  const count = guests * DOOR_VOTES_PER_GUEST;

  // Door votes land in the same today_votes bucket as cast votes, so they
  // must be dated the same way.
  const today = voteDay();
  const { data: tally } = await supabase
    .from("vote_tallies")
    .select("total_votes, today_votes, today_date")
    .eq("dj_id", djId)
    .maybeSingle();

  if (tally) {
    const isToday = tally.today_date === today;
    await supabase
      .from("vote_tallies")
      .update({
        total_votes: tally.total_votes + count,
        today_votes: isToday ? tally.today_votes + count : count,
        today_date: today,
      })
      .eq("dj_id", djId);
  } else {
    await supabase.from("vote_tallies").insert({
      dj_id: djId,
      total_votes: count,
      today_votes: count,
      today_date: today,
    });
  }

  await recordAudit("door.add", { dj_id: djId, guests, votes_added: count }, admin);
  return count;
}

/** A guest count that cannot be negative, fractional, or absurd. */
function saneGuestCount(raw: unknown, fallback = 1): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : fallback;
}

export async function addDoorVotes(formData: FormData) {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();
  const djId = String(formData.get("dj_id") ?? "");

  // How many people arrived, not how many taps happened. Defaults to a single
  // guest so an older client that still posts a bare tap keeps working.
  const guests = saneGuestCount(formData.get("guests"));
  await applyDoorGuests(supabase, djId, guests, admin);

  revalidatePath("/admin/door");
  revalidatePath("/admin/votes");
  revalidatePath("/");
}

/** What a batch actually did, so the screen can say so rather than guess. */
export type DoorBatchResult = {
  djs: number;
  guests: number;
  votes: number;
};

/**
 * A whole night's door counts, entered at once.
 *
 * The door is worked with a hand stamp and a clicker, not a phone — the
 * numbers get typed up afterwards, all of them, in one sitting. Submitting
 * them one card at a time meant eleven round trips and eleven chances to lose
 * track of which ones had gone through.
 *
 * Each DJ still gets its own ledger entry, so the night reads back as "six for
 * Bender, four for Evasive" rather than one undifferentiated lump — the door
 * page's per-DJ counts are built from exactly those rows.
 */
export async function addDoorVotesBatch(
  _prev: DoorBatchResult | null,
  formData: FormData,
): Promise<DoorBatchResult> {
  const admin = await requireAdmin();
  const supabase = createSupabaseAdminClient();

  let entries: { dj_id: string; guests: number }[] = [];
  try {
    const parsed = JSON.parse(String(formData.get("entries") ?? "[]"));
    if (Array.isArray(parsed)) entries = parsed;
  } catch {
    entries = [];
  }

  const result: DoorBatchResult = { djs: 0, guests: 0, votes: 0 };

  for (const entry of entries) {
    const djId = String(entry?.dj_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(djId)) continue;
    // Zero means "nothing for this one", not "one for this one" — the batch
    // form sends every card, and most of them will be blank.
    const guests = saneGuestCount(entry?.guests, 0);
    if (guests <= 0) continue;

    result.votes += await applyDoorGuests(supabase, djId, guests, admin);
    result.guests += guests;
    result.djs += 1;
  }

  revalidatePath("/admin/door");
  revalidatePath("/admin/votes");
  revalidatePath("/");
  return result;
}

/** Remove a DJ entirely. Media rows cascade; votes for them do not. */
export async function deleteDj(formData: FormData) {
  const admin = await requireSuperadmin();
  const supabase = createSupabaseAdminClient();
  const id = String(formData.get("id") ?? "");

  // Votes reference the DJ, so deleting one discards its votes as well. Say so
  // in the UI rather than surprising someone mid-competition.
  const { error } = await supabase.from("djs").delete().eq("id", id);
  if (error) throw new Error(`Couldn't delete that DJ: ${error.message}`);
  await recordAudit("dj.delete", { dj_id: id }, admin);

  revalidatePath("/");
  revalidatePath("/djs");
  revalidatePath("/admin/djs");
}

/** Flag or clear a voter for review. Never blocks them — it's a bookmark. */
export async function setVoterFlag(formData: FormData) {
  const admin = await requireSuperadmin();
  const supabase = createSupabaseAdminClient();
  const id = String(formData.get("id") ?? "");
  const flagged = formData.get("flagged") === "true";
  const reason = String(formData.get("reason") ?? "").trim() || null;

  const { error } = await supabase
    .from("voters")
    .update({ flagged, flag_reason: flagged ? (reason ?? "manual review") : null })
    .eq("id", id);
  if (error) throw new Error(`Couldn't update that voter: ${error.message}`);
  await recordAudit(flagged ? "voter.flag" : "voter.unflag", { voter_id: id, reason }, admin);

  revalidatePath("/admin/voters");
  revalidatePath("/admin/votes");
  revalidatePath("/admin/flagged");
}

/**
 * Delete a voter's votes — the blunt instrument for a caught bot.
 *
 * With a `season` field, only that season's votes go: the ones cast for that
 * season's DJs (djs.season). The Voters page is one season at a time and its
 * confirm says "this account's N Season 2 votes", so it must not also take
 * their Season 1 votes with it. Without one, every vote goes, as before.
 */
export async function removeVoterVotes(formData: FormData) {
  const admin = await requireSuperadmin();
  const supabase = createSupabaseAdminClient();
  const voterId = String(formData.get("id") ?? "");
  const seasonRaw = String(formData.get("season") ?? "");
  const season = /^\d+$/.test(seasonRaw) ? Number(seasonRaw) : null;
  if (!voterId) throw new Error("No voter given.");

  let seasonDjIds: string[] | null = null;
  if (season !== null) {
    const { data: djRows, error: djError } = await supabase.from("djs").select("id").eq("season", season);
    if (djError) throw new Error(`Couldn't read the season's DJs: ${djError.message}`);
    seasonDjIds = (djRows ?? []).map((d) => d.id as string);
    if (seasonDjIds.length === 0) return;
  }

  let read = supabase.from("votes").select("dj_id, vote_date").eq("voter_id", voterId);
  if (seasonDjIds) read = read.in("dj_id", seasonDjIds);
  const { data: votes } = await read;

  let del = supabase.from("votes").delete().eq("voter_id", voterId);
  if (seasonDjIds) del = del.in("dj_id", seasonDjIds);
  const { error } = await del;
  if (error) throw new Error(`Couldn't remove those votes: ${error.message}`);
  await recordAudit(
    "voter.votes_void",
    { voter_id: voterId, removed: (votes ?? []).length, ...(season !== null ? { season } : {}) },
    admin,
  );

  // Compared against vote_date, so it has to be the vote day.
  const today = voteDay();
  const perDj = new Map<string, { total: number; today: number }>();
  for (const vote of votes ?? []) {
    const prev = perDj.get(vote.dj_id) ?? { total: 0, today: 0 };
    prev.total += 1;
    if (vote.vote_date === today) prev.today += 1;
    perDj.set(vote.dj_id, prev);
  }
  for (const [djId, removed] of perDj) {
    const { data: tally } = await supabase
      .from("vote_tallies")
      .select("total_votes, today_votes")
      .eq("dj_id", djId)
      .maybeSingle();
    if (!tally) continue;
    await supabase
      .from("vote_tallies")
      .update({
        total_votes: Math.max(0, tally.total_votes - removed.total),
        today_votes: Math.max(0, tally.today_votes - removed.today),
      })
      .eq("dj_id", djId);
  }

  revalidatePath("/admin/voters");
  revalidatePath("/admin/votes");
  revalidatePath("/");
}

/**
 * Save page copy.
 *
 * A field left blank deletes its override, which is how "reset to default"
 * works — the defaults live in code, so there is nothing to restore from.
 */
export async function updateCopy(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await requireSuperadmin();
  const supabase = createSupabaseAdminClient();

  const { COPY_DEFAULTS } = await import("@/lib/copy");
  const { planCopySave } = await import("@/lib/copy-save");

  // Only the boxes this form sent.
  const submitted: Record<string, string> = {};
  for (const key of Object.keys(COPY_DEFAULTS)) {
    const raw = formData.get(`copy:${key}`);
    if (raw !== null) submitted[key] = String(raw);
  }
  const { data: live, error: readError } = await supabase
    .from("site_copy")
    .select("key, value")
    .in("key", Object.keys(submitted));
  if (readError) return { ok: false, message: `Couldn't read the current wording: ${readError.message}` };
  const plan = planCopySave(
    submitted,
    COPY_DEFAULTS,
    new Map((live ?? []).map((r) => [r.key as string, r.value as string])),
  );

  // Textareas post CRLF line endings; the plan compares with LF, so an
  // untouched paragraph is never stored as an override.
  for (const key of [...plan.reset, ...plan.tidy]) {
    const { error } = await supabase.from("site_copy").delete().eq("key", key);
    if (error) return { ok: false, message: `Couldn't reset "${key}", ${error.message}` };
  }
  for (const [key, value] of plan.upsert) {
    const { error } = await supabase
      .from("site_copy")
      .upsert(
        { key, value, updated_at: new Date().toISOString(), updated_by: admin.email },
        { onConflict: "venue_id,key" },
      );
    if (error) return { ok: false, message: `Couldn't save "${key}", ${error.message}` };
  }

  if (plan.upsert.length || plan.reset.length) {
    await recordAudit("copy.update", { changed: plan.upsert.length, reset: plan.reset.length }, admin);
  }

  revalidatePath("/");
  revalidatePath("/admin/content");
  return { ok: true, message: plan.summary };
}

/* ------------------------------------------------------------------------ */
/* The calendar (admin/events)                                               */
/* ------------------------------------------------------------------------ */

/**
 * Everything that shows a night: the admin list, the public calendar, and the
 * front page's "next night" bar.
 */
function revalidateCalendar() {
  revalidatePath("/admin/events");
  revalidatePath("/admin/tonight");
  revalidatePath("/shows");
  revalidatePath("/");
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^\d{2}:\d{2}$/;

/**
 * Add or edit one night from the Calendar form.
 *
 * Takes a date and two wall-clock times in Denver, so nobody has to think
 * about UTC or daylight saving. Status, slugs and stream links are left alone:
 * a new night is "scheduled", and editing never resets anything the form
 * doesn't show.
 */
/**
 * The round picked for a night, checked before it's saved.
 *
 * - A round only goes on a night of this season. A Season 1 night can't be
 *   given one (a night with no season recorded counts as this season's only
 *   if it's on or after the season's first entry, and is then marked so).
 * - One night per scored round or final: the cut and the saves are per
 *   night, so a second night of the same stage needs its own round. Draw
 *   nights all share the one "Draw nights" round. (The database checks this
 *   too, in events_round_guard, migration 0038.)
 * - A night's round can't change once it has scores or is published.
 * - No voting window is ever set here. Fans vote only on draw nights (the
 *   draw gives a draw night its window); a scored round or the final is
 *   judges only, so its night has no voting times at all.
 */
async function checkNightRound(
  id: string | null,
  roundId: string | null,
): Promise<{ ok: true; extras: Record<string, unknown> } | { ok: false; message: string }> {
  const supabase = createSupabaseAdminClient();
  const extras: Record<string, unknown> = { round_id: roundId };

  type Existing = {
    season: number | null;
    round_id: string | null;
    starts_at: string;
    results_published_at: string | null;
    vote_opens_at: string | null;
    vote_closes_at: string | null;
  };
  let existing: Existing | null = null;
  if (id) {
    let { data, error } = await supabase
      .from("events")
      .select("season, round_id, starts_at, results_published_at, vote_opens_at, vote_closes_at")
      .eq("id", id)
      .maybeSingle();
    if (error && isMissingSchema(error)) {
      // Before migration 0038: a night can still be saved without a round.
      if (roundId) return { ok: false, message: ROUNDS_OFF_MESSAGE };
      ({ data, error } = await supabase
        .from("events")
        .select("season, round_id, starts_at, results_published_at")
        .eq("id", id)
        .maybeSingle());
    }
    if (error) return { ok: false, message: isMissingSchema(error) ? ROUNDS_OFF_MESSAGE : error.message };
    if (!data) return { ok: false, message: "That night doesn't exist any more." };
    existing = { vote_opens_at: null, vote_closes_at: null, ...(data as Partial<Existing>) } as Existing;
  }

  // Changing (or removing) the round of a night that has been played.
  if (existing?.round_id && existing.round_id !== roundId) {
    if (existing.results_published_at) {
      return { ok: false, message: "This night's results are published. Unpublish them in Run the night before changing its round." };
    }
    const { data: scores } = await supabase
      .from("round_scores")
      .select("judge_1, judge_2, judge_3, judge_4, judge_5, crowd, votes, advanced")
      .eq("event_id", id!);
    const played = (scores ?? []).some(
      (s) =>
        s.advanced !== null ||
        hasAnyScore({
          judges: [s.judge_1, s.judge_2, s.judge_3, s.judge_4, s.judge_5] as (number | null)[],
          crowd: s.crowd as number | null,
          votes: s.votes as number | null,
        }),
    );
    if (played) return { ok: false, message: "This night already has scores, so its round can't change." };
  }
  if (!roundId) return { ok: true, extras };

  const round = await getSeasonRound(roundId, CURRENT_SEASON);
  if (!round) return { ok: false, message: `That round isn't one of Season ${CURRENT_SEASON}'s. Reload the page.` };

  if (existing) {
    if (existing.season === null) {
      if (!(await unmarkedNightIsSeason(existing.starts_at, CURRENT_SEASON))) {
        return { ok: false, message: `This night is from before Season ${CURRENT_SEASON}, so it can't be given a round.` };
      }
      extras.season = CURRENT_SEASON;
    } else if (existing.season !== CURRENT_SEASON) {
      return {
        ok: false,
        message: `This is a Season ${existing.season} night, so it can't be given a Season ${CURRENT_SEASON} round.`,
      };
    }
  }

  if (isOneNightRound(round.kind)) {
    const { data: using, error: usingError } = await supabase
      .from("events")
      .select("id, label")
      .eq("round_id", roundId);
    if (usingError) return { ok: false, message: isMissingSchema(usingError) ? ROUNDS_OFF_MESSAGE : usingError.message };
    const other = (using ?? []).find((e) => e.id !== id);
    if (other) {
      return {
        ok: false,
        message: `“${round.name}” is already used by “${other.label as string}”. A scored round or final is for one night: add a second round in Season setup (say “${round.name}, night 2”) and pick that.`,
      };
    }
  }

  return { ok: true, extras };
}

export async function saveNight(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };

  const field = (name: string) => String(formData.get(name) ?? "").trim();
  const id = field("id");
  const date = field("date");
  const doors = field("doors") || DEFAULT_DOORS;
  const starts = field("starts") || DEFAULT_STARTS;
  const kind = field("kind");

  if (!YMD.test(date)) return { ok: false, message: "Pick a date for the night." };
  if (!HHMM.test(doors) || !HHMM.test(starts)) {
    return { ok: false, message: "Doors and start need a time, like 8:00 PM." };
  }
  if (starts < doors) return { ok: false, message: "The show can't start before doors open." };
  if (!isNightKind(kind)) return { ok: false, message: "Pick what kind of night it is." };

  const label = field("label") || defaultNightName(kind);
  const row = {
    kind,
    label,
    starts_at: toDenverISO(`${date}T${starts}`),
    doors_at: toDenverISO(`${date}T${doors}`),
    room: field("room") || DEFAULT_ROOM,
    notes: field("notes") || null,
  };

  const supabase = createSupabaseAdminClient();

  /*
   * Season 2 extras: the night's round, and its season for new nights. Sent
   * only when the form had a round picker (rounds switched on). A plain night
   * (no round) still saves if the database hasn't had the rounds migrations;
   * a night given a round doesn't, so a round can never be silently dropped.
   */
  const extras: Record<string, unknown> = {};
  const roundId = formData.has("round_id") ? field("round_id") || null : undefined;
  if (roundId !== undefined) {
    const checked = await checkNightRound(id || null, roundId);
    if (!checked.ok) return { ok: false, message: checked.message };
    Object.assign(extras, checked.extras);
  }
  const withExtras = (base: Record<string, unknown>, isNew: boolean) =>
    isNew ? { ...base, ...extras, season: CURRENT_SEASON } : { ...base, ...extras };
  const fallbackOk = !roundId;
  const dbMessage = (error: { code?: string; message?: string }, what: string) => {
    // The database's own rules (migration 0038) explain themselves.
    if (error.code === "23514" || error.code === "P0001") return error.message ?? `Couldn't ${what}.`;
    return `Couldn't ${what}: ${error.message}`;
  };

  if (id) {
    let { error } = await supabase.from("events").update(withExtras(row, false)).eq("id", id);
    if (error && isMissingSchema(error)) {
      if (!fallbackOk) return { ok: false, message: ROUNDS_OFF_MESSAGE };
      ({ error } = await supabase.from("events").update(row).eq("id", id));
    }
    if (error) return { ok: false, message: dbMessage(error, "save that night") };
    await recordAudit("event.update", { id, label, kind, date, ...extras }, admin);
  } else {
    // Two nights can share a date and type (a play-off, say), so a taken slug
    // just gets a number on the end.
    const base = nightSlug(date, kind);
    let saved = false;
    for (let n = 1; n <= 9 && !saved; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      let { error } = await supabase.from("events").insert(withExtras({ ...row, slug }, true));
      if (error && isMissingSchema(error)) {
        if (!fallbackOk) return { ok: false, message: ROUNDS_OFF_MESSAGE };
        ({ error } = await supabase.from("events").insert({ ...row, slug }));
      }
      if (!error) {
        saved = true;
        await recordAudit("event.create", { label, kind, date, slug, ...extras }, admin);
      } else if (error.code !== "23505") {
        return { ok: false, message: dbMessage(error, "add that night") };
      }
    }
    if (!saved) return { ok: false, message: "There are already several nights like this on that date." };
  }

  revalidateCalendar();
  return { ok: true, message: id ? `Saved “${label}”` : `Added “${label}” to the calendar` };
}

/**
 * "Plan the season": add a whole list of nights in one go.
 *
 * The list comes from the planner on the Calendar (planSeason, then staff's
 * edits) as JSON. Everything is checked again here: dates, names, each round
 * is this season's, a scored round or final isn't already on a night or in
 * the list twice, and no date clashes with a night already on the calendar.
 * A night's type comes from its round, never from the browser. The insert is
 * one statement, so either every night is added or none is (the database's
 * events_round_guard can still refuse, and then nothing is half-done).
 */
export async function createPlannedNights(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };

  const doors = String(formData.get("doors") ?? "").trim() || DEFAULT_DOORS;
  const starts = String(formData.get("starts") ?? "").trim() || DEFAULT_STARTS;
  if (!HHMM.test(doors) || !HHMM.test(starts)) {
    return { ok: false, message: "Doors and start need a time, like 8:00 PM." };
  }
  if (starts < doors) return { ok: false, message: "The show can't start before doors open." };
  const hidden = formData.get("hidden") === "on";

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("nights") ?? "[]"));
  } catch {
    return { ok: false, message: "That list didn't come through. Reload the page and make it again." };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, message: "There are no nights in the list." };
  if (raw.length > MAX_PLANNED_NIGHTS) {
    return { ok: false, message: `That's more than ${MAX_PLANNED_NIGHTS} nights. Add them in two goes.` };
  }

  const roundList = await listRounds(CURRENT_SEASON);
  if (!roundList.ready) return { ok: false, message: roundList.error };
  const roundById = new Map(roundList.rounds.map((r) => [r.id, r]));

  const nights: PlannedNight[] = [];
  for (const [i, item] of raw.entries()) {
    const o = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const roundId = typeof o.roundId === "string" && o.roundId ? o.roundId : null;
    const round = roundId ? roundById.get(roundId) : null;
    if (roundId && !round) {
      return { ok: false, message: `A night in the list has a round that isn't Season ${CURRENT_SEASON}'s any more. Make the list again.` };
    }
    const label = String(o.label ?? "").trim().replace(/\s+/g, " ");
    if (label.length > 80) return { ok: false, message: `“${label.slice(0, 30)}…” is too long a name. Keep it under 80 letters.` };
    // Without a round, only a draw night or a special night can be planned.
    const kind = round ? nightKindForRound(round.kind) : o.kind === "showcase" ? "showcase" : "lottery";
    nights.push({
      key: `n${i}`,
      date: String(o.date ?? "").trim(),
      label,
      kind,
      roundId: round?.id ?? null,
      roundName: round?.name ?? null,
      roundKind: round?.kind ?? null,
    });
  }

  const supabase = createSupabaseAdminClient();
  const today = denverToday(new Date());
  const startOfToday = toDenverISO(`${today}T00:00`);
  // This season's nights, and anything still to come (a night from before
  // nights carried a season still holds its date).
  const { data: onCalendar, error: readError } = await supabase
    .from("events")
    .select("id, label, kind, starts_at, round_id, status")
    .or(`season.eq.${CURRENT_SEASON},starts_at.gte.${startOfToday}`);
  if (readError) return { ok: false, message: `Couldn't read the calendar: ${readError.message}` };
  const existing: PlanExisting[] = (onCalendar ?? []).map((e) => ({
    id: e.id as string,
    date: denverToday(new Date(e.starts_at as string)),
    label: e.label as string,
    kind: e.kind as string,
    roundId: (e.round_id as string | null) ?? null,
    cancelled: e.status === "cancelled",
  }));

  const problems = planProblems(nights, existing, today, roundList.rounds);
  const first = nights.find((n) => problems.has(n.key));
  if (first) {
    return { ok: false, message: `${first.label || "A night"} (${first.date || "no date"}): ${problems.get(first.key)} Nothing was added.` };
  }

  // Slugs: "date-type", with a number on the end if one is taken.
  const dates = nights.map((n) => n.date).sort();
  const { data: slugRows, error: slugError } = await supabase
    .from("events")
    .select("slug")
    .gte("slug", dates[0]!)
    .lte("slug", `${dates.at(-1)!}~`);
  if (slugError) return { ok: false, message: `Couldn't check the calendar: ${slugError.message}` };
  const slugs = new Set((slugRows ?? []).map((r) => r.slug as string));

  const rows: Record<string, unknown>[] = [];
  for (const n of nights) {
    const times = nightTimes(n.date, doors, starts);
    if (!times) return { ok: false, message: `${n.label}: that date or time doesn't work. Nothing was added.` };
    const base = nightSlug(n.date, n.kind);
    let slug = base;
    for (let k = 2; slugs.has(slug); k++) slug = `${base}-${k}`;
    slugs.add(slug);
    // No voting times on any planned night: a draw night gets its window
    // from the draw, and every night after the draws is judges only.
    rows.push({
      slug,
      kind: n.kind,
      label: n.label,
      starts_at: times.startsAt,
      doors_at: times.doorsAt,
      room: DEFAULT_ROOM,
      hidden,
      season: CURRENT_SEASON,
      round_id: n.roundId,
    });
  }

  const { error } = await supabase.from("events").insert(rows);
  if (error) {
    if (isMissingSchema(error)) return { ok: false, message: ROUNDS_OFF_MESSAGE };
    if (error.code === "23505") {
      return { ok: false, message: "Someone added a night at the same moment. Reload the page and make the list again. Nothing was added." };
    }
    // events_round_guard (migration 0038) explains itself.
    const why = error.code === "23514" || error.code === "P0001" ? error.message : `Couldn't add them: ${error.message}`;
    return { ok: false, message: `${why} Nothing was added.` };
  }

  await Promise.all(
    rows.map((r) =>
      recordAudit(
        "event.create",
        {
          label: r.label,
          kind: r.kind,
          date: String(r.slug).slice(0, 10),
          slug: r.slug,
          round_id: r.round_id,
          season: CURRENT_SEASON,
          hidden,
          via: "plan the season",
        },
        admin,
      ),
    ),
  );

  revalidateCalendar();
  revalidatePath("/admin");
  revalidatePath("/admin/voting");
  revalidatePath("/admin/season");
  const n = rows.length;
  return {
    ok: true,
    message: `Added ${n} night${n === 1 ? "" : "s"} to the calendar${hidden ? ", hidden from the public for now" : ""}.`,
  };
}

/**
 * Staff's names for Season 2's night types, admin and public, from "Night
 * type names" on the Calendar. Stored as site copy (night_type.<kind> and
 * night_type.<kind>.public); a blank box or the original wording removes the
 * override, so the default comes back.
 */
export async function saveNightTypeNames(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };

  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const changed: Record<string, string> = {};
  const reset: string[] = [];
  for (const t of SEASON2_NIGHT_TYPES) {
    for (const which of ["label", "publicLabel"] as const) {
      const key = nightTypeCopyKey(t.kind, which);
      const raw = formData.get(key);
      if (raw === null) continue;
      const value = String(raw).trim().replace(/\s+/g, " ");
      if (value.length > NIGHT_TYPE_NAME_MAX) {
        return { ok: false, message: `“${value.slice(0, 20)}…” is too long. Keep type names under ${NIGHT_TYPE_NAME_MAX} letters.` };
      }
      if (!value || value === t[which]) {
        const { error } = await supabase.from("site_copy").delete().eq("key", key);
        if (error) return { ok: false, message: `Couldn't save that: ${error.message}` };
        reset.push(key);
        continue;
      }
      const { error } = await supabase
        .from("site_copy")
        .upsert({ key, value, updated_at: now, updated_by: admin.email }, { onConflict: "venue_id,key" });
      if (error) return { ok: false, message: `Couldn't save that: ${error.message}` };
      changed[key] = value;
    }
  }

  await recordAudit("copy.update", { night_types: changed, reset: reset.length }, admin);
  revalidateCalendar();
  revalidatePath("/admin/content");
  const n = Object.keys(changed).length;
  return {
    ok: true,
    message: n ? `Saved. ${n} name${n === 1 ? "" : "s"} changed; the rest use the original words.` : "Saved. Every type uses its original name.",
  };
}

/** Hide a night from the public site without losing anything attached to it. */
export async function setNightHidden(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };

  const id = String(formData.get("id") ?? "");
  const hidden = String(formData.get("hidden") ?? "") === "true";
  if (!id) return { ok: false, message: "That night is missing its id." };

  const { error } = await createSupabaseAdminClient()
    .from("events")
    .update({ hidden })
    .eq("id", id);
  if (error) return { ok: false, message: `Couldn't change that: ${error.message}` };
  await recordAudit("event.update", { id, hidden }, admin);

  revalidateCalendar();
  return { ok: true, message: hidden ? "Hidden from the public site" : "Showing on the public site" };
}

/**
 * Delete a night, but only an empty one.
 *
 * Running orders and judges' scores cascade with their night, so deleting a
 * night that has been played would quietly delete its results. This checks
 * every table that points at a night first and refuses, suggesting Hide, if
 * anything is attached.
 */
export async function deleteNight(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again, then retry." };

  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, message: "That night is missing its id." };

  const supabase = createSupabaseAdminClient();
  const links: [table: string, column: string, what: string][] = [
    ["event_slots", "event_id", "a running order"],
    ["round_scores", "event_id", "scores"],
    ["challenges", "event_id", "challenges"],
    ["signups", "drawn_event_id", "drawn sign-ups"],
    ["dj_points", "event_id", "points"],
  ];
  const attached: string[] = [];
  for (const [table, column, what] of links) {
    const { count, error } = await supabase
      .from(table)
      .select("*", { count: "exact", head: true })
      .eq(column, id);
    if (error) return { ok: false, message: `Couldn't check that night: ${error.message}` };
    if ((count ?? 0) > 0) attached.push(what);
  }
  if (attached.length > 0) {
    return {
      ok: false,
      message: `This night has ${attached.join(", ")} attached, so it can't be deleted. Use Hide instead to take it off the site.`,
    };
  }

  const { data: night } = await supabase.from("events").select("label").eq("id", id).maybeSingle();
  const { error } = await supabase.from("events").delete().eq("id", id);
  if (error) {
    return {
      ok: false,
      message:
        error.code === "23503"
          ? "Something is still attached to this night, so it can't be deleted. Use Hide instead."
          : `Couldn't delete that night: ${error.message}`,
    };
  }
  await recordAudit("event.update", { id, deleted: true, label: night?.label }, admin);

  revalidateCalendar();
  return { ok: true, message: "Deleted" };
}
