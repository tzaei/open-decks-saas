import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { knockoutBracket } from "@/lib/knockout-data";
import { roundThree } from "@/lib/round-three-data";
import { semiFinal } from "@/lib/semi-final-data";
import { FINAL_LABEL, finalRemix, quarterFinal, QF_LABEL, QF_PLACES, QF_PLAYOFF_LABEL, roundOf16, ROUND_OF_16 } from "@/lib/later-rounds-data";
import { requestNow } from "@/lib/request-now";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, Panel } from "../Chrome";
import { MatchSheet, type Competitor } from "./MatchSheet";
import { PointsSheet } from "./PointsSheet";
import { PublishAll } from "./PublishAll";
import { SurvivorSets, type SurvivorCandidate } from "./SurvivorSets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Knockouts", robots: { index: false } };

const NIGHT_LABEL: Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9, string> = {
  1: "Knockout Round One",
  2: "Knockout Round Two",
  3: "Knockout Round Three",
  4: "Knockout Round Four",
  5: "Knockout Semi-Final, Second Set",
  6: ROUND_OF_16,
  7: QF_PLAYOFF_LABEL,
  8: QF_LABEL,
  9: FINAL_LABEL,
};

/** One card on the sheet, whichever night's draw it came from. */
type SheetDj = { id: string; stageName: string; seed: number };
type SheetMatch = { number: number; top: SheetDj; bottom: SheetDj; movedBecause?: string };

/**
 * The knockout night, as the booth runs it.
 *
 * Match by match rather than name by name, because that is the unit the night
 * is made of: two competitors play back to back and one of them is announced.
 * The challenger sheet listed twenty people because twenty people were being
 * ranked against each other; here a manager needs both halves of a pair in
 * front of them at once.
 *
 * Open to any admin, like the scores sheet: whoever is at the booth is at the
 * booth, and locking this to one account means numbers go on paper first.
 */
