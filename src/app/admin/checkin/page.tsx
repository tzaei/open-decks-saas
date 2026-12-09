import { redirect } from "next/navigation";
import Link from "next/link";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { challengerPlan } from "@/lib/challenger-data";
import { knockoutBracket } from "@/lib/knockout-data";
import { roundThree } from "@/lib/round-three-data";
import { semiFinal } from "@/lib/semi-final-data";
import { FINAL_LABEL, finalRemix, quarterFinal, QF_LABEL, roundOf16, ROUND_OF_16 } from "@/lib/later-rounds-data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { requestNow } from "@/lib/request-now";
import { AdminPage, Panel } from "../Chrome";
import { ArrivalList, type Arrival } from "./ArrivalList";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Who's here", robots: { index: false } };

/**
 * The door list, for a judged night.
 *
 * Separate from the scores page on purpose. They show the same twenty names,
 * but they are used by different people at different moments — one at the door
 * as competitors arrive, one at the booth as they come off — and putting both
 * on one screen means whoever is holding the phone is scrolling past the half
 * they do not need.
 *
 * Open to any admin, not just the superadmin: the person on the door is
 * whoever is on the door.
 */
export default async function CheckinPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin");

  const supabase = createSupabaseAdminClient();

  /*
   * Season 2's check-in is Check-in & draw (/admin/signups): the same tap on
   * the same entries, with the draw beside it. This page kept a second copy
   * of that list, so it now sends people there. Season 1's judged nights,
   * which checked in against the bracket, stay here behind ?season=1.
   */
  const sp = await searchParams;
  if (sp.season !== "1") redirect("/admin/signups");

  /*
   * Every judged night, not just the challenger ones.
   *
   * The door list is the same job whatever the round is called, and a manager
   * on the sixteenth should not find a page that only knows about September.
   */
  const [params, plan, bracket, three, semi, r16, qf, final, now, { data: events }] = await Promise.all([
    Promise.resolve(sp),
    challengerPlan(),
    knockoutBracket(),
    roundThree(),
    semiFinal(),
    roundOf16(),
    quarterFinal(),
    finalRemix(),
    requestNow(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .in("label", [
        "Challenger Week 1",
        "Challenger Week 2",
        "Knockout Round One",
        "Knockout Round Two",
        "Knockout Round Three",
        "Knockout Round Four",
        ROUND_OF_16,
        QF_LABEL,
        FINAL_LABEL,
      ])
      .order("starts_at"),
  ]);

  const nights = events ?? [];
  const wanted = typeof params.night === "string" ? params.night : null;

  /*
   * Defaults to tonight, not to the first night of the season.
   *
   * Somebody opening this at the door on the ninth should not have to notice
   * that they are looking at the second of September. The night whose date is
   * closest to now wins, which is right on both nights and right on the
   * afternoon before either.
   */
  const nearest = nights
    .slice()
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.starts_at as string) - now) -
        Math.abs(Date.parse(b.starts_at as string) - now),
    )[0];
  const night = nights.find((n) => n.id === wanted) ?? nearest ?? null;

  const { data: scores, error } = night
    ? await supabase
        .from("round_scores")
        .select("dj_id, arrived_at")
        .eq("event_id", night.id)
    : { data: [], error: null };

  const arrivedBy = new Map(
    (scores ?? []).map((s) => [s.dj_id as string, s.arrived_at as string | null]),
  );

  /*
   * Who is expected tonight, from whichever round this night belongs to.
   *
   * A challenger night's field comes from the group assignment; a knockout
   * night's comes from the bracket, which is thirty-odd people drawn from both
   * challenger nights and from the competitors who never played one.
   */
  const knockoutNight =
    night?.label === "Knockout Round One"
      ? 1
      : night?.label === "Knockout Round Two"
        ? 2
        : null;

  /*
   * Round Three's field is the draw, not a stored bracket night. The byes are
   * left off: they are not playing, and counting them would make the number
   * at the top say more people are in than can play.
   */
  const knockoutMatches =
    night?.label === ROUND_OF_16
      ? (r16?.matches ?? [])
      : night?.label === "Knockout Round Four"
      ? (semi?.matches ?? [])
      : night?.label === "Knockout Round Three"
      ? (three?.matches ?? [])
      : knockoutNight
        ? (bracket.nights.find((n) => n.night === knockoutNight)?.matches ?? [])
        : null;

  /*
   * October 21 has no matches: everybody through from October 14, plus the
   * three excused that night, all on the one points list.
   */
  const qfPeople = night?.label === QF_LABEL && qf ? [...(qf.points?.field ?? [])] : null;
  // October 28: the six the October 21 call put through.
  const finalPeople = night?.label === FINAL_LABEL && final ? [...final.field] : null;
  const people =
    finalPeople ?? qfPeople ?? knockoutMatches?.flatMap((m) => [m.top, m.bottom]) ?? null;

  const rows: Arrival[] = people
    ? people
        .sort((a, b) => a.stageName.localeCompare(b.stageName))
        .map((s) => ({
          djId: s.id,
          stageName: s.stageName,
          // The seed is what a manager on the door can match to the bracket
          // sheet in their other hand.
          weekLabel: finalPeople ? "Final Six" : `Seed ${s.seed}`,
          place: null,
          field: null,
          photoUrl: s.photoUrl ?? null,
          arrivedAt: arrivedBy.get(s.id) ?? null,
        }))
    : plan.assigned
        .filter(
          (a) => a.group === (night?.label === "Challenger Week 2" ? "night2" : "night1"),
        )
        .sort((a, b) => a.stageName.localeCompare(b.stageName))
        .map((a) => ({
          djId: a.id,
          stageName: a.stageName,
          weekLabel: a.weekLabel,
          place: a.place,
          field: a.field,
          photoUrl: a.photoUrl ?? null,
          arrivedAt: arrivedBy.get(a.id) ?? null,
        }));

  return (
    <AdminPage
      eyebrow="Season 1 archive"
      title="Who's here, Season 1"
      intro="Season 1's judged nights, checked in against the bracket. Kept as the record. For a Season 2 night, check people in on Check-in & draw."
      action={
        <Link
          href="/admin/signups"
          className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-5 text-sm text-bone hover:border-bone font-medium"
        >
          Check-in &amp; draw →
        </Link>
      }
    >
      {error && (
        <Panel>
          <p className="text-sm text-gold">
            {/arrived_at|schema cache/i.test(error.message)
              ? "The arrivals column isn’t there yet. Run migration 0025 and this page fills in."
              : error.message}
          </p>
        </Panel>
      )}

      {nights.length === 0 && !error && (
        <Panel>
          <p className="text-sm text-bone-dim">
            No judged nights on the calendar yet.
          </p>
        </Panel>
      )}

      {nights.length > 1 && (
        <Panel>
          <div className="flex flex-wrap gap-2">
            {nights.map((n) => (
              <Link
                key={n.id}
                href={`/admin/checkin?season=1&night=${n.id}`}
                className={`rounded-full border px-4 py-2.5 text-sm font-medium ${
                  n.id === night?.id
                    ? "border-haze bg-haze/10 text-haze"
                    : "border-bone/20 text-bone-dim hover:border-bone/40"
                }`}
              >
                {n.label}
              </Link>
            ))}
          </div>
        </Panel>
      )}

      {night && !error && rows.length > 0 && (
        <Panel title={night.label}>
          <ArrivalList eventId={night.id} rows={rows} />

          <p className="mt-6 border-t border-bone/10 pt-4 text-sm leading-relaxed text-bone-dim">
            This is who is in the building, and only staff see it. The crowd
            each competitor brings is counted separately, on{" "}
            <Link href="/admin/scores" className="text-gold hover:underline">
              the scores page
            </Link>
            .
          </p>
        </Panel>
      )}
    </AdminPage>
  );
}
