import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { judgeCount } from "@/lib/s2-challengers";
import { loadChallengerNights } from "@/lib/s2-challengers-data";
import { isSupabaseConfigured } from "@/lib/data";
import { requestNow } from "@/lib/request-now";
import {
  callCut,
  cutCalledSummary,
  cutRuleText,
  isOut,
  isPlaying,
  nightSteps,
  nightTotal,
  nightWithRound,
  rankNight,
  roundHasVoting,
  savesAllowed,
  savesHint,
  windowState,
  type RoundRules,
  type StepKey,
  type StepState,
} from "@/lib/rounds";
import {
  ROUNDS_OFF_MESSAGE,
  isMissingSchema,
  loadNight,
  nearestNight,
  nightsWithRounds,
  type NightSheet,
} from "@/lib/rounds-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { ActButton } from "../ActButton";
import { AdminPage, Panel, Pill } from "../Chrome";
import { BTN_PRIMARY } from "../ui";
import {
  addEveryone,
  addOne,
  clearTheCut,
  countVotes,
  publishNight,
  removeOne,
  setSave,
  unpublishNight,
} from "./actions";
import { ChallengerNightRun, type ChallengerEvent } from "./ChallengerNightRun";
import { ArrivalRow } from "./ArrivalRow";
import { CutForm } from "./CutForm";
import { NightPicker } from "./NightPicker";
import { ScoreInput } from "./ScoreInput";

export const dynamic = "force-dynamic";
export const metadata = { title: "Run the night", robots: { index: false } };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** "Wed Nov 11", for the night picker: short enough for a phone. */
const day = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");

/**
 * One line per night in the picker: "Wed Nov 11 · Round 2 (Semis)". The night
 * and its round are named once between them (nightWithRound), so a renamed
 * round never nests: "Round 2 (Round 2 (Semis))" did.
 */
function pickerLabel(n: { startsAt: string; label: string; round: { name: string }; resultsPublishedAt: string | null }) {
  return `${day(n.startsAt)} · ${nightWithRound(n.label, n.round.name)}${n.resultsPublishedAt ? " · published" : ""}`;
}

/**
 * Run the night: line-up, check in, score, rank and cut, saves, publish.
 *
 * Phone-first, one column. Each step opens once the one before is done, and
 * nothing public changes until Publish. Finished steps fold up, so the step
 * you're on is near the top. The night's voting window is set on the Voting
 * page, with every other voting time of the season; this page shows it.
 */
