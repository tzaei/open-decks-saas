import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { denverNightOf, denverToday } from "@/lib/dates";
import { requestNow } from "@/lib/request-now";
import { loadDoorBattles, type DoorBattle } from "@/lib/door-tickets";
import { loadChallengerNights, type ChallengerNight } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import Link from "next/link";

import { AdminPage, EmptyState, Panel } from "../Chrome";
import { HowItWorks } from "../HowItWorks";
import { DoorDevicesPanel } from "./DoorDevicesPanel";
import { DoorSheet } from "./DoorSheet";
import { KnockoutDoorSheet } from "./KnockoutDoorSheet";
import { NightPicker } from "../tonight/NightPicker";

export const dynamic = "force-dynamic";
export const metadata = { title: "Door", robots: { index: false } };

const day = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * The door.
 *
 * On a Season 2 Knockout night (a calendar night of kind "challenger" whose
 * show is tonight, Denver time, running past midnight until 4 AM), it's the
 * Knockout door sheet: every DJ battling tonight, battle by battle, and their
 * door tickets, 2 points each in their battle. Any other day it opens on the
 * next Knockout night (else the last), and "Which night?" switches to
 * another (`?night=<id>`; `?event=` still works), to fix a count before the
 * results are published.
 *
 * `?season1=1` is Season 1's draw-door sheet: guests counted at the door
 * for a DJ, each worth two votes. Archive only, and Season 1 DJs only: it used
 * to list every active DJ, which would have added votes to Season 2's board.
 */
