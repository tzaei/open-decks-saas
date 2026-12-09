import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * The season, as a calendar feed.
 *
 * An .ics file rather than a "add to Google Calendar" link, because those only
 * carry one event at a time and this is eleven Wednesdays — nobody is clicking
 * eleven buttons. Every calendar app on every phone opens .ics natively, so one
 * file covers Apple, Google, Outlook and whatever else without picking sides.
 *
 * Served as a live feed, not a snapshot. Subscribing to this URL (webcal://)
 * means a date the venue moves updates in everyone's calendar instead of
 * leaving them at the door on the wrong night. The same URL still works as a
 * plain download for anyone who just wants the dates once.
 */

export const dynamic = "force-dynamic";

/** Folds a line to 75 octets, as the spec requires. Long labels break clients. */
function fold(line: string): string {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 73));
  rest = rest.slice(73);
  while (rest.length) {
    parts.push(` ${rest.slice(0, 72)}`);
    rest = rest.slice(72);
  }
  return parts.join("\r\n");
}

/** Escapes the four characters ICS treats as syntax. */
function esc(v: string): string {
  return v
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function stamp(d: Date): string {
  return `${d.toISOString().replace(/[-:]/g, "").split(".")[0]}Z`;
}

export async function GET() {
  const supabase = createSupabaseAdminClient();
  const { data: events } = await supabase
    .from("events")
    .select("id, slug, label, tagline, starts_at, doors_at, room, status")
    .neq("status", "cancelled")
    .eq("hidden", false)
    .order("starts_at");

  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://opendecks.taverndenver.com";
  const now = stamp(new Date());

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OPEN DECKS//The Warehouse//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:OPEN DECKS at The Warehouse",
    "X-WR-CALDESC:Wednesdays at The Warehouse. Denver's DJ competition.",
    // Tells subscribing clients how often to re-check.
    "REFRESH-INTERVAL;VALUE=DURATION:PT12H",
    "X-PUBLISHED-TTL:PT12H",
  ];

  for (const e of events ?? []) {
    const start = new Date(e.doors_at ?? e.starts_at);
    // No end time is stored, so a night is treated as four hours — long enough
    // to read as an evening, short enough not to swallow the next day.
    const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.id}@opendecks.taverndenver.com`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      fold(`SUMMARY:${esc(`OPEN DECKS, ${e.label}`)}`),
      fold(
        `DESCRIPTION:${esc(
          [e.tagline, `Details: ${site}/shows`].filter(Boolean).join("\n\n"),
        )}`,
      ),
      fold(`LOCATION:${esc(`${e.room ?? "The Warehouse"}, Tavern on Blake Street, Denver, CO`)}`),
      fold(`URL:${site}/shows`),
      "STATUS:CONFIRMED",
      "BEGIN:VALARM",
      "TRIGGER:-PT2H",
      "ACTION:DISPLAY",
      "DESCRIPTION:OPEN DECKS tonight at The Warehouse",
      "END:VALARM",
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");

  return new Response(`${lines.join("\r\n")}\r\n`, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="open-decks.ics"',
      "cache-control": "public, max-age=1800",
    },
  });
}
