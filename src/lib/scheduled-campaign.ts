/**
 * "Send later" for a composed email: the pure half.
 *
 * Everything here is arithmetic and validation with no database and no
 * `server-only`, so the parts that are easy to get subtly wrong — Denver wall
 * time across a DST change, and which outbox tick actually picks a job up —
 * are covered by `node --test` rather than discovered in someone's inbox.
 */

export const DENVER_TZ = "America/Denver";

/** The job kind a scheduled composer send is stored under. */
export const CAMPAIGN_JOB_KIND = "campaign";

/**
 * The Vercel cron schedule for `/api/cron/outbox`, copied from vercel.json:
 * five past every hour, as 24 daily entries (Hobby plan runs each entry once a
 * day, so "every hour" has to be spelled out).
 *
 * Held here so the composer can say when a scheduled send will really go out;
 * a test reads vercel.json and fails if the two ever disagree. All UTC, daily.
 */
export const VERCEL_OUTBOX_CRONS = Array.from({ length: 24 }, (_, h) => `5 ${h} * * *`);

type Wall = { y: number; mo: number; d: number; h: number; mi: number };

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: DENVER_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function denverWall(at: Date): Wall {
  const p = Object.fromEntries(
    partsFormatter.formatToParts(at).map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return {
    y: Number(p.year),
    mo: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour) % 24,
    mi: Number(p.minute),
  };
}

/** Denver's offset from UTC at an instant, in minutes (-360 MDT, -420 MST). */
export function denverOffsetMinutes(at: Date): number {
  const w = denverWall(at);
  const asUtc = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi);
  const floored = Math.floor(at.getTime() / 60_000) * 60_000;
  return Math.round((asUtc - floored) / 60_000);
}

export type LocalTimeResult =
  | { ok: true; iso: string; ambiguous: boolean }
  | { ok: false; reason: string };

/**
 * A Denver date and clock time ("2026-11-12", "09:00") as a UTC instant.
 *
 * Tries both of the offsets in force either side of the date and keeps the
 * ones whose instant reads back as the same wall time. That handles the two
 * awkward hours honestly: 2:30am on the spring-forward Sunday does not exist
 * (refused, rather than silently moved), and 1:30am on the fall-back Sunday
 * happens twice (the first one is used, and flagged).
 */
export function denverLocalToUtc(date: string, time: string): LocalTimeResult {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!dm || !tm) return { ok: false, reason: "Pick a date and a time." };

  const want: Wall = {
    y: Number(dm[1]),
    mo: Number(dm[2]),
    d: Number(dm[3]),
    h: Number(tm[1]),
    mi: Number(tm[2]),
  };
  if (want.mo < 1 || want.mo > 12 || want.d < 1 || want.d > 31 || want.h > 23 || want.mi > 59) {
    return { ok: false, reason: "That isn't a real date and time." };
  }

  const naive = Date.UTC(want.y, want.mo - 1, want.d, want.h, want.mi);
  const day = 86_400_000;
  const offsets = [
    ...new Set([
      denverOffsetMinutes(new Date(naive - day)),
      denverOffsetMinutes(new Date(naive)),
      denverOffsetMinutes(new Date(naive + day)),
    ]),
  ];

  const hits = offsets
    .map((off) => naive - off * 60_000)
    .filter((t) => {
      const got = denverWall(new Date(t));
      return (
        got.y === want.y && got.mo === want.mo && got.d === want.d && got.h === want.h && got.mi === want.mi
      );
    })
    .sort((a, b) => a - b);

  if (hits.length === 0) {
    return {
      ok: false,
      reason: "That time doesn't exist in Denver, the clocks skip that hour. Pick another time.",
    };
  }
  return { ok: true, iso: new Date(hits[0]!).toISOString(), ambiguous: hits.length > 1 };
}

