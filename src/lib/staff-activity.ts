/**
 * Staff activity, in plain words: which admin page a path is, what a log line
 * means, and which device it came from. For the owner-only Staff activity
 * page. Pure and dependency-free so it runs under `node --test`.
 */

/**
 * Admin pages by path, in the words the menu uses (AdminTabs.tsx). Longest
 * match wins, so a sub-page with no name of its own reads as its section.
 * Tonight's pages depend on the kind of night: see pageLabel.
 */
const PAGES: Record<string, string> = {
  "/admin": "Home",
  "/admin/signups": "Check-in & draw",
  "/admin/tonight": "Run the night",
  "/admin/door": "Door",
  "/admin/knockout-nights": "Knockout nights",
  "/admin/knockout-checkin": "DJ check-in",
  "/admin/board": "On the board",
  "/admin/djs": "DJs",
  "/admin/photos": "Photos",
  "/admin/voting": "Voting",
  "/admin/events": "Calendar",
  "/admin/season": "Season setup",
  "/admin/posts": "Social posts",
  "/admin/votes": "Votes",
  "/admin/voters": "Voters",
  "/admin/flagged": "Flagged",
  "/admin/email": "Email",
  "/admin/email/write": "Write an email",
  "/admin/email/scheduled": "Scheduled emails",
  "/admin/email/sent": "Sent emails",
  "/admin/email/automatic": "Automatic emails",
  "/admin/email/preview": "Email preview",
  "/admin/inbox": "Inbox",
  "/admin/content": "Content",
  "/admin/settings": "Settings",
  "/admin/activity": "Activity",
  "/admin/staff-activity": "Staff activity",
  "/admin/billing": "Membership & billing",
  "/admin/billing/pay": "Pay",
  "/admin/billing/invoice": "Invoice",
  "/admin/billing/receipt": "Receipt",
  "/admin/scores": "Scores (Season 1)",
  "/admin/challenger": "Challenger letters (Season 1)",
  "/admin/knockouts": "Knockouts (Season 1)",
  "/admin/knockouts/results": "Knockout results (Season 1)",
  "/admin/weeks": "Weeks",
  "/admin/preview/weeks": "Week previews",
  "/admin/preview/knockouts": "Knockout previews",
  "/admin/checkin": "Who's here",
};

/**
 * The friendly name of an admin page. `nightKind` is the kind of tonight's
 * (or the next) night when the page was opened: on a Knockout night the menu
 * calls Run the night "Run the battles" and the Door "Door tickets".
 * Anything unknown comes back as the path itself.
 */
export function pageLabel(rawPath: string, nightKind: string | null = null): string {
  const noHash = rawPath.split("#")[0] ?? "";
  const [path = "", query = ""] = noHash.split("?");
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;

  let label: string | null = null;
  let best = "";
  for (const prefix of Object.keys(PAGES)) {
    if ((clean === prefix || clean.startsWith(`${prefix}/`)) && prefix.length > best.length) {
      best = prefix;
      label = PAGES[prefix]!;
    }
  }
  if (!label) return noHash || rawPath;

  if (best === "/admin/tonight" && nightKind === "challenger") label = "Run the battles";
  if (best === "/admin/door" && nightKind === "challenger") label = "Door tickets";
  if (best === "/admin" && clean !== "/admin") return clean;

  const season = new URLSearchParams(query).get("season");
  if (season && /^\d+$/.test(season) && !/Season \d/.test(label)) label = `${label} (Season ${season})`;
  return label;
}

/** A night on the calendar: when, and what kind. */
export type NightAt = { startsMs: number; kind: string | null };

/**
 * The kind of night the menu was showing at `atMs`: tonight's, or the next
 * one coming (the same 10-hour look-back the admin layout uses). `nights`
 * sorted by start, earliest first.
 */
export function nightKindAt(atMs: number, nights: NightAt[]): string | null {
  const from = atMs - 10 * 3_600_000;
  return nights.find((n) => n.startsMs >= from)?.kind ?? null;
}

