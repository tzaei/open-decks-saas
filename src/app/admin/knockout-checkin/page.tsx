import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { denverNightOf } from "@/lib/dates";
import { loadDoorBattles } from "@/lib/door-tickets";
import { loadArrivals } from "@/lib/knockout-checkin";
import { requestNow } from "@/lib/request-now";
import { loadChallengerNights } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";

import { AdminPage, EmptyState } from "../Chrome";
import { HowItWorks } from "../HowItWorks";
import { KnockoutChangesPanel } from "../KnockoutChangesPanel";
import { NightPicker } from "../tonight/NightPicker";
import { checkInKnockoutDj } from "../door/checkin-actions";
import { KnockoutCheckIn } from "../door/KnockoutCheckIn";

export const dynamic = "force-dynamic";
export const metadata = { title: "DJ check-in", robots: { index: false } };

const day = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });

/**
 * Knockout DJ check-in: who has turned up for tonight's battles. Opens on
 * tonight's Knockout night, else the next one. "Which night?" switches to
 * another (`?night=<id>`; `?event=` still works), so a past night can be
 * put right.
 */
export default async function KnockoutCheckInPage({
  searchParams,
}: {
  searchParams: Promise<{ night?: string; event?: string }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin/sign-in");

  const params = await searchParams;
  const nowMs = await requestNow();
  const nights = await loadChallengerNights(CURRENT_SEASON);
  const today = denverNightOf(new Date(nowMs));
  const night =
    nights.find((n) => n.id === (params.night ?? params.event)) ??
    nights.find((n) => denverNightOf(n.startsAt) === today) ??
    nights.find((n) => denverNightOf(n.startsAt) > today) ??
    nights.at(-1) ??
    null;

  if (!night) {
    return (
      <AdminPage eyebrow="Season 2 · Knockout night" title="DJ check-in">
        <EmptyState>No Knockout nights on the calendar.</EmptyState>
      </AdminPage>
    );
  }
  const isTonight = denverNightOf(night.startsAt) === today;
  const [loaded, arrivals] = await Promise.all([loadDoorBattles(night.id), loadArrivals(night.id)]);

  return (
    <AdminPage
      eyebrow="Season 2 · Knockout night"
      title="DJ check-in"
      intro={`${night.label}, ${day(night.startsAt)}.`}
      action={
        <Link href={`/admin/door?night=${night.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-haze underline underline-offset-2">
          Door tickets →
        </Link>
      }
    >
      <HowItWorks
        steps={[
          <>When a DJ arrives, find their name and tap <strong>Check in</strong>.</>,
          <>Tapped the wrong one? Tap <strong>Undo</strong>.</>,
          <>
            Need to change a battle? On the <strong>Battle board</strong> below, drag a DJ onto another DJ (or onto
            the waiting list) and pick what should happen. Or tap <strong>Not here?</strong> next to their name.
          </>,
        ]}
        note="Door iPads and phones set up on Door tickets can check DJs in too."
      />

      {nights.length > 1 && (
        <NightPicker
          nights={nights.map((n) => ({
            id: n.id,
            label: `${day(n.startsAt)} · ${n.label}${
              n.published ? " · published" : denverNightOf(n.startsAt) === today ? " · tonight" : ""
            }`,
          }))}
          chosen={night.id}
        />
      )}

      {!isTonight && (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-[0.9375rem] text-gold">
          {denverNightOf(night.startsAt) < today
            ? `This was ${day(night.startsAt)}. Changes here fix that night's check-in and battles.`
            : `This isn't tonight: it's ${day(night.startsAt)}.`}
        </p>
      )}

      {!loaded.ok ? (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-sm text-gold">{loaded.error}</p>
      ) : loaded.battles.length === 0 ? (
        <EmptyState>No battles on this night yet.</EmptyState>
      ) : (
        <KnockoutCheckIn eventId={night.id} battles={loaded.battles} arrivals={arrivals} save={checkInKnockoutDj} changeable />
      )}

      {/* Didn't show up, walk-ins, swap, move: the same tools as Knockout nights. */}
      <KnockoutChangesPanel open={false} board={{ eventId: night.id, arrivals }} />

    </AdminPage>
  );
}
