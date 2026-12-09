import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";
import { mailedAddresses } from "./campaigns";
import { parseAddresses } from "./email-addresses";
import { denverNightOf } from "./dates";
import { CURRENT_SEASON } from "./signup-terms";
import { decryptEmail } from "./crypto";

/** Entries that are not in the hat for mailing: they asked out, were turned down, or are a second copy of someone. */
const OUT_OF_HAT: string[] = ["withdrawn", "declined", "duplicate"];

export { parseAddresses };

/**
 * Who a message goes to.
 *
 * Audiences are defined here rather than assembled ad hoc in the composer so
 * that the count shown next to a group and the list actually mailed come from
 * exactly the same query. A staff member who sees "34 people" and sends to 51
 * has been lied to by the tool, and the only way to guarantee that can't happen
 * is to have one definition.
 *
 * The split that matters most on a draw night is competing vs. not: someone in
 * the hat needs to be told to turn up, and someone already on the board needs
 * to be told to campaign. `waiting` is that first group — everyone who entered
 * and is not currently a live competitor, whether they've never been drawn or
 * were drawn and haven't been published yet.
 */

export type AudienceKey =
  | "voter_reminders"
  | "waiting"
  | "fresh"
  | "no_show"
  | "showed_not_drawn"
  | "djs_active"
  | "djs_out"
  /**
   * One night's competitors — `week1`, `week2`…
   *
   * Not in the fixed list because the weeks do not exist until they are
   * played. A cohort is defined by its shared voting deadline, which is what
   * makes it a week in the first place, so the audiences are built from the
   * board rather than from anything typed in.
   */
  | `week${number}`
  /**
   * One night's undrawn room - `undrawn1`, `undrawn2`…
   *
   * "Came but wasn't drawn" only ever meant the most recent night, which was
   * fine while there had been one. From night two it silently changed who it
   * meant, and there was no way to reach the people who came to night one and
   * went home. Each night now keeps its own group.
   */
  | `undrawn${number}`
  /**
   * One published Season 2 night (Run the night), keyed by the night's id:
   * `night_through:<event id>` is who went through (saves included),
   * `night_out:<event id>` who went out (no-shows included). Keyed by id, not
   * by "the latest night" or the night's name, so a draft or a scheduled send
   * goes to the night it was written for even after another night is
   * published or this one is renamed. Empty unless that night is this
   * season's and published.
   */
  | `night_through:${string}`
  | `night_out:${string}`;

export type Recipient = { email: string; name: string };

/**
 * Which shelf of the composer's picker a group sits on. Labels and grouping
 * only: nothing about who is in a group depends on it.
 *
 * `season1` is for a group whose people are last season's; it is shown
 * behind "Season 1 lists" rather than beside this season's groups.
 */
export type AudienceGroup = "hat" | "drawn" | "results" | "door" | "voters" | "season1";

/** The shelf a key belongs on, from its shape. */
export function audienceGroupOf(key: string): AudienceGroup {
  if (key === "waiting" || key === "fresh" || key === "no_show") return "hat";
  if (key === "djs_active" || key === "djs_out" || /^week\d+$/.test(key)) return "drawn";
  if (/^night_(through|out):/.test(key)) return "results";
  if (/^undrawn\d+$/.test(key)) return "door";
  if (key === "voter_reminders") return "voters";
  // Anything else is a group from a season that has finished.
  return "season1";
}

/** "Wed, Oct 14" from a Denver night ("2026-10-14"). */
function nightWords(night: string): string {
  const at = new Date(`${night}T12:00:00Z`);
  return Number.isFinite(at.getTime())
    ? at.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
    : night;
}

/** "Mon, Nov 9" for an instant, in Denver. */
function dayWords(iso: string): string {
  const at = new Date(iso);
  return Number.isFinite(at.getTime())
    ? at.toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" })
    : iso;
}