/**
 * The device in a word or two, from the browser's user agent ("iPhone",
 * "Android phone", "Mac"). Falls back to the coarse class the log stored.
 */
export function deviceName(userAgent: string | null | undefined, device?: string | null): string | null {
  const ua = (userAgent ?? "").toLowerCase();
  if (ua) {
    if (ua.includes("iphone")) return "iPhone";
    if (ua.includes("ipad")) return "iPad";
    if (ua.includes("android")) return ua.includes("mobile") ? "Android phone" : "Android tablet";
    if (ua.includes("cros")) return "Chromebook";
    // iPadOS asks for the desktop site and says "Macintosh"; it can't be told
    // apart from a Mac here, so it reads as one.
    if (ua.includes("macintosh") || ua.includes("mac os")) return "Mac";
    if (ua.includes("windows")) return "Windows PC";
    if (ua.includes("linux")) return "Linux computer";
  }
  if (device === "mobile") return "phone";
  if (device === "tablet") return "tablet";
  if (device === "desktop") return "computer";
  return null;
}

/** A log line, as the Staff activity page reads it. */
export type ActivityEntry = {
  action: string;
  detail: Record<string, unknown> | null;
  device?: string | null;
  user_agent?: string | null;
};

/** Names for the ids a log line carries. Each returns null when unknown. */
export type ActivityNames = {
  dj?: (id: string) => string | null;
  /** A Knockout battle's place in its night's order (1 first). */
  battle?: (id: string) => number | null;
  /** The kind of night the menu showed when a page was opened. */
  nightKind?: string | null;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const quoted = (s: string) => `“${s}”`;

/**
 * One log line as a short sentence: "Signed in on iPhone", "Opened Season
 * setup", "Saved scores for Battle 3", "Added 1 door ticket for GRVF".
 * Anything it doesn't recognise falls back to the action's name.
 */
export function describeActivity(entry: ActivityEntry, names: ActivityNames = {}): string {
  const d = entry.detail ?? {};
  const djName = (key = "dj_id") => {
    const id = str(d[key]);
    return id ? (names.dj?.(id) ?? null) : null;
  };
  const dj = (key = "dj_id", fallback = "a DJ") => djName(key) ?? fallback;
  const stage = (fallback = "someone") => str(d.stage_name) ?? fallback;
  const battle = () => {
    const id = str(d.battle_id);
    const n = id ? (names.battle?.(id) ?? null) : null;
    return n ? `Battle ${n}` : "a battle";
  };

  switch (entry.action) {
    case "sign_in": {
      const on = deviceName(entry.user_agent, entry.device);
      return on ? `Signed in on ${on}` : "Signed in";
    }
    case "sign_in_denied":
      return "Was refused sign-in";
    case "page.view": {
      const path = str(d.path);
      return path ? `Opened ${pageLabel(path, names.nightKind ?? null)}` : "Opened a page";
    }

    case "dj.create":
      return `Added DJ ${stage("(no name)")}`;
    case "dj.update": {
      const billing = str(d.billing);
      if (billing === "marked paid automatically")
        return `Payment ${str(d.amount) ?? ""} marked paid automatically${str(d.via) ? ` (${str(d.via)})` : ""}`.replace("  ", " ");
      if (billing) return `Billing: ${billing}`;
      if (str(d.security)) return `Reset two-step sign-in${str(d.for) ? ` for ${str(d.for)}` : ""}`;
      if (str(d.photo_assigned)) return `Gave a photo to ${str(d.to) ?? "a DJ"}`;
      if (str(d.photo_unassigned)) return "Put a photo back in the pool";
      if (num(d.photos_pooled) !== null) return `Added ${plural(num(d.photos_pooled)!, "photo")} to the pool`;
      if (str(d.photo_edited)) return "Edited a photo";
      return `Edited DJ ${stage("(no name)")}`;
    }
    case "dj.delete":
      if (str(d.photo_deleted)) return "Deleted a photo";
      return `Deleted DJ ${djName() ?? stage("(no name)")}`;
    case "dj.status":
      if (str(d.returned_to_hat)) return `Put ${str(d.returned_to_hat)} back in the hat`;
      return `Changed ${dj()}'s status${str(d.status) ? ` to ${str(d.status)}` : ""}`;
    case "media.add":
      return `Added a track for ${dj()}`;
    case "media.delete":
      return "Removed a track";

    case "event.create":
      if (Array.isArray(d.planned)) return `Planned ${plural(d.planned.length, "night")}`;
      return `Added the night ${str(d.label) ? quoted(str(d.label)!) : ""}`.trim();
    case "event.update":
      if (d.deleted === true) return `Deleted the night ${str(d.label) ? quoted(str(d.label)!) : ""}`.trim();
      if (typeof d.hidden === "boolean") return d.hidden ? "Hid a night from the public site" : "Showed a night on the public site";
      return `Edited the night ${str(d.label) ? quoted(str(d.label)!) : ""}`.trim();
    case "week.edit":
      return "Changed a week's dates";

    case "score.save":
      if (d.no_show === true) return `Marked ${dj()} a no-show`;
      return `Saved scores for ${dj()}`;
    case "score.publish":
      return d.cleared === true || d.live === false ? "Took scores off the website" : "Published scores";
    case "round.checkin":
      return d.here === false ? `Took ${dj()} off who's here` : `Checked in ${dj()}`;

    case "settings.update":
      if (typeof d.voting_open === "boolean") return d.voting_open ? "Opened voting" : "Closed voting";
      return "Changed competition settings";
    case "voting.window":
      return "Changed the voting times";
    case "vote.remove":
      return `Removed a vote for ${dj()}`;
    case "voter.flag":
      return "Flagged a voter";
    case "voter.unflag":
      return "Cleared a voter's flag";
    case "voter.votes_void":
      return num(d.removed) !== null ? `Voided ${plural(num(d.removed)!, "vote")} from one voter` : "Voided a voter's votes";
    case "voters.export":
      return "Downloaded the voter list";

    case "admin.invite":
      return `Invited ${str(d.email) ?? "a staff member"}`;
    case "copy.update":
      if (str(d.signups)) return d.signups === "open" ? "Opened entries" : "Closed entries";
      if ("automatic_email" in d) return "Changed an automatic email setting";
      if ("night_types" in d) return "Edited the night types";
      if (num(d.changed) !== null) return `Edited page words (${plural(num(d.changed)!, "line")})`;
      return "Changed a setting";

    case "signup.draw":
      return `Drew ${stage()} from the hat`;
    case "signup.status":
      return `Marked a signup ${str(d.status) ?? "changed"}`;
    case "signup.delete":
      return `Deleted the signup for ${stage()}`;
    case "signup.checkin":
      return d.here === false ? `Took ${stage()} off who's here` : `Checked in ${stage()}`;
    case "signup.edit": {
      const was = (d.was ?? {}) as Record<string, unknown>;
      return `Fixed contact details for ${str(was.stage_name) ?? "a signup"}`;
    }

    case "door.add": {
      const guests = num(d.guests);
      return guests !== null ? `Added ${plural(guests, "door guest")} for ${dj()}` : `Added door votes for ${dj()}`;
    }
    case "door.ticket": {
      const delta = num(d.delta) ?? 0;
      if (delta < 0) return `Took back ${plural(-delta, "door ticket")} from ${dj()}`;
      return `Added ${plural(delta, "door ticket")} for ${dj()}`;
    }
    case "door.device_create":
      return `Made a setup code for a door device${str(d.label) ? ` (${str(d.label)})` : ""}`;
    case "door.device_claim":
      return `Set up a door device${str(d.label) ? ` (${str(d.label)})` : ""}`;
    case "challenger.checkin":
      return d.here === false ? `Took ${dj()} off who's here` : `Checked in ${dj()} for their Knockout battle`;
    case "door.device_revoke":
      return `Turned off a door device${str(d.label) ? ` (${str(d.label)})` : ""}`;

    case "email.send": {
      const subject = str(d.subject);
      if ("scheduled_job" in d) return subject ? `Scheduled the email ${quoted(subject)}` : "Scheduled an email";
      if ("reopened_to_edit" in d) return "Took a scheduled email off to edit it";
      if ("canceled_job" in d) return "Cancelled a scheduled email";
      if ("outbox_manual_run" in d) return "Sent the late emails by hand";
      if ("edited_letter" in d) return "Edited a scheduled letter";
      if ("automatic_test" in d) return "Sent themselves a test email";
      if ("automatic_skip" in d) return `Skipped an automatic email${str(d.stage_name) ? ` for ${str(d.stage_name)}` : ""}`;
      if ("automatic_unskip" in d) return `Put back an automatic email${str(d.stage_name) ? ` for ${str(d.stage_name)}` : ""}`;
      if (subject) return `Sent the email ${quoted(subject)}`;
      if (str(d.what)) return `Sent the ${str(d.what)} email`;
      return "Sent an email";
    }
    case "email.unsubscribe":
      return "Unsubscribed someone";

    case "round.create":
      return `Added the round ${str(d.name) ? quoted(str(d.name)!) : ""}`.trim();
    case "round.update":
      return "Edited a round";
    case "round.delete":
      return "Deleted a round";
    case "round.move":
      return "Moved a round";
    case "round.standard":
      return "Set up the standard season";

    case "night.lineup":
      if (typeof d.added === "number") return `Added ${plural(d.added, "DJ")} to the line-up`;
      if (str(d.added)) return `Added ${dj("added")} to the line-up`;
      if (str(d.removed)) return `Took ${dj("removed")} off the line-up`;
      return "Changed the line-up";
    case "night.checkin":
      if (d.state === "here") return `Marked ${dj()} here`;
      if (d.state === "no_show") return `Marked ${dj()} a no-show`;
      return `Reset ${dj()}'s check-in`;
    case "night.score":
      return `Saved a score for ${dj()}`;
    case "night.votes":
      return "Saved tonight's vote counts";
    case "night.vote_window":
      return "Set tonight's voting window";
    case "night.cut":
      return d.cleared === true ? "Cleared the call" : "Made the call on who goes through";
    case "night.save":
      return d.saved === false ? `Undid the save for ${dj()}` : `Saved ${dj()}`;
    case "night.publish":
      return "Published the night's results";
    case "night.unpublish":
      return "Took the night's results down";

    case "challenger.lock":
      return "Locked the Knockout pairings";
    case "challenger.unlock":
      return "Unlocked the Knockout pairings";
    case "challenger.split":
      return "Spread the battles over the Knockout nights";
    case "challenger.move":
      if (str(d.waiting)) return `Put ${str(d.waiting)} on the waiting list: ${str(d.outcome) ?? ""}`;
      if (str(d.placed)) return `Placed ${str(d.placed)}: ${str(d.outcome) ?? ""}`;
      if (str(d.brought_back)) return `Brought ${str(d.brought_back)} back (on the waiting list)`;
      if (d.whole_night === true) return `Moved every battle (${num(d.battles) ?? "?"}) from one night to another`;
      if (str(d.rescheduled_dj))
        return `Rescheduled ${str(d.rescheduled_dj)} into ${str(d.into) ?? "another battle"}${
          str(d.filled_by) ? `; ${str(d.filled_by)} took their place` : str(d.straight_through) ? `; ${str(d.straight_through)} went straight through` : ""
        }`;
      if (str(d.moved_dj)) return `Moved ${str(d.moved_dj)} into ${str(d.into) ?? "another battle"} (now a three-way)`;
      if (Array.isArray(d.swapped_battles) && d.swapped_battles.length === 2)
        return `Swapped the nights of ${String(d.swapped_battles[0])} and ${String(d.swapped_battles[1])}`;
      return `Moved ${battle()} to another night`;
    case "challenger.swap":
      return Array.isArray(d.swapped) && d.swapped.length === 2
        ? `Swapped ${String(d.swapped[0])} and ${String(d.swapped[1])} between battles`
        : "Swapped two DJs between battles";
    case "challenger.drop":
      if (d.no_show === true) return `Marked ${str(d.stage_name) ?? "a DJ"} as a no-show: ${str(d.outcome) ?? "they're out"}`;
      if (d.from_waiting === true) return `Marked ${str(d.stage_name) ?? "a DJ"} out from the waiting list`;
      return `Took ${str(d.stage_name) ?? "a DJ"} out of the three-way battle`;
    case "challenger.confirm":
      return "Confirmed the Knockout schedule";
    case "challenger.publish_changes": {
      const n = Array.isArray(d.djs) ? d.djs.length : 0;
      return n ? `Published Knockout changes: ${plural(n, "DJ")} emailed in an hour` : "Published Knockout changes (nobody to email)";
    }
    case "challenger.judges":
      return num(d.judges) !== null ? `Set ${plural(num(d.judges)!, "judge")} for the night` : "Changed the number of judges";
    case "challenger.result":
      if (d.judge_scores) return `Saved scores for ${battle()}`;
      if (!str(d.winner)) return `Took the winner off ${battle()}`;
      return `Picked ${dj("winner")} as the winner of ${battle()}`;
    case "challenger.publish":
      return "Published the Knockout results";
    case "challenger.unpublish":
      return "Took the Knockout results down";
    case "challenger.save":
      return `Gave ${str(d.dj) ?? "a DJ"} a judges' save`;
    case "challenger.unsave":
      return `Took back ${str(d.dj) ?? "a DJ"}'s judges' save`;
  }
  return entry.action;
}

const DAY_KEY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Denver",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const DAY_NAME = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  weekday: "long",
  month: "short",
  day: "numeric",
});
const CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Denver",
  hour: "numeric",
  minute: "2-digit",
});