export default async function RunTheNightPage({
  searchParams,
}: {
  searchParams: Promise<{ night?: string }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser();
  if (!user) redirect("/admin/sign-in");
  const params = await searchParams;
  const nowMs = await requestNow();

  // Nights run here: Quarter & Semi Finals and The Final Remix (a scored
  // round on the Calendar), and Knockout nights (battles, no round).
  const [list, challengerNights] = await Promise.all([
    nightsWithRounds(CURRENT_SEASON),
    loadChallengerNights(CURRENT_SEASON),
  ]);
  type PickNight = { id: string; label: string; startsAt: string; resultsPublishedAt: string | null; picker: string; battles: boolean };
  const nights: PickNight[] = [
    ...(list.ready
      ? list.nights.map((n) => ({
          id: n.id,
          label: n.label,
          startsAt: n.startsAt,
          resultsPublishedAt: n.resultsPublishedAt,
          picker: pickerLabel(n),
          battles: false,
        }))
      : []),
    ...challengerNights.map((n) => ({
      id: n.id,
      label: n.label,
      startsAt: n.startsAt,
      resultsPublishedAt: n.published ? n.startsAt : null,
      picker: `${day(n.startsAt)} · ${n.label}${n.published ? " · published" : ""}`,
      battles: true,
    })),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  if (!list.ready && nights.length === 0) {
    return (
      <Shell>
        <Panel title="Rounds aren't switched on yet">
          <p className="text-sm leading-relaxed text-bone-dim">{ROUNDS_OFF_MESSAGE}</p>
        </Panel>
      </Shell>
    );
  }
  if (nights.length === 0) {
    return (
      <Shell>
        <Panel title="No nights to run yet">
          <p className="text-sm leading-relaxed text-bone-dim">
            Knockout nights, the Quarter Finals, the Semi Finals and The Final Remix are run from here. Add them on the{" "}
            <Link href="/admin/events" className="text-haze underline">
              Calendar
            </Link>{" "}
            and set them up in{" "}
            <Link href="/admin/season" className="text-haze underline">
              Season setup
            </Link>
            . Open Decks nights are run from Check-in &amp; draw.
          </p>
        </Panel>
      </Shell>
    );
  }

  const chosen = nights.find((n) => n.id === params.night) ?? nearestNight(nights, nowMs) ?? nights[0]!;
  let sheet: NightSheet | null = null;
  let loadError: string | null = null;
  if (!chosen.battles) {
    try {
      sheet = await loadNight(chosen.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      loadError = isMissingSchema({ message }) ? ROUNDS_OFF_MESSAGE : message;
    }
  }
  // The real publish time of a Knockout night, for its header, and how many
  // judges score it (3 when unset, or before migration 0056).
  let challengerEvent: ChallengerEvent | null = null;
  if (chosen.battles) {
    const supabase = createSupabaseAdminClient();
    let read = await supabase
      .from("events")
      .select("results_published_at, knockout_judges")
      .eq("id", chosen.id)
      .maybeSingle();
    if (read.error && isMissingSchema(read.error)) {
      read = await supabase.from("events").select("results_published_at").eq("id", chosen.id).maybeSingle();
    }
    const row = (read.data ?? null) as { results_published_at?: string | null; knockout_judges?: number | null } | null;
    challengerEvent = {
      id: chosen.id,
      label: chosen.label,
      startsAt: chosen.startsAt,
      resultsPublishedAt: row?.results_published_at ?? null,
      judges: judgeCount(row?.knockout_judges),
    };
  }

  return (
    <Shell>
      {nights.length > 1 && <NightPicker nights={nights.map((n) => ({ id: n.id, label: n.picker }))} chosen={chosen.id} />}

      {loadError && (
        <Panel title="Can't read this night">
          <p className="text-sm text-bone-dim">{loadError}</p>
        </Panel>
      )}
      {challengerEvent ? <ChallengerNightRun event={challengerEvent} /> : sheet && <Night sheet={sheet} nowMs={nowMs} />}
    </Shell>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The round's rules in plain words, for the top of the night: "3 judges, each
 * scores out of 10 · fan votes add up to 10 points · top 12 go through · up to
 * 3 saves". The night's name is already above it, so the round's isn't repeated.
 */
function plainRound(r: RoundRules): string {
  if (r.kind === "draw") return "Names drawn from the hat, no scoring.";
  const parts: string[] = [];
  const judges = r.judges ?? 0;
  parts.push(`${plural(judges, "judge")}, ${judges === 1 ? "scoring" : "each scores"} out of ${r.judgeMax ?? 0}`);
  if (r.crowdMax > 0) parts.push(`the crowd scores out of ${r.crowdMax}`);
  parts.push(r.votePointsMax > 0 ? `fan votes add up to ${r.votePointsMax} points` : "judges only, no fan votes");
  if (r.advanceMode === "min_score") {
    parts.push(`${r.minScore ?? 0} or more ${r.kind === "final" ? "wins" : "goes through"}`);
  } else if (r.kind === "final" && (r.advanceCount ?? 1) === 1) {
    parts.push("highest score wins");
  } else {
    parts.push(`top ${r.advanceCount ?? 0} ${r.kind === "final" ? "win" : "go through"}`);
  }
  const saves = savesAllowed(r);
  parts.push(saves > 0 ? `judges can bring back up to ${saves}` : "no saves");
  return parts.join(" · ");
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <AdminPage
      title="Run the night"
      intro="Top to bottom. Nothing goes public until you publish."
    >
      {children}
    </AdminPage>
  );
}

async function Night({ sheet, nowMs }: { sheet: NightSheet; nowMs: number }) {
  const { event, round, rows } = sheet;
  const isPublished = Boolean(event.resultsPublishedAt);
  const cutIsCalled = rows.some((r) => r.advanced !== null);
  const frozen = isPublished || cutIsCalled;
  const f = { event_id: event.id };
  const playing = rows.filter(isPlaying);

  // DJs still in this season who aren't on tonight's line-up.
  const { data: board } = await createSupabaseAdminClient()
    .from("djs")
    .select("id, stage_name")
    .eq("season", CURRENT_SEASON)
    .eq("status", "active")
    .order("stage_name");
  const onLineup = new Set(rows.map((r) => r.djId));
  const missing = (board ?? []).filter((d) => !onLineup.has(d.id as string));
  const strangers = rows.filter((r) => r.djSeason !== CURRENT_SEASON);

  const steps = nightSteps(rows, round, isPublished, missing.length);
  const step = (k: StepKey) => steps.find((s) => s.key === k);
  const num = (k: StepKey) => steps.findIndex((s) => s.key === k) + 1;
  // The step to work on: the first open one that isn't done.
  const current = steps.find((s) => s.open && !s.done)?.key ?? null;
  const hasSaves = savesAllowed(round) > 0;

  // This night's voting window, as set on the Voting page. Count votes counts
  // the votes cast inside it; the line-up's DJs should carry the same window
  // on the public site. A judges-only round (every one after the draw nights)
  // has none of this: no window, no Count votes, ranked on judges (+ crowd).
  const votesCount = roundHasVoting(round);
  const windowSaved = Boolean(event.voteOpensAt && event.voteClosesAt);
  const sameInstant = (a: string | null, b: string | null) => Boolean(a && b && Date.parse(a) === Date.parse(b));
  const offWindow = windowSaved
    ? rows.filter(
        (r) =>
          r.status === "active" &&
          (!sameInstant(r.votingOpensAt, event.voteOpensAt) || !sameInstant(r.votingClosesAt, event.voteClosesAt)),
      )
    : [];
  const state = windowState(event.voteOpensAt, event.voteClosesAt, nowMs);
  const votingHref = `/admin/voting#night-${event.id}`;

  const ranked = rankNight(rows, round);
  const cutPreview = callCut(rows, round);
  const savesUsed = rows.filter((r) => r.saved).length;
  const savesMax = savesAllowed(round);
  const below = rows.filter((r) => r.advanced === false && isPlaying(r));
  const through = rows.filter((r) => r.advanced === true || r.saved);
  const out = rows.filter(isOut);

  return (
    <>
      <div className="rounded-xl border border-haze/30 bg-haze/[0.06] px-4 py-3">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-bone">{event.label}</span>
          <span className="text-sm text-bone-dim">{when(event.startsAt)}</span>
          <Pill tone={isPublished ? "acid" : "dim"}>
            {isPublished ? `Results public since ${when(event.resultsPublishedAt!)}` : "Results not public yet"}
          </Pill>
        </p>
        <p className="mt-1 text-sm leading-snug text-bone-dim">{plainRound(round)}</p>
        {votesCount && (
          <p className={`mt-1 text-sm leading-snug ${windowSaved && offWindow.length === 0 ? "text-bone-dim" : "text-gold"}`}>
            {windowSaved
              ? `Votes count ${when(event.voteOpensAt!)} to ${when(event.voteClosesAt!)} (${
                  state === "open" ? "open now" : state === "upcoming" ? "not open yet" : "closed"
                }).`
              : "No voting window yet."}
            {offWindow.length > 0 &&
              ` ${offWindow.length} DJ${offWindow.length === 1 ? " on the line-up has" : "s on the line-up have"} a different window on the public site.`}{" "}
            <Link href={votingHref} className="inline-flex min-h-11 items-center text-haze underline underline-offset-2">
              {windowSaved && offWindow.length === 0 ? "Change" : "Set it in Voting"}
            </Link>
          </p>
        )}
      </div>

      {strangers.length > 0 && (
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-sm text-gold">
          Not Season {CURRENT_SEASON} DJs on this line-up: {strangers.map((r) => r.stageName).join(", ")}. Remove
          them (step 1) before anything else can be done on this night.
        </p>
      )}

      {/* The steps, one checklist. Locked ones are one dim line; done ones fold. */}
      <div className="divide-y divide-bone/10 overflow-hidden rounded-xl border border-bone/12 bg-panel">
      {/* 1. Line-up */}
      <Step
        s={step("lineup")!}
        n={num("lineup")}
        current={current === "lineup" || Boolean(step("lineup")!.todo)}
        hint="Everyone still in the competition."
      >
        {missing.length > 0 && (
          <div className="mb-3 rounded-lg border border-gold/40 bg-gold/[0.06] p-3">
            <p className="text-[0.9375rem] text-bone">
              {rows.length === 0
                ? `Nobody on the line-up yet. ${missing.length} DJ${missing.length === 1 ? " is" : "s are"} still in:`
                : `Still in, but not on tonight's line-up (${missing.length}):`}
            </p>
            {frozen ? (
              <p className="mt-2 text-sm text-bone-dim">
                {missing.map((d) => d.stage_name as string).join(", ")}.{" "}
                {isPublished ? "This night is published." : "Clear the call (step 4) to add them."}
              </p>
            ) : (
              <>
                {missing.length > 1 && (
                  <div className="mt-2">
                    <ActButton action={addEveryone} fields={f} label={`Add all ${missing.length}`} tone="primary" />
                  </div>
                )}
                <ul className="mt-2 divide-y divide-bone/10">
                  {missing.map((d) => (
                    <li key={d.id as string} className="flex items-center justify-between gap-3 py-1">
                      <span className="min-w-0 break-words text-bone">{d.stage_name as string}</span>
                      <ActButton
                        action={addOne}
                        fields={{ ...f, dj_id: d.id as string }}
                        label="Add"
                        tone={missing.length > 1 ? "plain" : "primary"}
                        small
                      />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-sm leading-snug text-bone-dim">
                  Everyone still in goes on the line-up. If someone doesn&apos;t turn up, tap No-show in step 2.
                </p>
              </>
            )}
          </div>
        )}
        {rows.length > 0 && (
          <ul className="divide-y divide-bone/10 rounded-lg border border-bone/10">
            {rows.map((r) => (
              <li key={r.djId} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1">
                <span className="min-w-0 break-words text-bone">{r.stageName}</span>
                {!frozen && (
                  <ActButton
                    action={removeOne}
                    fields={{ ...f, dj_id: r.djId }}
                    label="Remove"
                    small
                    confirm={`Take ${r.stageName} off tonight's line-up?`}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Step>

      {/* 2. Check in */}
      <Step
        s={step("checkin")!}
        n={num("checkin")}
        current={current === "checkin"}
        hint="Tap Here as each DJ arrives. No-shows are out when you publish."
      >
        <ul className="divide-y divide-bone/10 rounded-lg border border-bone/10">
          {rows.map((r) => (
            <ArrivalRow
              key={r.djId}
              eventId={event.id}
              djId={r.djId}
              stageName={r.stageName}
              arrived={Boolean(r.arrived)}
              noShow={Boolean(r.noShow)}
              frozen={frozen}
            />
          ))}
        </ul>
      </Step>

      {/* 3. Score */}
      <Step
        s={step("score")!}
        n={num("score")}
        current={current === "score"}
        hint={`Each judge scores out of ${round.judgeMax}${
          round.crowdMax > 0 ? `, the crowd out of ${round.crowdMax}` : ""
        }. A box saves when you leave it.`}
      >
        {frozen && (
          <p className="mb-2 text-sm text-bone-dim">Locked while the cut is called. Clear the call to change a score.</p>
        )}
        <div className="flex flex-col gap-2">
          {playing.map((r) => {
            const total = nightTotal({ ...r, votePoints: 0 }, { ...round, votePointsMax: 0 });
            return (
              <div key={r.djId} className="rounded-lg border border-bone/12 bg-basement/40 p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-bone">{r.stageName}</p>
                  <p className="text-sm text-bone-dim">
                    {total === null ? "Not scored yet" : `Judges${round.crowdMax > 0 ? " + crowd" : ""}: ${total}`}
                  </p>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {Array.from({ length: round.judges ?? 0 }, (_, i) => (
                    <ScoreInput
                      key={`${r.djId}:judge_${i + 1}`}
                      eventId={event.id}
                      djId={r.djId}
                      field={`judge_${i + 1}`}
                      label={`Judge ${i + 1}`}
                      max={round.judgeMax ?? 0}
                      initial={r.judges[i] ?? null}
                      disabled={frozen}
                    />
                  ))}
                  {round.crowdMax > 0 && (
                    <ScoreInput
                      key={`${r.djId}:crowd`}
                      eventId={event.id}
                      djId={r.djId}
                      field="crowd"
                      label="Crowd"
                      max={round.crowdMax}
                      initial={r.crowd}
                      disabled={frozen}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Step>

      {/* 4. Rank & cut. Once the cut is called, the saved call is said in
          green at the top (read from the rows, so it survives the form being
          swapped for "Clear the call" and any reload), even while folded. */}
      <Step
        s={step("cut")!}
        n={num("cut")}
        current={current === "cut"}
        hint={cutRuleText(round)}
        note={cutCalledSummary(rows, round)}
      >
        {votesCount && !frozen && (
          <div className="mb-3">
            <ActButton action={countVotes} fields={f} label="Count votes" pendingLabel="Counting…" tone="primary" />
            <p className="mt-1 text-sm leading-snug text-bone-dim">
              {windowSaved ? "" : "Set this night's voting window in Voting first. "}
              Top vote-getter gets {round.votePointsMax} points, the rest a share. Press again to recount.
            </p>
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border border-bone/10">
          <table className="w-full text-sm">
            <thead className="bg-panel-2 text-sm text-bone-dim font-medium">
              <tr>
                <th className="px-2 py-2 text-left">#</th>
                <th className="px-2 py-2 text-left">DJ</th>
                {votesCount && <th className="px-2 py-2 text-right">Votes</th>}
                {votesCount && <th className="px-2 py-2 text-right">Pts</th>}
                <th className="px-2 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr
                  key={r.djId}
                  className={`border-t ${
                    round.advanceMode !== "min_score" && i === (round.advanceCount ?? 0)
                      ? "border-t-2 border-gold"
                      : "border-bone/10"
                  }`}
                >
                  <td className="px-2 py-2 text-bone-dim">
                    {r.rank ?? "–"}
                    {r.rank !== null && ranked.some((o) => o !== r && o.rank === r.rank) ? "=" : ""}
                  </td>
                  {/* Through / Saved / Below sit under the name, not in a
                      column of their own that a phone has to scroll to. */}
                  <td className="px-2 py-2 text-bone">
                    <span className="block break-words">{r.stageName}</span>
                    {r.advanced === true ? (
                      <span className="block text-sm font-semibold text-acid">Through</span>
                    ) : r.saved ? (
                      <span className="block text-sm font-semibold text-haze">Saved</span>
                    ) : r.advanced === false ? (
                      <span className="block text-sm font-semibold text-gold">Below the line</span>
                    ) : null}
                  </td>
                  {votesCount && <td className="px-2 py-2 text-right text-bone-dim">{r.votes ?? "–"}</td>}
                  {votesCount && (
                    <td className="px-2 py-2 text-right text-bone-dim">
                      {r.votePoints === null ? "–" : Math.round(r.votePoints * 10) / 10}
                    </td>
                  )}
                  <td className="px-2 py-2 text-right font-bold text-bone">{r.total ?? "–"}</td>
                </tr>
              ))}
              {rows
                .filter((r) => r.noShow)
                .map((r) => (
                  <tr key={r.djId} className="border-t border-bone/10 text-bone-dim">
                    <td className="px-2 py-2">–</td>
                    <td className="px-2 py-2">
                      <span className="block break-words">{r.stageName}</span>
                      <span className="block text-sm font-semibold text-gold">No-show</span>
                    </td>
                    {votesCount && <td />}
                    {votesCount && <td />}
                    <td />
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {round.advanceMode !== "min_score" && ranked.length > (round.advanceCount ?? 0) && (
          <p className="mt-1.5 text-sm text-bone-dim">The gold line is the cut.</p>
        )}
        <div className="mt-3 flex flex-col gap-3">
          {!cutIsCalled && cutPreview.problem && (
            <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-sm text-gold">
              {cutPreview.tie ? cutPreview.problem : `Can't call the cut yet: ${cutPreview.problem}`}
            </p>
          )}
          {!cutIsCalled && !isPublished && <CutForm eventId={event.id} tie={cutPreview.tie} />}
          {cutIsCalled && !isPublished && (
            <ActButton
              action={clearTheCut}
              fields={f}
              label="Clear the call"
              confirm={hasSaves ? "Clear the call? This also undoes any saves." : "Clear the call?"}
            />
          )}
        </div>
      </Step>

      {/* 5. Saves: not shown at all on a round without them (a final). */}
      {hasSaves && (
        <Step s={step("saves")!} n={num("saves")} current={current === "saves"} hint={savesHint(round) ?? ""}>
          <p className="mb-2 text-sm font-semibold text-haze">{`${savesUsed} of ${savesMax} saves used`}</p>
          {below.length === 0 ? (
            <p className="text-sm text-bone-dim">Nobody who played is below the line.</p>
          ) : (
            <ul className="divide-y divide-bone/10 rounded-lg border border-bone/10">
              {below.map((r) => (
                <li key={r.djId} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1">
                  <span className="text-bone">
                    {r.stageName}
                    {r.saved && <span className="ml-2 text-sm font-semibold text-haze">Saved</span>}
                  </span>
                  {!isPublished &&
                    (r.saved ? (
                      <ActButton action={setSave} fields={{ ...f, dj_id: r.djId, on: "false" }} label="Undo save" small />
                    ) : (
                      savesMax > savesUsed && (
                        <ActButton action={setSave} fields={{ ...f, dj_id: r.djId, on: "true" }} label="Save" tone="primary" small />
                      )
                    ))}
                </li>
              ))}
            </ul>
          )}
        </Step>
      )}

      {/* 6. Publish */}
      <Step
        s={step("publish")!}
        n={num("publish")}
        current={current === "publish" || isPublished}
        hint="Check both lists, then publish. Out DJs come off the board; Unpublish undoes it."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-acid/30 p-3">
            <p className="text-sm text-acid font-medium">
              {round.kind === "final" ? "Winner" : "Through"} · {through.length}
            </p>
            <ul className="mt-2 text-sm text-bone">
              {through.map((r) => (
                <li key={r.djId}>{r.stageName}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border border-gold/30 p-3">
            <p className="text-sm text-gold font-medium">Out · {out.length}</p>
            <ul className="mt-2 text-sm text-bone">
              {out.map((r) => (
                <li key={r.djId}>
                  {r.stageName}
                  {r.noShow ? " (no-show)" : ""}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-3">
          {!isPublished ? (
            <ActButton
              action={publishNight}
              fields={f}
              label="Publish results"
              pendingLabel="Publishing…"
              tone="primary"
              confirm={`Publish ${event.label}? ${out.length} DJ${out.length === 1 ? " is" : "s are"} marked out and the results go public.`}
            />
          ) : (
            <>
              <Link href="/admin/email" className={`${BTN_PRIMARY} self-start`}>
                Email the results →
              </Link>
              <p className="text-sm text-bone-dim">
                In Email, pick “Through on {event.label}” or “Out on {event.label}”.
              </p>
              <div className="mt-1 border-t border-bone/10 pt-3">
              <ActButton
                action={unpublishNight}
                fields={f}
                label="Unpublish"
                tone="danger"
                confirm="Unpublish? Results go private again and every DJ marked out goes back to how they were."
              />
              </div>
            </>
          )}
        </div>
      </Step>
      </div>
    </>
  );
}

/**
 * One step. Locked steps show only why; finished steps fold up (tap to look
 * again), so the page is about as long as the step you're on.
 */
function Step({
  s,
  n,
  hint,
  current,
  note,
  children,
}: {
  s: StepState;
  n: number;
  hint: string;
  current: boolean;
  /** A saved outcome to keep in view at the top of the step, open or folded. */
  note?: string | null;
  children: React.ReactNode;
}) {
  // Plain status words, not button-like ones: "Check" read as something to tap.
  const chip = s.done ? "Done" : s.todo ? "Needs a look" : s.open ? "Do this now" : "Not yet";
  const chipTone = s.done
    ? "bg-acid/15 text-acid"
    : s.todo
      ? "bg-gold/15 text-gold"
      : s.open
        ? "bg-haze/20 text-haze"
        : "bg-bone/10 text-bone-dim";
  const badge = (
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
        s.done ? "bg-acid text-basement" : s.open ? "bg-haze/20 text-haze" : "bg-bone/10 text-bone-dim"
      }`}
    >
      {s.done ? "✓" : n}
    </span>
  );
  const chipEl = (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-medium leading-5 ${chipTone}`}>{chip}</span>
  );

  if (!s.open) {
    return (
      <section id={s.key} className="flex min-h-14 scroll-mt-24 items-start gap-3 px-4 py-3 opacity-70">
        {badge}
        <div className="min-w-0 flex-1">
          <h2 className="text-base text-bone">
            {n}. {s.label}
          </h2>
          <p className="text-sm leading-snug text-bone-dim">{s.why}</p>
        </div>
        {chipEl}
      </section>
    );
  }

  return (
    <section id={s.key} className="scroll-mt-24">
      <details open={current || !s.done} className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 px-4 py-3 hover:bg-bone/[0.03] [&::-webkit-details-marker]:hidden">
          {badge}
          <div className="min-w-0 flex-1">
            <h2 className="text-base text-bone">
              {n}. {s.label}
            </h2>
            <p className="text-sm leading-snug text-bone-dim">
              {s.todo ?? hint}
              {s.done && !current && <span className="group-open:hidden"> · Tap to look again</span>}
            </p>
            {note && (
              <p role="status" className="mt-1 text-sm font-semibold leading-snug text-acid">
                {note}
              </p>
            )}
          </div>
          {chipEl}
        </summary>
        <div className="px-4 pb-4">{children}</div>
      </details>
    </section>
  );
}