export type Audience = {
  /**
   * `"custom"` is deliberately not an `AudienceKey`. A hand-picked list has no
   * query behind it, and the danger is that some future edit calls
   * `resolveAudience(audience.key)` on one — which would quietly turn "send to
   * these three people" into "send to a whole group". Widening the type here
   * means that call no longer compiles, so the mistake is caught at build time
   * rather than discovered in somebody's inbox.
   */
  key: AudienceKey | "custom";
  label: string;
  hint: string;
  /** Marketing rules differ: an entrant asked us to contact them about the
   *  competition, a voter only ever gave us an address to verify a vote. */
  marketing: boolean;
  /** The picker shelf. Display only; see `audienceGroupOf`. */
  group?: AudienceGroup;
};

/**
 * An audience that really is a query, so it can be resolved and counted.
 * The hand-picked list is an `Audience` but never a `QueryAudience`, which is
 * what stops it being fed to `resolveAudience`.
 */
export type QueryAudience = Audience & { key: AudienceKey };

export const AUDIENCES: QueryAudience[] = [

  // One sign-up group, not three. "Waiting", "in the hat", and "everyone who
  // entered" were near-identical sets that only drift apart by a handful of
  // rows mid-season, and three cards claiming the same 45 people made the
  // picker read as broken. Whoever gets drawn moves to the board group; the
  // few who withdraw drop out; this is everyone else.
  {
    key: "waiting",
    group: "hat",
    label: "Everyone in the hat",
    hint: "Everyone who entered and isn't on the board yet. These are the people who need telling to turn up on Wednesday.",
    marketing: false,
  },
  {
    key: "fresh",
    group: "hat",
    label: "In the hat, never emailed",
    hint: "In the hat, minus anyone who has already had an email from you. Send the weekly turn-up email here so nobody gets it twice.",
    marketing: false,
  },
  {
    key: "no_show",
    group: "hat",
    label: "In the hat, never came in",
    hint: "In the hat, but has never been checked in at the door on any night. The 'you missed it, come Wednesday' email goes here.",
    marketing: false,
  },
  {
    key: "djs_active",
    group: "drawn",
    label: "Every drawn DJ still in",
    hint: "Every DJ on this season's board who is still in, across all draw nights, with a booking email on file.",
    marketing: false,
  },
  {
    key: "djs_out",
    group: "drawn",
    label: "DJs who are out",
    hint: "This season's eliminated or withdrawn competitors.",
    marketing: false,
  },
  {
    key: "voter_reminders",
    group: "voters",
    label: "Voters who asked for reminders",
    hint: "Voters who ticked \"Yes, email me\" (daily voting reminders plus OPEN DECKS & Warehouse news). They also get the automatic daily reminder. Every email carries an unsubscribe link.",
    marketing: true,
  },
];

/** Only ever finds a real, resolvable audience — never the hand-picked one. */
export function audienceByKey(key: string): QueryAudience | undefined {
  const fixed = AUDIENCES.find((a) => a.key === key);
  if (fixed) return fixed;
  // A night's undrawn room is resolvable the same way. It was missing here,
  // so its chip counted people and pressing Send answered "Pick who it goes
  // to." instead of sending.
  const undrawn = /^undrawn(\d+)$/.exec(key);
  if (undrawn) {
    return {
      key: key as AudienceKey,
      group: "door",
      label: `Came to draw night ${undrawn[1]}, not drawn`,
      hint: `Checked in at the door on draw night ${undrawn[1]} and didn't get pulled.`,
      marketing: false,
    };
  }
  const result = parseNightResultKey(key);
  if (result) {
    return {
      key: key as AudienceKey,
      group: "results",
      label: result.through ? "Through on a scored night" : "Out on a scored night",
      hint: "One published night in Run the night.",
      marketing: false,
    };
  }
  // A week audience is resolvable without being in the fixed list; the label
  // is rebuilt here so a send can name the group it went to.
  const week = /^week(\d+)$/.exec(key);
  if (!week) return undefined;
  return {
    key: key as AudienceKey,
    group: "drawn",
    label: `Drawn DJs, voting group ${week[1]}`,
    hint: `The DJs who share voting group ${week[1]}'s window.`,
    marketing: false,
  };
}

