import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { ownerOnly } from "../OwnerOnly";
import { AdminPage, Panel } from "../Chrome";
import { SeasonSwitch, pickSeason } from "../SeasonSwitch";
import { seasonStart } from "@/lib/audiences";
import { seasonDateBounds } from "@/lib/seasons";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { COPY_FIELDS } from "@/lib/copy";
import { INBOX_FORWARD_KEY } from "@/lib/inbox-forward";
import { getAdminUser } from "@/lib/admin";
import { PAGE_VIEW, hidesPageViews } from "@/lib/audit";
import { pageLabel } from "@/lib/staff-activity";
import { loadPersonColors } from "@/lib/person-colors";
import { isHelper, scrubHelper, staffName, toneFrom } from "@/lib/staff-display";

export const dynamic = "force-dynamic";
export const metadata = { title: "Activity", robots: { index: false } };

type Entry = {
  id: string;
  actor_email: string | null;
  action: string;
  detail: Record<string, unknown>;
  device: string | null;
  created_at: string;
};

/** Plain-English label for each action, so the log reads like a sentence. */
const LABELS: Record<string, string> = {
  sign_in: "signed in",
  sign_in_denied: "was refused sign-in",
  "dj.create": "added a DJ",
  "dj.update": "edited a DJ",
  "challenger.swap": "swapped two Knockout DJs",
  "challenger.drop": "took a DJ out of the three-way",
  "challenger.move": "moved a Knockout battle",
  "dj.delete": "deleted a DJ",
  "media.add": "attached a track",
  "media.delete": "removed a track",
  "event.create": "added a night",
  "event.update": "edited a night",
  "settings.update": "changed competition settings",
  "vote.remove": "removed a vote",
  "voter.flag": "flagged a voter",
  "voter.unflag": "cleared a flag",
  "voter.votes_void": "voided a voter's votes",
  "admin.invite": "invited a staff member",
  "voters.export": "exported the voter list",
  "copy.update": "edited page copy",
  "dj.status": "changed a DJ's status",
  "signup.draw": "drew a name from the hat",
  "signup.status": "changed a signup's status",
  "signup.checkin": "checked someone in",
  "signup.delete": "deleted a signup",
  "door.add": "added door votes",
  "door.ticket": "counted Knockout door tickets",
  "door.device_create": "made a door device setup code",
  "door.device_claim": "set up a door device",
  "door.device_revoke": "turned off a door device",
  "challenger.checkin": "checked a DJ in for a Knockout battle",
  "email.send": "sent an email",
  "email.unsubscribe": "unsubscribed",
};

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/activity", "Activity");
  if (blocked) return blocked;

  /*
   * One season at a time. The audit log records no season and most entries
   * link to nothing that has one (a sign-in, a settings change), so a season
   * here is a date range: Season 2 is everything from its first entry
   * (seasonStart) on, Season 1 everything before.
   */
  const season = pickSeason(await searchParams);
  const supabase = createSupabaseAdminClient();
  // Page views are the platform owner's alone: left out for everyone else.
  const hideViews = hidesPageViews(await getAdminUser());
  const since = await seasonStart();

  const query = (s: number, head: boolean) => {
    const b = seasonDateBounds(s, since, CURRENT_SEASON);
    if (b.empty) return null;
    let q = head
      ? supabase.from("admin_audit").select("id", { count: "exact", head: true })
      : supabase.from("admin_audit").select("id, actor_email, action, detail, device, created_at");
    if (b.from) q = q.gte("created_at", b.from);
    if (b.before) q = q.lt("created_at", b.before);
    if (hideViews) q = q.neq("action", PAGE_VIEW);
    return q;
  };
  const other = season === CURRENT_SEASON ? CURRENT_SEASON - 1 : CURRENT_SEASON;
  const list = query(season, false);
  const [{ data }, thisCount, otherCount] = await Promise.all([
    list ? list.order("created_at", { ascending: false }).limit(400) : Promise.resolve({ data: [] }),
    query(season, true) ?? Promise.resolve({ count: 0 }),
    other >= 1 ? (query(other, true) ?? Promise.resolve({ count: 0 })) : Promise.resolve({ count: 0 }),
  ]);
  const counts = { [season]: thisCount.count ?? 0, [other]: otherCount.count ?? 0 };

  const entries = (data ?? []) as Entry[];
  const signIns = entries.filter((e) => e.action === "sign_in");
  // A refused sign-in is a stranger at the door, not staff.
  const people = new Set(
    entries.filter((e) => e.action !== "sign_in_denied").map((e) => (e.actor_email ? staffName(e.actor_email) : null)).filter(Boolean),
  );
  const toneOf = toneFrom(await loadPersonColors(supabase, entries.map((e) => e.actor_email)));

  return (
    <AdminPage
      title="Activity"
      intro={`Every staff sign-in and every change made in this panel during Season ${season}, newest first (the latest 400). Times are Denver. Nobody can edit or delete this log, including the person who did the thing.`}
    >
      <SeasonSwitch path="/admin/activity" season={season} counts={counts} noun="entries" />

      <section className="grid grid-cols-3 gap-3">
        <Stat label={`Season ${season} entries`} value={thisCount.count ?? entries.length} />
        <Stat label="Sign-ins shown" value={signIns.length} />
        <Stat label="Staff shown" value={people.size} />
      </section>

      {entries.length === 0 ? (
        <Panel>
          <p className="p-2 text-center text-bone-dim">
            {season === CURRENT_SEASON
              ? `Nothing recorded in Season ${season} yet. Entries appear as staff sign in and make changes.`
              : `Nothing recorded in Season ${season}.`}
          </p>
        </Panel>
      ) : (
        <Panel title="The log" padded={false}>
        <ul className="divide-y divide-bone/10">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className={`border-l-4 px-5 py-3.5 ${toneOf(entry.actor_email).bar} ${
                entry.action === "sign_in_denied" ? "bg-gold/[0.08]" : ""
              }`}
            >
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <p className="text-[0.9375rem] leading-relaxed text-bone">
                  <span
                    className={`mr-1.5 inline-flex rounded-full px-2.5 py-0.5 text-sm font-bold ${toneOf(entry.actor_email).chip}`}
                    title={entry.actor_email && !isHelper(entry.actor_email) ? entry.actor_email : undefined}
                  >
                    {staffName(entry.actor_email)}
                  </span>
                  <span className="text-bone-dim">{scrubHelper(verbFor(entry))}</span>
                  {describeEntry(entry) && <span className="text-bone">, {scrubHelper(describeEntry(entry)!)}</span>}
                </p>

                <p className="shrink-0 text-sm text-bone-dim font-medium">
                  {new Date(entry.created_at).toLocaleString("en-US", {
                    timeZone: "America/Denver",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                  {" · "}
                  <span
                    className={
                      entry.device === "mobile" ? "text-acid" : "text-bone-dim"
                    }
                  >
                    {entry.device ?? (entry.actor_email && !entry.actor_email.includes("@") ? "automatic" : "unknown")}
                  </span>
                </p>
              </div>
            </li>
          ))}
        </ul>
        </Panel>
      )}
    </AdminPage>
  );
}