/** "Thu, Nov 12, 2026, 9:00 AM MST", for confirmations and lists. */
export function formatDenver(when: string | Date): string {
  return new Date(when).toLocaleString("en-US", {
    timeZone: DENVER_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

/** Daily UTC "m h * * *" entries as minute-of-day, ignoring anything else. */
function dailyMinutes(crons: string[]): number[] {
  return crons
    .map((c) => /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(c.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => Number(m[2]) * 60 + Number(m[1]))
    .sort((a, b) => a - b);
}

/**
 * The first outbox tick at or after `runAt` — when a job due then is actually
 * claimed and sent. Null if the schedule has no daily entries.
 */
export function nextOutboxRun(runAt: Date, crons: string[] = VERCEL_OUTBOX_CRONS): Date | null {
  const minutes = dailyMinutes(crons);
  if (!minutes.length) return null;
  const startOfDay = Date.UTC(runAt.getUTCFullYear(), runAt.getUTCMonth(), runAt.getUTCDate());
  for (let dayOffset = 0; dayOffset < 2; dayOffset++) {
    for (const m of minutes) {
      const t = startOfDay + dayOffset * 86_400_000 + m * 60_000;
      if (t >= runAt.getTime()) return new Date(t);
    }
  }
  return null;
}

/**
 * When a job due at `runAt` really goes, in words a person uses.
 *
 * Sends happen once an hour at about five past, so a job set for 12:00 goes
 * around 12:05. `{ day: "Fri, Nov 6", time: "12:05 PM", text: "Fri, Nov 6,
 * around 12:05 PM" }`, Denver time. Falls back to the due time itself when
 * the schedule has no ticks.
 */
export function sendsAround(
  runAt: string | Date,
  crons: string[] = VERCEL_OUTBOX_CRONS,
): { day: string; time: string; text: string } {
  const due = new Date(runAt);
  const tick = nextOutboxRun(due, crons) ?? due;
  const day = tick.toLocaleDateString("en-US", {
    timeZone: DENVER_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const time = tick.toLocaleTimeString("en-US", {
    timeZone: DENVER_TZ,
    hour: "numeric",
    minute: "2-digit",
  });
  return { day, time, text: `${day}, around ${time}` };
}

/**
 * A moment in the words a person uses, Denver time, measured from `now`:
 * "today at 12 PM", "tomorrow at 9:30 AM", "on Friday at 12 PM" within the
 * coming week, otherwise "on Fri, Nov 13 at 12 PM". For sentences on the
 * admin Email pages ("Next: 'Voting is open' goes to 11 DJs on Friday at
 * 12 PM").
 */
export function denverFriendly(at: number | string | Date, now: number | Date): string {
  const when = new Date(at);
  if (!Number.isFinite(when.getTime())) return "";
  const a = denverWall(when);
  const b = denverWall(new Date(now));
  const days = Math.round((Date.UTC(a.y, a.mo - 1, a.d) - Date.UTC(b.y, b.mo - 1, b.d)) / 86_400_000);
  const hour = a.h % 12 === 0 ? 12 : a.h % 12;
  const time = `${hour}${a.mi ? `:${String(a.mi).padStart(2, "0")}` : ""} ${a.h < 12 ? "AM" : "PM"}`;
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  if (days > 1 && days < 7) {
    return `on ${when.toLocaleDateString("en-US", { timeZone: DENVER_TZ, weekday: "long" })} at ${time}`;
  }
  const day = when.toLocaleDateString("en-US", {
    timeZone: DENVER_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `on ${day} at ${time}`;
}

/** A UTC instant as the Denver date and clock time a form's inputs take: ["2026-11-12", "09:00"]. */
export function denverDateAndTime(iso: string | Date): [string, string] | null {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return null;
  const w = denverWall(at);
  const pad = (n: number) => String(n).padStart(2, "0");
  return [`${w.y}-${pad(w.mo)}-${pad(w.d)}`, `${pad(w.h)}:${pad(w.mi)}`];
}

/**
 * The tick times in Denver clock time on a given day, earliest first:
 * "8:05 AM, 11:05 AM, 8:02 PM, 11:05 PM" in winter.
 */
export function outboxTimesInDenver(
  on: Date = new Date(),
  crons: string[] = VERCEL_OUTBOX_CRONS,
): string[] {
  const startOfDay = Date.UTC(on.getUTCFullYear(), on.getUTCMonth(), on.getUTCDate());
  return dailyMinutes(crons)
    .map((m) => new Date(startOfDay + m * 60_000))
    .map((d) => ({ d, w: denverWall(d) }))
    .sort((a, b) => a.w.h * 60 + a.w.mi - (b.w.h * 60 + b.w.mi))
    .map(({ d }) =>
      d.toLocaleTimeString("en-US", { timeZone: DENVER_TZ, hour: "numeric", minute: "2-digit" }),
    );
}

/** Sends further out than this are almost certainly a typo'd year. */
export const MAX_SCHEDULE_DAYS = 90;

/** Refuses a send time in the past or implausibly far away. */
export function checkScheduleTime(iso: string, now: Date = new Date()): string | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "Pick a date and a time.";
  if (t <= now.getTime() + 60_000) {
    return "That time has already passed. Pick a time in the future, or send it now.";
  }
  if (t > now.getTime() + MAX_SCHEDULE_DAYS * 86_400_000) {
    return `That is more than ${MAX_SCHEDULE_DAYS} days away. Check the date.`;
  }
  return null;
}

/** One blank line between paragraphs, exactly as the composer's send splits. */
export function splitParagraphs(body: string): string[] {
  return body
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * What a scheduled composer send stores on its `scheduled_jobs` row.
 *
 * The audience is a key, not a list: it is resolved again when the job runs,
 * exactly as pressing Send would resolve it. A hand-picked send has no query,
 * so its addresses are stored instead. There is no test address — a test is
 * something you send now, never later.
 */
export type CampaignJobPayload = {
  audience: string;
  audience_label: string;
  /** Only for the hand-picked audience. */
  recipients: string[] | null;
  subject: string;
  preheader: string;
  body: string;
  cta_label: string;
  cta_url: string;
  /** The headcount shown in the confirmation, for comparing at run time. */
  count_at_schedule: number;
  scheduled_by: string;
  /** Where replies go, when it isn't the site-wide reply address. */
  reply_to?: string | null;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Reads a stored payload back, or null if it isn't a sendable campaign. */
export function parseCampaignPayload(raw: unknown): CampaignJobPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const audience = str(p.audience).trim();
  const subject = str(p.subject).trim();
  const body = str(p.body).trim();
  if (!audience || !subject || !body) return null;

  const recipients = Array.isArray(p.recipients)
    ? p.recipients.filter((r): r is string => typeof r === "string" && r.trim() !== "")
    : null;
  if (audience === "custom" && !recipients?.length) return null;

  return {
    audience,
    audience_label: str(p.audience_label) || audience,
    recipients: audience === "custom" ? recipients : null,
    subject,
    preheader: str(p.preheader).trim(),
    body,
    cta_label: str(p.cta_label).trim(),
    cta_url: str(p.cta_url).trim(),
    count_at_schedule: Number.isFinite(Number(p.count_at_schedule)) ? Number(p.count_at_schedule) : 0,
    scheduled_by: str(p.scheduled_by) || "unknown",
    reply_to: /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(str(p.reply_to).trim()) ? str(p.reply_to).trim() : null,
  };
}