/**
 * Resolves an audience to addresses.
 *
 * Deduplicated on the address, lowercased: someone who entered twice with the
 * same email is one person and should get one email, not two.
 */
export async function resolveAudience(key: AudienceKey): Promise<Recipient[]> {
  const supabase = createSupabaseAdminClient();
  const out: Recipient[] = [];

  if (key === "voter_reminders") {
    // Verified, not flagged, and asked. Paged: a single select stops at 1,000.
    for (let from = 0; ; from += 1000) {
      const { data: page } = await supabase
        .from("voters")
        .select("email_encrypted")
        .eq("marketing_opt_in", true)
        .eq("flagged", false)
        .not("verified_at", "is", null)
        .order("created_at", { ascending: true })
        .range(from, from + 999);
      for (const row of page ?? []) {
        try {
          out.push({ email: decryptEmail(row.email_encrypted as string), name: "" });
        } catch {
          // Encrypted under a rotated key: skipped rather than failing the send.
        }
      }
      if (!page || page.length < 1000) break;
    }
    return dedupe(out);
  }

  if (key === "fresh") {
    // "Waiting, minus everyone already mailed" — defined by subtraction so the
    // two groups can never disagree about who is waiting. The ledger is only
    // as old as migration 0012; before any send is recorded, this group simply
    // equals the waiting group, which is the correct day-one answer.
    const [waiting, mailed] = await Promise.all([
      resolveAudience("waiting"),
      mailedAddresses(),
    ]);
    return waiting.filter((r) => !mailed.has(r.email));
  }

  // `undrawn2` → everyone who checked in on night two and was not pulled.
  const undrawnMatch = /^undrawn(\d+)$/.exec(key);
  if (undrawnMatch) {
    const nights = await pastNights();
    const night = nights[Number(undrawnMatch[1]) - 1];
    if (!night) return [];
    const { data } = await supabase
      .from("signups")
      .select("stage_name, email, status, dj_id, checked_in_at")
      // This season's hat only: Season 1 entrants are not in it.
      .eq("season", CURRENT_SEASON);
    const { data: djRows } = await supabase.from("djs").select("id, status");
    const live = new Map((djRows ?? []).map((d) => [d.id, d.status]));
    for (const sgn of data ?? []) {
      if (!sgn.email || !sgn.checked_in_at) continue;
      if (denverNightOf(sgn.checked_in_at) !== night) continue;
      if (sgn.dj_id && live.get(sgn.dj_id) === "active") continue;
      if (sgn.status === "drawn" || OUT_OF_HAT.includes(sgn.status)) continue;
      out.push({ email: sgn.email, name: sgn.stage_name ?? "" });
    }
    return dedupe(out);
  }

  // `week3` → the third distinct closing deadline on the board.
  const weekMatch = /^week(\d+)$/.exec(key);
  if (weekMatch) {
    const closes = await cohortCloses();
    const close = closes[Number(weekMatch[1]) - 1];
    if (!close) return [];
    const { data } = await supabase
      .from("djs")
      .select("stage_name, booking_email")
      .eq("season", CURRENT_SEASON)
      .eq("voting_closes_at", close);
    for (const dj of data ?? []) {
      if (dj.booking_email) out.push({ email: dj.booking_email, name: dj.stage_name });
    }
    return dedupe(out);
  }

  const nightKey = parseNightResultKey(key);
  if (nightKey) {
    // That night only, and only while it is this season's and published.
    const { data: ev, error: evError } = await supabase
      .from("events")
      .select("id")
      .eq("id", nightKey.eventId)
      .eq("season", CURRENT_SEASON)
      .not("results_published_at", "is", null)
      .maybeSingle();
    if (evError || !ev) return [];
    const { data: rows } = await supabase
      .from("round_scores")
      .select("dj_id, advanced, saved")
      .eq("event_id", nightKey.eventId);
    const ids = (rows ?? [])
      .filter((r) => {
        const through = r.advanced === true || r.saved === true;
        return nightKey.through ? through : r.advanced === false && !r.saved;
      })
      .map((r) => r.dj_id as string);
    if (ids.length === 0) return [];
    const { data } = await supabase
      .from("djs")
      .select("stage_name, booking_email")
      .eq("season", CURRENT_SEASON)
      .in("id", ids);
    for (const dj of data ?? []) {
      if (dj.booking_email) out.push({ email: dj.booking_email, name: dj.stage_name });
    }
    return dedupe(out);
  }

  if (key === "djs_active" || key === "djs_out") {
    const statuses = key === "djs_active" ? ["active"] : ["eliminated", "withdrawn"];
    // This season's board only. Unfiltered, "All competitors" in Season 2
    // was Season 1's 67 DJs, every one of whom would have been mailed.
    const { data } = await supabase
      .from("djs")
      .select("stage_name, booking_email, status")
      .eq("season", CURRENT_SEASON)
      .in("status", statuses);

    for (const dj of data ?? []) {
      if (dj.booking_email) out.push({ email: dj.booking_email, name: dj.stage_name });
    }
    return dedupe(out);
  }

  const [{ data: signups }, { data: djs }, { data: nights }] = await Promise.all([
    supabase
      .from("signups")
      .select("stage_name, email, status, dj_id, checked_in_at")
      .eq("season", CURRENT_SEASON),
    supabase.from("djs").select("id, status"),
    supabase
      .from("events")
      .select("starts_at")
      .eq("kind", "lottery")
      .lte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: false })
      .limit(1),
  ]);

  const statusByDj = new Map((djs ?? []).map((d) => [d.id, d.status]));

  /**
   * The most recent night there actually was, not the most recent check-in.
   *
   * Taking the newest `checked_in_at` looked equivalent and wasn't: a
   * competitor added by hand the following afternoon created a "night" of one
   * person, who had already been drawn. That silently emptied this group — it
   * read 0 when seventeen people had turned up on the real night and gone home
   * undrawn, which is precisely the group most in need of an email.
   *
   * Anchoring to the event calendar means a late admin edit can no longer
   * invent a night, and the group means "last Wednesday" without anyone
   * maintaining a date.
   */
  const latestNight = nights?.[0]?.starts_at
    ? denverNightOf(nights[0].starts_at as string)
    : ((signups ?? [])
        .map((s) => (s.checked_in_at ? denverNightOf(s.checked_in_at) : null))
        .filter((n): n is string => Boolean(n))
        .sort()
        .pop() ?? null);

  for (const s of signups ?? []) {
    if (!s.email) continue;
    const live = s.dj_id ? statusByDj.get(s.dj_id) === "active" : false;

    // Came to the most recent night and did not get pulled.
    //
    // Keyed on the latest night anyone checked in for rather than a fixed
    // date, so it means "last Wednesday" every week without anyone editing it.
    // These are the people the sign-up page's new notice is aimed at, and the
    // ones most likely to assume being passed over meant being dropped.
    if (key === "showed_not_drawn") {
      if (
        latestNight &&
        s.checked_in_at &&
        denverNightOf(s.checked_in_at) === latestNight &&
        !live &&
        s.status !== "drawn" &&
        !OUT_OF_HAT.includes(s.status)
      ) {
        out.push({ email: s.email, name: s.stage_name });
      }
    }

    // Entered, still in the hat, and has never once walked through the door.
    //
    // "Never" rather than "not tonight" on purpose: a night-specific version
    // would mean something different every time it was opened, and the day
    // after a show it would quietly include everyone who *did* come last week.
    // This set only ever shrinks, and it shrinks the moment somebody shows up.
    if (key === "no_show") {
      if (!live && !s.checked_in_at && !OUT_OF_HAT.includes(s.status)) {
        out.push({ email: s.email, name: s.stage_name });
      }
    }

    if (key === "waiting") {
      // Not on the board right now — never drawn, or drawn and not yet
      // published. Withdrawn and declined entries are excluded: they asked to
      // be left out, and mailing them anyway is how a competition gets a
      // reputation for not listening.
      if (!live && !OUT_OF_HAT.includes(s.status)) {
        out.push({ email: s.email, name: s.stage_name });
      }
    }
  }

  return dedupe(out);
}