/**
 * The verb, sharpened where the detail says more than the action does. Every
 * email action is logged as `email.send`, so "sent an email" alone also
 * covered scheduling, cancelling and skipping one.
 */
function verbFor(entry: Entry): string {
  const d = entry.detail ?? {};
  if (entry.action === PAGE_VIEW) return typeof d.path === "string" ? `opened ${pageLabel(d.path)}` : "opened a page";
  // Billing, two-step resets and photo work are logged under "dj.update" too:
  // say what actually happened rather than "edited a DJ".
  if (entry.action === "dj.update") {
    const billing = typeof d.billing === "string" ? d.billing : null;
    if (billing) {
      const amount = typeof d.amount === "string" && d.amount ? `${d.amount} ` : "";
      const via = typeof d.via === "string" && d.via ? ` (${d.via})` : "";
      if (billing === "marked paid automatically") return `marked the ${amount}payment paid automatically${via}`;
      if (billing === "marked paid") return `marked the ${amount}payment paid`;
      if (billing === "reported paid") return `reported the ${amount}payment as paid`;
      return `billing: ${billing}`;
    }
    if (typeof d.security === "string") return `reset two-step sign-in${typeof d.for === "string" ? ` for ${d.for}` : ""}`;
    if ("photo_assigned" in d || "photo_unassigned" in d || "photos_pooled" in d || "photo_edited" in d) return "edited photos";
  }
  if (entry.action === "email.send") {
    if ("scheduled_job" in d) return "scheduled an email";
    if ("reopened_to_edit" in d) return "took a scheduled email off to edit it";
    if ("canceled_job" in d) return "cancelled a scheduled email";
    if ("outbox_manual_run" in d) return "sent the late emails by hand";
    if ("edited_letter" in d) return "edited a scheduled letter";
    if ("automatic_test" in d) return "sent themselves a test of an automatic email";
    if ("automatic_skip" in d) return "skipped an automatic email";
    if ("automatic_unskip" in d) return "put back an automatic email";
  }
  if (entry.action === "copy.update" && d.key === INBOX_FORWARD_KEY) return "changed who gets inbox messages";
  if (entry.action === "copy.update" && "automatic_email" in d) return "changed an automatic email setting";
  if (entry.action === "copy.update" && "night_types" in d) return "edited the night types";
  if (entry.action === "copy.update" && "signups" in d) return d.signups === "open" ? "opened entries" : "closed entries";
  return LABELS[entry.action] ?? entry.action;
}