export default async function DoorPage({
  searchParams,
}: {
  searchParams: Promise<{ night?: string; event?: string; season1?: string }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin/sign-in");

  const params = await searchParams;
  const nowMs = await requestNow();
  const knockouts = await loadChallengerNights(CURRENT_SEASON);
  const tonight = denverNightOf(new Date(nowMs));
  const chosen = params.season1
    ? null
    : (knockouts.find((n) => n.id === (params.night ?? params.event)) ??
      knockouts.find((n) => denverNightOf(n.startsAt) === tonight) ??
      knockouts.find((n) => denverNightOf(n.startsAt) > tonight) ??
      knockouts.at(-1) ??
      null);
  if (chosen) {
    return <KnockoutDoor night={chosen} nights={knockouts} tonight={tonight} nowMs={nowMs} />;
  }
  return <Season1Door knockouts={knockouts} nowMs={nowMs} />;
}

/** The other Knockout nights, as small links: `?event=<id>`. */
function NightLinks({ nights, current }: { nights: ChallengerNight[]; current: string | null }) {
  const others = nights.filter((n) => n.id !== current);
  if (!others.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-sm text-bone-dim">
      <span>{current ? "Other Knockout nights:" : "Knockout nights:"}</span>
      {others.map((n) => (
        <Link
          key={n.id}
          href={`/admin/door?event=${n.id}`}
          className="inline-flex min-h-11 items-center text-haze underline underline-offset-2"
        >
          {day(n.startsAt)}
          {n.published ? " (published)" : ""}
        </Link>
      ))}
    </p>
  );
}

/** Season 2's Knockout door sheet for one night. */
async function KnockoutDoor({
  night,
  nights,
  tonight,
  nowMs,
}: {
  night: ChallengerNight;
  nights: ChallengerNight[];
  /** Tonight's Denver night, YYYY-MM-DD. */
  tonight: string;
  nowMs: number;
}) {
  const isTonight = denverNightOf(night.startsAt) === tonight;
  const loaded = await loadDoorBattles(night.id);
  const battles: DoorBattle[] = loaded.ok ? loaded.battles : [];
  const locked = night.published;

  return (
    <AdminPage
      eyebrow="Season 2 · Knockout night"
      title="Door sheet"
      intro={`${night.label}, ${when(night.startsAt)}.`}
      action={
        <Link
          href={`/admin/tonight?night=${night.id}`}
          className="inline-flex min-h-11 items-center text-sm font-medium text-haze underline underline-offset-2"
        >
          Run the night →
        </Link>
      }
    >
      {nights.length > 1 && (
        <NightPicker
          nights={nights.map((n) => ({
            id: n.id,
            label: `${day(n.startsAt)} · ${n.label}${
              n.published ? " · published" : denverNightOf(n.startsAt) === tonight ? " · tonight" : ""
            }`,
          }))}
          chosen={night.id}
        />
      )}

      <DoorDevicesPanel nowMs={nowMs} />

      <HowItWorks
        steps={[
          <>Someone at the door gives the name of a DJ battling tonight.</>,
          <>
            Tap that DJ&apos;s big <strong>+1 ticket</strong> button. A group for the same DJ? Type how many and tap{" "}
            <strong>Add</strong>.
          </>,
          <>
            Tapped the wrong DJ? Tap <strong>−1</strong> under them, then tap the right one.
          </>,
        ]}
        note="Each ticket = 2 points for that DJ in tonight's battle."
      />

      {!isTonight && (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-[0.9375rem] text-gold">
          {denverNightOf(night.startsAt) < tonight
            ? `This was ${day(night.startsAt)}. Only change counts here to fix a mistake.`
            : `This isn't tonight: it's ${day(night.startsAt)}. Tickets are counted on the night.`}
        </p>
      )}
      {locked && (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-[0.9375rem] text-gold">
          This night&apos;s results are on the website, so tickets can&apos;t change. To fix one, undo the publish on{" "}
          <Link href={`/admin/tonight?night=${night.id}`} className="underline underline-offset-2">
            Run the night
          </Link>{" "}
          first.
        </p>
      )}

      {!loaded.ok ? (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-sm text-gold">{loaded.error}</p>
      ) : battles.length === 0 ? (
        <EmptyState>
          No battles on this night yet. Battles are put on nights in{" "}
          <Link href="/admin/season#challenger-nights" className="text-haze underline underline-offset-2">
            Season setup
          </Link>
          .
        </EmptyState>
      ) : (
        <KnockoutDoorSheet eventId={night.id} battles={battles} locked={locked} />
      )}

      <p className="text-sm text-bone-dim">
        <Link href="/admin/door?season1=1" className="inline-flex min-h-11 items-center underline underline-offset-2">
          Season 1 door sheet (archive)
        </Link>
      </p>
    </AdminPage>
  );
}

/** Season 1's draw-door sheet, unchanged: guests at the door, 2 votes each. */
async function Season1Door({ knockouts, nowMs }: { knockouts: ChallengerNight[]; nowMs: number }) {
  const supabase = createSupabaseAdminClient();
  const today = denverToday();

  const [{ data: djs }, { data: tallies }, { data: auditRows }] =
    await Promise.all([
      supabase
        .from("djs")
        .select("id, stage_name, photo_url, status")
        .eq("status", "active")
        .eq("season", 1)
        .order("stage_name"),
      supabase
        .from("vote_tallies")
        .select("dj_id, total_votes, today_votes, today_date"),
      supabase
        .from("admin_audit")
        .select("detail, created_at")
        .eq("action", "door.add")
        .gte("created_at", `${today}T00:00:00-06:00`)
        .order("created_at", { ascending: false }),
    ]);

  const tallyByDj = new Map(
    (tallies ?? []).map((t) => [t.dj_id, t]),
  );

  const doorCountByDj = new Map<string, number>();
  for (const row of auditRows ?? []) {
    const detail = row.detail as Record<string, unknown> | null;
    const djId = detail?.dj_id as string | undefined;
    if (!djId) continue;
    // Rows written before the door took a guest count are one guest each.
    const guests = Number(detail?.guests ?? 1) || 1;
    doorCountByDj.set(djId, (doorCountByDj.get(djId) ?? 0) + guests);
  }

  const totalDoorGuests = Array.from(doorCountByDj.values()).reduce(
    (sum, n) => sum + n,
    0,
  );

  return (
    <AdminPage
      eyebrow="Season 1 archive"
      title="Draw door, Season 1"
      intro="Season 1's door sheet: how many guests came for each DJ, each guest worth 2 votes added to that DJ's total."
      action={
        <p className="text-sm text-bone-dim font-medium">
          {totalDoorGuests} guest{totalDoorGuests === 1 ? "" : "s"} tonight
        </p>
      }
    >
      <DoorDevicesPanel nowMs={nowMs} />

      <div className="rounded-xl border border-haze/30 bg-haze/[0.06] px-4 py-3">
        <p className="text-[0.9375rem] leading-snug text-bone">
          On a Knockout night this page becomes the door sheet: tickets for each DJ battling, 2 points each.
        </p>
        <NightLinks nights={knockouts} current={null} />
      </div>

      <Panel title="Not for Season 2">
        <p className="text-sm leading-relaxed text-bone">
          Season 2 doesn&rsquo;t turn door guests into votes. If a round gives crowd points, they&rsquo;re
          entered on Run the night. Don&rsquo;t use this sheet on a Season 2 night. To check people in for
          a draw, use{" "}
          <Link href="/admin/signups" className="text-gold underline underline-offset-4">
            Check-in &amp; draw
          </Link>
          ; on a round night, use{" "}
          <Link href="/admin/tonight" className="text-gold underline underline-offset-4">
            Run the night
          </Link>
          .
        </p>
      </Panel>

      {(djs ?? []).length === 0 ? (
        <p className="rounded-xl border border-bone/12 bg-panel p-6 text-center text-bone-dim">
          No active Season 1 DJs.
        </p>
      ) : (
        <DoorSheet
          djs={(djs ?? []).map((dj) => ({
            id: dj.id,
            stageName: dj.stage_name,
            photoUrl: dj.photo_url,
            totalVotes: tallyByDj.get(dj.id)?.total_votes ?? 0,
            doorGuests: doorCountByDj.get(dj.id) ?? 0,
          }))}
        />
      )}
    </AdminPage>
  );
}