/**
 * Everyone we hold an address for, as a pickable list.
 *
 * Separate from the audiences above because it answers a different question.
 * An audience is "everyone in this situation"; this is "that one person" —
 * a competitor who missed a night, someone asking a question, a test to your
 * own inbox. Both end up in the same composer, so a one-off note goes out with
 * the same branding and the same record as a group send rather than being
 * typed into a personal mail client and lost.
 *
 * `note` is what distinguishes two rows that look identical: staff searching
 * for a name need to see which of these is the competitor on the board and
 * which is the entry still in the hat.
 */
export type Contact = { email: string; name: string; note: string };

export async function listContacts(): Promise<Contact[]> {
  const supabase = createSupabaseAdminClient();

  const [{ data: signups }, { data: djs }] = await Promise.all([
    supabase.from("signups").select("stage_name, email, status, season").order("stage_name"),
    supabase.from("djs").select("stage_name, booking_email, status, season").order("stage_name"),
  ]);
  // Every season stays pickable one at a time (a past competitor can still be
  // written to by name), but the row says which season they are from.
  const tag = (season: number | null) =>
    season && season !== CURRENT_SEASON ? `Season ${season} · ` : "";

  const byEmail = new Map<string, Contact>();

  // Competitors first: where the same address appears on both a sign-up and a
  // published DJ, the roster status is the more useful thing to show.
  for (const dj of djs ?? []) {
    if (!dj.booking_email) continue;
    const email = dj.booking_email.trim().toLowerCase();
    byEmail.set(email, {
      email,
      name: dj.stage_name,
      note: `${tag(dj.season as number | null)}on the board · ${dj.status}`,
    });
  }

  for (const s of signups ?? []) {
    if (!s.email) continue;
    const email = s.email.trim().toLowerCase();
    if (byEmail.has(email)) continue;
    byEmail.set(email, {
      email,
      name: s.stage_name,
      note: `${tag(s.season as number | null)}entry · ${s.status}`,
    });
  }

  return [...byEmail.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function dedupe(list: Recipient[]): Recipient[] {
  const seen = new Map<string, Recipient>();
  for (const r of list) {
    const email = r.email.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.set(email, { email, name: r.name });
  }
  return [...seen.values()];
}

/** Headcounts for every audience, for the composer's picker. */
export async function audienceCounts(): Promise<Record<AudienceKey, number>> {
  const entries = await Promise.all(
    AUDIENCES.map(async (a) => [a.key, (await resolveAudience(a.key)).length] as const),
  );
  return Object.fromEntries(entries) as Record<AudienceKey, number>;
}

/**
 * When this season began: its first entry.
 *
 * Events carry no season, so this is what tells a Season 2 draw night from a
 * Season 1 one. Null until anybody has entered, and then no night counts.
 */
export async function seasonStart(): Promise<string | null> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("signups")
    .select("created_at")
    .eq("season", CURRENT_SEASON)
    .order("created_at", { ascending: true })
    .limit(1);
  return (data?.[0]?.created_at as string | undefined) ?? null;
}

/**
 * This season's lottery nights that have happened, oldest first. Index + 1 is
 * the week. Season 1's six nights used to be "week 1" to "week 6" here for
 * good, which made every per-night group a Season 1 group.
 */
async function pastNights(): Promise<string[]> {
  const supabase = createSupabaseAdminClient();
  const since = await seasonStart();
  if (!since) return [];
  const { data } = await supabase
    .from("events")
    .select("starts_at")
    .eq("kind", "lottery")
    .gte("starts_at", since)
    .lte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true });
  return (data ?? []).map((e) => denverNightOf(e.starts_at as string));
}