/** The detail worth showing inline: what was sent, which line was edited. */
function describeEntry(entry: Entry): string | null {
  const d = entry.detail ?? {};
  if (entry.action === "email.send") {
    const subject = typeof d.subject === "string" && d.subject ? `“${d.subject}”` : null;
    const sent = typeof d.sent === "number" ? `to ${d.sent} ${d.sent === 1 ? "person" : "people"}` : null;
    if (subject) return [subject, sent].filter(Boolean).join(" ");
    if (typeof d.what === "string") return [d.what, sent].filter(Boolean).join(" ");
    if (typeof d.stage_name === "string") return `for ${d.stage_name}`;
    return null;
  }
  if (entry.action === PAGE_VIEW) return null;
  if (entry.action === "dj.update" && ("billing" in d || "security" in d)) return null;
  if (entry.action === "challenger.swap" && Array.isArray(d.swapped)) return d.swapped.map(String).join(" and ");
  if (entry.action === "challenger.move" && Array.isArray(d.swapped_battles)) return d.swapped_battles.map(String).join(" ⇄ ");
  if (entry.action === "copy.update") {
    if (d.key === INBOX_FORWARD_KEY) return null;
    if (typeof d.key === "string") {
      const field = COPY_FIELDS.find((f) => f.key === d.key);
      return field ? `“${field.label}” (${field.group})` : d.key;
    }
    if (typeof d.changed === "number" || typeof d.reset === "number") {
      const changed = typeof d.changed === "number" ? d.changed : 0;
      const reset = typeof d.reset === "number" ? d.reset : 0;
      return [
        changed ? `${changed} ${changed === 1 ? "line" : "lines"} changed` : "",
        reset ? `${reset} put back to the original` : "",
      ]
        .filter(Boolean)
        .join(", ") || null;
    }
    return null;
  }
  return describe(d);
}

/** Pull the one field worth showing inline out of the detail blob. */
function describe(detail: Record<string, unknown>): string | null {
  for (const key of ["stage_name", "label", "email", "reason", "tally_visibility"]) {
    const value = detail?.[key];
    if (typeof value === "string" && value) return value;
  }
  if (typeof detail?.removed === "number") return `${detail.removed} votes`;
  if (typeof detail?.voting_open === "boolean") {
    return detail.voting_open ? "voting opened" : "voting closed";
  }
  return null;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-bone/12 bg-panel p-4">
      <p className="font-display text-3xl font-extrabold leading-none text-bone">
        {value.toLocaleString()}
      </p>
      <p className="mt-2 text-sm text-bone-dim font-medium">
        {label}
      </p>
    </div>
  );
}