/** The Denver calendar day of an instant, "2026-11-30". */
export function denverDay(at: string | number | Date): string {
  return DAY_KEY.format(new Date(at));
}

/** A day heading: "Today", "Yesterday", or "Saturday, Nov 28" (Denver). */
export function dayHeading(day: string, nowMs: number): string {
  const today = denverDay(nowMs);
  if (day === today) return "Today";
  if (day === denverDay(nowMs - 86_400_000)) return "Yesterday";
  // Noon UTC on that date is the same date in Denver.
  return DAY_NAME.format(new Date(`${day}T12:00:00Z`));
}

/** The Denver wall-clock time of an instant: "9:42 PM". */
export function denverClock(at: string | number | Date): string {
  return CLOCK.format(new Date(at));
}

/** Rows grouped by Denver day, keeping their order (newest first in, newest first out). */
export function groupByDay<T extends { created_at: string }>(rows: T[]): { day: string; rows: T[] }[] {
  const out: { day: string; rows: T[] }[] = [];
  for (const row of rows) {
    const day = denverDay(row.created_at);
    const last = out[out.length - 1];
    if (last && last.day === day) last.rows.push(row);
    else out.push({ day, rows: [row] });
  }
  return out;
}

/** The time windows the page offers, by URL value. */
export const RANGES = {
  "24h": { label: "Last 24 hours", hours: 24 },
  "7d": { label: "Last 7 days", hours: 24 * 7 },
  "30d": { label: "Last 30 days", hours: 24 * 30 },
} as const;
export type RangeKey = keyof typeof RANGES;

export function pickRange(raw: unknown): RangeKey {
  return typeof raw === "string" && raw in RANGES ? (raw as RangeKey) : "7d";
}

/**
 * The path a page view records: the admin path and its query, nothing after
 * `#`, at most 300 characters. Null for anything that isn't an admin page,
 * or is the sign-in page.
 */
export function cleanViewPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.split("#")[0]!.trim().slice(0, 300);
  if (!/^\/admin(?:[/?]|$)/.test(path)) return null;
  if (/^\/admin\/sign-in(?:[/?]|$)/.test(path)) return null;
  // Control characters have no business in a path.
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    if (c < 32 || c === 127) return null;
  }
  return path;
}