/**
 * This season's distinct cohort deadlines, oldest first. Index + 1 is the
 * week number, counted within the season.
 */
async function cohortCloses(): Promise<string[]> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("djs")
    .select("voting_closes_at")
    .eq("season", CURRENT_SEASON)
    .not("voting_closes_at", "is", null);
  return [
    ...new Set((data ?? []).map((d) => d.voting_closes_at as string)),
  ].sort();
}

/**
 * Per-week competitor audiences, built from the board.
 *
 * The results letters go to one night's competitors, and until now there was
 * no way to address them — "Competitors on the board" is everybody who has
 * ever played. From week two that group is the wrong group for almost every
 * email anyone wants to send.
 */
export async function weekAudiences(): Promise<QueryAudience[]> {
  const closes = await cohortCloses();
  // Named by the day their voting closes: that is what makes them one group
  // (Season 1 called these "Week 1 competitors").
  return closes.map((close, i) => ({
    key: `week${i + 1}` as AudienceKey,
    group: "drawn" as const,
    label: `DJs voting until ${dayWords(close)}`,
    hint: `The drawn DJs whose voting closes ${dayWords(close)}, together. Everyone voted on in that window, still in or out.`,
    marketing: false,
  }));
}

/** Per-night "came and went home undrawn" audiences. */
export async function undrawnAudiences(): Promise<QueryAudience[]> {
  const nights = await pastNights();
  return nights.map((night, i) => ({
    key: `undrawn${i + 1}` as AudienceKey,
    group: "door" as const,
    label: `Came ${nightWords(night)}, not drawn`,
    hint: `Checked in at the door on draw night ${i + 1} (${nightWords(night)}) and didn't get pulled. They came, they waited, they went home.`,
    marketing: false,
  }));
}