export default async function KnockoutsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin");

  const supabase = createSupabaseAdminClient();
  const [params, bracket, three, semi, r16, qf, final, now, { data: events }] = await Promise.all([
    searchParams,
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
      // The October 21 play-off was folded into the points night: no tab.
      .in("label", Object.values(NIGHT_LABEL).filter((l) => l !== QF_PLAYOFF_LABEL))
      .order("starts_at"),
  ]);

  const nights = events ?? [];

  /*
   * Defaults to tonight rather than to the first night.
   *
   * Somebody opening this at the booth on the twenty-third should not have to
   * notice they are looking at the sixteenth.
   */
  const nearest = nights
    .slice()
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.starts_at as string) - now) -
        Math.abs(Date.parse(b.starts_at as string) - now),
    )[0];
  const wanted = typeof params.night === "string" ? params.night : null;
  /*
   * The second set's row sits three hours after the first on the same night,
   * so "nearest" would flip to it mid-way through the first set. Until the
   * first set's cut is live there is nothing on it, so stay on the first.
   */
  const nearestUseful =
    nearest?.label === NIGHT_LABEL[5] && !semi?.second
      ? (nights.find((n) => n.label === NIGHT_LABEL[4]) ?? nearest)
      : nearest;
  const event = nights.find((n) => n.id === wanted) ?? nearestUseful ?? null;

  /*
   * Round Three is drawn from the first two nights' published results rather
   * than stored with them, so its cards come from that draw. Byes are not on
   * the sheet: they are not playing tonight.
   */
  const isThree = event?.label === NIGHT_LABEL[3];
  const isSecond = event?.label === NIGHT_LABEL[5];
  const isSemi = event?.label === NIGHT_LABEL[4] || isSecond;
  const nightNumber = event?.label === NIGHT_LABEL[2] ? 2 : 1;
  const isR16 = event?.label === NIGHT_LABEL[6];
  // October 21: points, not matches.
  const isPlayoff = event?.label === NIGHT_LABEL[7];
  const isPoints = event?.label === NIGHT_LABEL[8];
  // October 28: the six, five judges, one winner.
  const isFinal = event?.label === NIGHT_LABEL[9];
  const pointsStage = isPlayoff ? qf?.playoff : isPoints ? qf?.points : isFinal ? final : null;
  // Five judges and no crowd mark, from October 7 on.
  const fiveJudges = isSemi || isR16;
  /*
   * Points nights have no matches. Without this they fell through to Round
   * One's draw, which put September's cards and the saves panel on top of
   * the October 21 sheet.
   */
  const matches: SheetMatch[] = isPlayoff || isPoints || isFinal
    ? []
    : isR16
    ? (r16?.matches ?? [])
    : isSecond
    ? (semi?.second?.matches ?? [])
    : event?.label === NIGHT_LABEL[4]
    ? (semi?.matches ?? [])
    : isThree
      ? (three?.matches ?? [])
      : (bracket.nights.find((n) => n.night === nightNumber)?.matches ?? []);
  const drawProblem = isFinal
    ? (final ? null : "The Final Remix can't be set up until the October 21 top six are published.")
    : isPlayoff || isPoints
    ? (qf?.problem ?? (pointsStage ? null : "The Quarter-Final can't be set up yet."))
    : isR16
    ? (r16?.problem ?? (r16 ? null : "The Round of 16 can't be drawn yet."))
    : isSecond
    ? semi?.second
      ? null
      : (semi?.problem ?? "The second set fills in once the first set's twelve winners, and any saves, are live on the site.")
    : isSemi
    ? (semi?.problem ?? (semi ? null : "The Semi-Final can't be drawn yet."))
    : isThree
      ? (three?.problem ?? null)
      : bracket.ready
        ? null
        : bracket.problem;

  const { data: rows, error } = event
    ? await supabase
        .from("round_scores")
        .select(
          "dj_id, judge_1, judge_2, judge_3, judge_4, judge_5, crowd, arrived_at, advanced, published_at, saved, saved_published_at",
        )
        .eq("event_id", event.id as string)
    : { data: [], error: null };

  const byDj = new Map((rows ?? []).map((r) => [r.dj_id as string, r]));

  /*
   * Survivor set candidates: everybody on this night who has not gone through.
   *
   * Losers and anybody not called yet, in match order, so a save can be
   * decided at the booth before the last match is even over.
   */
  const candidates: SurvivorCandidate[] = matches.flatMap((m) =>
    [m.top, m.bottom]
      .filter((s) => byDj.get(s.id)?.advanced !== true)
      .map((s) => {
        const r = byDj.get(s.id);
        return {
          djId: s.id,
          stageName: s.stageName,
          matchNumber: m.number,
          advanced: (r?.advanced as boolean | null) ?? null,
          saved: r?.saved === true,
          live: r?.saved === true && Boolean(r?.saved_published_at),
        };
      }),
  );
  const savedHere = candidates.filter((c) => c.saved);

  const competitor = (s: SheetDj): Competitor => {
    const r = byDj.get(s.id);
    return {
      djId: s.id,
      stageName: s.stageName,
      seed: s.seed,
      // Everybody in the second set was checked in for the first.
      here: isSecond || Boolean(r?.arrived_at),
      advanced: (r?.advanced as boolean | null) ?? null,
      live: Boolean(r?.published_at),
      score: r
        ? {
            judge_1: (r.judge_1 as number | null) ?? null,
            judge_2: (r.judge_2 as number | null) ?? null,
            judge_3: (r.judge_3 as number | null) ?? null,
            judge_4: (r.judge_4 as number | null) ?? null,
            judge_5: (r.judge_5 as number | null) ?? null,
            crowd: (r.crowd as number | null) ?? null,
          }
        : null,
    };
  };

  const called = matches.filter(
    (m) => byDj.get(m.top.id)?.advanced !== null && byDj.get(m.top.id)?.advanced !== undefined,
  ).length;
  const here = matches
    .flatMap((m) => [m.top, m.bottom])
    .filter((s) => byDj.get(s.id)?.arrived_at).length;

  /*
   * What the publish-all button is actually offering.
   *
   * A match counts as waiting when something has been entered for either side
   * and neither is on the site yet. Counting rows rather than matches would
   * promise to publish thirty-two things when there are sixteen results.
   */
  const entered = (id: string) => {
    const r = byDj.get(id);
    if (!r) return false;
    return (
      r.advanced !== null ||
      [r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5, r.crowd].some((n) => n !== null)
    );
  };
  const waiting = matches.filter(
    (m) =>
      (entered(m.top.id) || entered(m.bottom.id)) &&
      !byDj.get(m.top.id)?.published_at &&
      !byDj.get(m.bottom.id)?.published_at,
  ).length;
  const liveCount = matches.filter(
    (m) => byDj.get(m.top.id)?.published_at || byDj.get(m.bottom.id)?.published_at,
  ).length;

  return (
    <AdminPage
      title="Knockout matches"
      intro="Two competitors per card. Enter each of them as they come off, then press the name that goes through. Every row saves on its own, so two people can work the card at once."
    >
      {error && (
        <Panel>
          <p className="text-sm text-gold">
            {/advanced|schema cache/i.test(error.message)
              ? "The advancement column isn’t there yet. Run migration 0030 and this page fills in."
              : error.message}
          </p>
        </Panel>
      )}

      {drawProblem && (
        <Panel>
          <p className="text-sm text-gold">{drawProblem}</p>
        </Panel>
      )}

      {nights.length > 1 && (
        <Panel>
          <div className="flex flex-wrap gap-2">
            {nights.map((n) => (
              <Link
                key={n.id}
                href={`/admin/knockouts?night=${n.id}`}
                className={`rounded-full border px-4 py-2.5 text-sm font-medium ${
                  n.id === event?.id
                    ? "border-haze bg-haze/10 text-haze"
                    : "border-bone/20 text-bone-dim hover:border-bone/40"
                }`}
              >
                {n.label}
              </Link>
            ))}
            <Link
              href="/admin/knockouts/results"
              className="rounded-full border border-acid/40 px-4 py-2.5 text-sm text-acid hover:border-acid font-medium"
            >
              Results letters
            </Link>
          </div>
        </Panel>
      )}

      {event && matches.length > 0 && (
        <Panel
          title={event.label}
          hint={`${matches.length} matches · ${here} of ${matches.length * 2} here · ${called} called · ${liveCount} live`}
        >
          {savedHere.length > 0 && (
            <div className="mb-5 rounded-xl border border-gold/45 bg-gold/[0.06] px-4 py-3">
              <p className="text-sm font-semibold text-gold">
                Survivor sets ·{" "}
                {savedHere.map((s) => s.stageName).join(", ")}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-bone-dim">
                {savedHere.length === 1 ? "This one lost their match" : "These lost their matches"}{" "}
                ({savedHere.map((s) => `match ${s.matchNumber}`).join(", ")}) and{" "}
                {savedHere.length === 1 ? "goes" : "go"} through anyway. Leave those matches
                called exactly as they were played: the board shows the save beside the result,
                and marking a saved DJ as the winner would take it off their opponent.
              </p>
            </div>
          )}

          {/* At the top and again at the bottom: sixteen cards is a long
              scroll, and whichever end the night finishes at should have the
              button. */}
          <div className="mb-5">
            <PublishAll
              eventId={event.id as string}
              waiting={waiting}
              live={liveCount}
            />
          </div>

          <ol className="flex flex-col gap-3">
            {matches.map((m) => (
              <MatchSheet
                key={m.number}
                eventId={event.id as string}
                matchNumber={m.number}
                top={competitor(m.top)}
                bottom={competitor(m.bottom)}
                movedBecause={m.movedBecause}
                scoring={fiveJudges ? "five_judges" : "standard"}
              />
            ))}

          </ol>

          <div className="mt-5">
            <PublishAll
              eventId={event.id as string}
              waiting={waiting}
              live={liveCount}
            />
          </div>

          <p className="mt-6 border-t border-bone/10 pt-4 text-sm leading-relaxed text-bone-dim">
            Scores and results are private to this page until you publish them.
            Calling a match writes both sides at once: one goes through, the
            other is out, and pressing the winner again undoes it. Go live match
            by match as the night runs, or submit the lot at the end.
          </p>
        </Panel>
      )}

      {/* Below the matches, because a save is decided after them: it is a
          call about people who have already lost. */}
      {event && matches.length > 0 && (
        <Panel
          title={fiveJudges ? "Saves" : "Survivor sets"}
          hint={
            isR16
              ? "Tick the DJs the judges are saving: they go through to October 21 with the eight winners. Then publish the saves."
              : isSemi && !isSecond
              ? "Tick the DJs the judges are saving: they go through to October 14 with the twelve winners. Then publish the saves."
              : isSecond
                ? "Tick anybody the judges are putting through to the Final anyway. As many as you like."
                : "Tick anybody the judges are putting through anyway. As many as you like."
          }
        >
          <SurvivorSets eventId={event.id as string} candidates={candidates} />
        </Panel>
      )}

      {event && pointsStage && (
        <Panel
          title={
            isFinal
              ? "The Final Remix · one winner"
              : isPlayoff
                ? "The play-off · three DJs, one place"
                : "Points night · top six to the Final Remix"
          }
          hint={
            isFinal
              ? "Score all six, call the winner, then publish. Nothing shows on the site until you publish; then the front page names the winner."
              : isPlayoff
              ? "Score all three, call the winner, then publish. The winner appears on the points night tab."
              : "All thirteen on one list. Score everybody, call the top six, then publish. No saves."
          }
        >
          <div className="mb-5">
            <PublishAll
              eventId={pointsStage.eventId}
              waiting={pointsStage.field.filter((f) => {
                const r = byDj.get(f.id);
                return r && !r.published_at && (r.advanced !== null || [r.judge_1, r.judge_2, r.judge_3, r.judge_4, r.judge_5].some((n) => n !== null));
              }).length}
              live={pointsStage.field.filter((f) => byDj.get(f.id)?.published_at).length}
            />
          </div>
          <PointsSheet
            eventId={pointsStage.eventId}
            stage={isFinal ? "final" : isPlayoff ? "playoff" : "points"}
            places={isPlayoff || isFinal ? 1 : QF_PLACES}
            competitors={pointsStage.field.map((f) => ({
              ...competitor({ id: f.id, stageName: f.stageName, seed: f.seed }),
              // The play-off is part of the same night they checked in for, and
              // the final has no door check-in of its own.
              here: isPlayoff || isFinal || Boolean(byDj.get(f.id)?.arrived_at),
            }))}
          />
        </Panel>
      )}

      {event && matches.length === 0 && !pointsStage && !error && (
        <Panel>
          <p className="text-sm text-bone-dim">
            No matches on the bracket for {event.label} yet.
          </p>
        </Panel>
      )}
    </AdminPage>
  );
}