const NIGHT_RESULT_KEY = /^night_(through|out):([0-9a-f-]{36})$/i;

/** `night_through:<id>` / `night_out:<id>` apart, or null for any other key. */
export function parseNightResultKey(key: string): { through: boolean; eventId: string } | null {
  const m = NIGHT_RESULT_KEY.exec(key);
  return m ? { through: m[1] === "through", eventId: m[2]!.toLowerCase() } : null;
}

/**
 * This season's nights whose results are published, newest first. Empty
 * before any, or while rounds aren't switched on (the columns are missing,
 * so the query errors and is treated as none).
 */
async function publishedNights(): Promise<{ id: string; label: string }[]> {
  const { data, error } = await createSupabaseAdminClient()
    .from("events")
    .select("id, label")
    .eq("season", CURRENT_SEASON)
    .not("results_published_at", "is", null)
    .order("starts_at", { ascending: false });
  if (error || !data) return [];
  return data.map((e) => ({ id: e.id as string, label: e.label as string }));
}

/** "Through on <night>" and "Out on <night>" for each published night, keyed by its id. */
export async function nightResultAudiences(): Promise<QueryAudience[]> {
  const nights = await publishedNights();
  return nights.flatMap((night) => [
    {
      key: `night_through:${night.id}` as AudienceKey,
      group: "results" as const,
      label: `Through on ${night.label}`,
      hint: `Everyone who went through on ${night.label}, saves included.`,
      marketing: false,
    },
    {
      key: `night_out:${night.id}` as AudienceKey,
      group: "results" as const,
      label: `Out on ${night.label}`,
      hint: `Everyone who went out on ${night.label}, no-shows included.`,
      marketing: false,
    },
  ]);
}

/** Every audience, fixed and per-week, in the order the composer shows them. */
export async function allAudiences(): Promise<QueryAudience[]> {
  const [weeks, undrawn, results] = await Promise.all([
    weekAudiences(),
    undrawnAudiences(),
    nightResultAudiences(),
  ]);
  // Interleaved so each week's two groups sit together rather than in two
  // separate runs the eye has to pair up.
  const byWeek: QueryAudience[] = [];
  for (let i = 0; i < Math.max(weeks.length, undrawn.length); i++) {
    if (weeks[i]) byWeek.push(weeks[i]!);
    if (undrawn[i]) byWeek.push(undrawn[i]!);
  }
  return [...AUDIENCES, ...results, ...byWeek].map((a) => ({ ...a, group: a.group ?? audienceGroupOf(a.key) }));
}

/**
 * What each group has already been sent, if anything.
 *
 * The composer could say who a group was but not whether you had already
 * written to them, so "have these people had the turn-up email yet?" was a
 * question you answered from memory or by scrolling Sent and comparing lists.
 * Sending the same note twice to the same seventeen people is the easiest
 * mistake this tool allowed.
 *
 * Read from the per-recipient ledger rather than from the campaign's audience
 * name, because the group who received a send and the group who match that
 * audience today are different sets: people enter, get drawn, and drop out
 * between sends.
 */
export type AudienceSendState = {
  /** How many of this group have ever had any email from us. */
  mailed: number;
  /** Total in the group right now, so the UI can say "12 of 17". */
  total: number;
  /** The most recent subject any of them received, for naming it. */
  lastSubject: string | null;
  lastAt: string | null;
};

export async function audienceSendStates(): Promise<Record<string, AudienceSendState>> {
  const supabase = createSupabaseAdminClient();

  // The whole ledger, paginated. Supabase caps a plain select at 1000 rows and
  // returns the truncation silently, which here would understate what has been
  // sent and encourage exactly the duplicate this is meant to prevent.
  const ledger: { email: string; subject: string | null; sent_at: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from("email_recipients")
      .select("email, subject, sent_at")
      // Only sends somebody chose to make. Counting the automatic sign-up
      // receipt and drawn notice would mark every entrant as "already
      // emailed" the moment they entered, which is both true and useless -
      // the question this answers is "have I written to these people yet?".
      // Same rule the "never emailed" group uses, so the two cannot contradict
      // each other on screen.
      .in("kind", ["campaign", "results"])
      .order("sent_at", { ascending: false })
      .range(from, from + 999);
    if (!data?.length) break;
    ledger.push(...(data as typeof ledger));
    if (data.length < 1000) break;
  }

  // Newest first, so the first sighting of an address is its latest send.
  const latest = new Map<string, { subject: string | null; sent_at: string }>();
  for (const row of ledger) {
    const key = row.email.trim().toLowerCase();
    if (!latest.has(key)) latest.set(key, { subject: row.subject, sent_at: row.sent_at });
  }

  const list = await allAudiences();
  const entries = await Promise.all(
    list.map(async (a) => {
      const people = await resolveAudience(a.key);
      let mailed = 0;
      let lastSubject: string | null = null;
      let lastAt: string | null = null;
      for (const p of people) {
        const hit = latest.get(p.email.trim().toLowerCase());
        if (!hit) continue;
        mailed++;
        if (!lastAt || hit.sent_at > lastAt) {
          lastAt = hit.sent_at;
          lastSubject = hit.subject;
        }
      }
      return [a.key, { mailed, total: people.length, lastSubject, lastAt }] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** Counts for every audience the composer can offer. */
export async function allAudienceCounts(): Promise<Record<string, number>> {
  const list = await allAudiences();
  const entries = await Promise.all(
    list.map(async (a) => [a.key, (await resolveAudience(a.key)).length] as const),
  );
  return Object.fromEntries(entries);
}
