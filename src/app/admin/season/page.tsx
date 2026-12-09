import { redirect } from "next/navigation";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { KnockoutChangesPanel } from "../KnockoutChangesPanel";
import { isSupabaseConfigured } from "@/lib/data";
import Link from "next/link";

import { ROUND_KIND_LABEL, STANDARD_FORMAT, cutCountWarning, type Round } from "@/lib/rounds";
import { listRounds, roundsWithScores } from "@/lib/rounds-data";
import { requestNow } from "@/lib/request-now";
import { battleWinners } from "@/lib/s2-challengers";
import { loadAdminChallengers, loadDrawResults } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { ActButton } from "../ActButton";
import { AdminPage, Panel, Pill } from "../Chrome";
import { HINT } from "../ui";
import { deleteRound, moveRound, startStandardFormat } from "./actions";
import { addFinalRemix, addKnockoutRound, setFinalists, setGoThrough } from "./challenger-actions";
import { ChallengerNights, challengerStatus } from "./ChallengerNights";
import { CountForm } from "./CountForm";
import { RoundForm } from "./RoundForm";
import { roundInWords } from "./round-words";

export const dynamic = "force-dynamic";
export const metadata = { title: "Season setup", robots: { index: false } };

const day = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    .replace(",", "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Season setup.
 *
 * Season 2 runs in four stages, and the page reads in that order: first an
 * overview ("How Season 2 runs") with each stage's status and the one thing
 * it needs, then a section per stage that needs setting up:
 *
 *   1. Open Decks nights: nothing to set here (Calendar and Voting).
 *   2. Knockouts: lock the battles, put them on nights, confirm.
 *   3. Quarter & Semi Finals: the scored rounds and how many go through each.
 *   4. The Final Remix: how many play it.
 *
 * The detailed judging rules (judges, scores out of, saves) are folded away
 * at the bottom: set once, rarely touched.
 */
export default async function SeasonSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser();
  if (!user) redirect("/admin/sign-in");
  const canEdit = Boolean(await getSuperadminUser());
  const params = await searchParams;
  const picks = (Array.isArray(params.order) ? params.order : params.order ? [params.order] : []).map(String);
  const nowMs = await requestNow();

  const [list, challengers, draws] = await Promise.all([
    listRounds(CURRENT_SEASON),
    loadAdminChallengers(CURRENT_SEASON),
    loadDrawResults(CURRENT_SEASON, nowMs),
  ]);

  // Which nights use each round, so nobody deletes one in use, and which
  // rounds have scores, so their rules show as locked.
  const nightsByRound = new Map<string, { id: string; label: string; startsAt: string }[]>();
  const lineupByNight = new Map<string, number>();
  let locked = new Set<string>();
  let stillIn = 0;
  if (list.ready && list.rounds.length > 0) {
    const ids = list.rounds.map((r) => r.id);
    try {
      locked = await roundsWithScores(ids);
    } catch {
      // Shown unlocked; saving still asks the database, which refuses.
    }
    const supabase = createSupabaseAdminClient();
    const [{ data }, { count }] = await Promise.all([
      supabase
        .from("events")
        .select("id, label, round_id, starts_at, status")
        .eq("season", CURRENT_SEASON)
        .in("round_id", ids)
        .order("starts_at"),
      supabase
        .from("djs")
        .select("id", { count: "exact", head: true })
        .eq("season", CURRENT_SEASON)
        .eq("status", "active"),
    ]);
    stillIn = count ?? 0;
    for (const e of data ?? []) {
      if (e.status === "cancelled") continue;
      const k = e.round_id as string;
      nightsByRound.set(k, [
        ...(nightsByRound.get(k) ?? []),
        { id: e.id as string, label: e.label as string, startsAt: e.starts_at as string },
      ]);
    }
    const nightIds = (data ?? []).map((e) => e.id as string);
    if (nightIds.length) {
      const { data: lineups } = await supabase.from("round_scores").select("event_id").in("event_id", nightIds);
      for (const r of lineups ?? []) {
        const k = r.event_id as string;
        lineupByNight.set(k, (lineupByNight.get(k) ?? 0) + 1);
      }
    }
  }

  // Who is through from the Knockouts so far (published winners; a legacy bye too).
  const field =
    challengers.ready && challengers.record?.lockedAt ? battleWinners(challengers.battles) : null;

  /**
   * How many DJs would be in a round, for the "top N can't cut anybody"
   * warning: its night's line-up once there is one; before that, the
   * Knockout night winners for the first Quarter / Semi Final round, and the round
   * before's "top N" for later ones (saves can add a few more).
   */
  function djsIn(r: Round, i: number, rounds: Round[]): { n: number; from: string } | null {
    const night = nightsByRound.get(r.id)?.[0];
    const lineup = night ? (lineupByNight.get(night.id) ?? 0) : 0;
    if (lineup > 0) return { n: lineup, from: "on its line-up" };
    const before = rounds.slice(0, i).filter((x) => x.kind !== "draw");
    if (before.length === 0) {
      if (field) return { n: field.through.length + field.waiting, from: "battles' winners, once every Knockout night is published" };
      return stillIn > 0 ? { n: Math.ceil(stillIn / 2), from: "Knockout night winners, roughly, from who's still in today" } : null;
    }
    const prev = before.at(-1)!;
    return prev.advanceMode === "top_n" && prev.advanceCount ? { n: prev.advanceCount, from: `through from ${prev.name}` } : null;
  }

  const knockouts = list.ready ? list.rounds.filter((r) => r.kind === "scored") : [];
  const final = list.ready ? (list.rounds.find((r) => r.kind === "final") ?? null) : null;
  const finalists = knockouts.at(-1)?.advanceMode === "top_n" ? (knockouts.at(-1)?.advanceCount ?? null) : null;

  // ------------------------------------------------- the overview
  const voting = draws.ready ? draws.nights.filter((n) => n.open && Date.parse(n.startsAt) <= nowMs) : [];
  const toCome = draws.ready ? draws.nights.filter((n) => Date.parse(n.startsAt) > nowMs) : [];
  const openDecks = !draws.ready
    ? { pill: "Can't read", tone: "dim" as const, line: draws.error }
    : draws.nights.length === 0
      ? { pill: "None yet", tone: "gold" as const, line: "No Open Decks nights on the Calendar yet." }
      : voting.length
        ? {
            pill: "Voting",
            tone: "haze" as const,
            line: `${plural(draws.nights.length, "night")}. Voting open for ${voting.map((n) => `${n.label}${n.closesAt ? ` until ${day(n.closesAt)}` : ""}`).join(", ")}.`,
          }
        : toCome.length
          ? { pill: "On", tone: "haze" as const, line: `${plural(draws.nights.length, "night")}; next is ${toCome[0]!.label}, ${day(toCome[0]!.startsAt)}.` }
          : { pill: "Done", tone: "acid" as const, line: `${plural(draws.nights.length, "night")}, all voting closed.` };
  const challenger = challengerStatus(challengers, draws);
  const knockoutLine = knockouts.length
    ? `${plural(knockouts.length, "round")}: ${knockouts.map((r) => (r.advanceMode === "top_n" ? `top ${r.advanceCount ?? 0}` : `${r.minScore ?? 0}+`)).join(", then ")} go through.`
    : "Not set up yet.";
  const finalLine = final
    ? `${finalists ? `${finalists} DJs play it` : "The finalists"} · the judges crown one winner${nightsByRound.get(final.id)?.[0] ? ` · ${day(nightsByRound.get(final.id)![0]!.startsAt)}` : " · no night yet"}.`
    : "Not set up yet.";

  const steps = [
    { n: 1, title: "Open Decks nights", ...openDecks, href: "/admin/events", cta: "Calendar" },
    { n: 2, title: "Knockouts", ...challenger, href: "#challenger-nights", cta: "Set up ↓" },
    { n: 3, title: "Quarter & Semi Finals", pill: knockouts.length ? "Set" : "To set up", tone: knockouts.length ? ("acid" as const) : ("gold" as const), line: knockoutLine, href: "#knockouts", cta: "How many go through ↓" },
    { n: 4, title: "The Final Remix", pill: final ? "Set" : "To set up", tone: final ? ("acid" as const) : ("gold" as const), line: finalLine, href: "#final-remix", cta: "Finalists ↓" },
  ];

  return (
    <AdminPage title="Season setup" intro={`How Season ${CURRENT_SEASON} runs, from the first draw to the winner.`}>
      <Panel title={`How Season ${CURRENT_SEASON} runs`} padded={false}>
        <ol className="divide-y divide-bone/10">
          {steps.map((st) => (
            <li key={st.n} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
              <span className="mt-0.5 w-5 shrink-0 text-base font-semibold text-bone-dim">{st.n}</span>
              <span className="min-w-0 flex-1 basis-52">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-bone">{st.title}</span>
                  <Pill tone={st.tone}>{st.pill}</Pill>
                </span>
                <span className="mt-0.5 block text-[0.9375rem] leading-snug text-bone-dim">{st.line}</span>
              </span>
              <Link
                href={st.href}
                className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone hover:border-bone"
              >
                {st.cta}
              </Link>
            </li>
          ))}
        </ol>
        <p className={`border-t border-bone/10 px-4 py-3 sm:px-5 ${HINT}`}>
          Fans vote only on the Open Decks nights. From the Knockouts on, the judges decide.
        </p>
      </Panel>

      {!canEdit && (
        <p className="text-[0.9375rem] text-bone-dim">Read only: changing the format needs the owner account.</p>
      )}

      {/* The battle board too: drag DJs between battles, nothing saved until Save changes. */}
      <KnockoutChangesPanel board={{}} />
      <ChallengerNights canEdit={canEdit} nowMs={nowMs} picks={picks} />

      {list.ready && (
        <Panel
          id="knockouts"
          title="3. Quarter & Semi Finals"
          hint="Judges' points only. Everyone plays, the top scores go through, and you pick how many for each round."
          padded={false}
        >
          {knockouts.length === 0 ? (
            <p className={`px-4 py-3 sm:px-5 ${HINT}`}>
              No Quarter or Semi Final rounds yet.{" "}
              <Link href="/admin/events" className="text-haze underline underline-offset-2">
                Plan the season
              </Link>{" "}
              on the Calendar sets these up with the nights, or tap below.
            </p>
          ) : (
            <ol className="divide-y divide-bone/10">
              {knockouts.map((r, i) => {
                const nights = nightsByRound.get(r.id) ?? [];
                const size = djsIn(r, list.rounds.indexOf(r), list.rounds);
                const warning = size ? cutCountWarning(r, size.n) : null;
                const scored = locked.has(r.id);
                return (
                  <li key={r.id} className="flex flex-col gap-2 px-4 py-3 sm:px-5">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-bone">{r.name}</span>
                      {nights[0] ? (
                        <span className="text-sm text-bone-dim">{day(nights[0].startsAt)}</span>
                      ) : (
                        <Link href="/admin/events" className="text-sm text-gold underline underline-offset-2">
                          No night yet: add one on the Calendar
                        </Link>
                      )}
                    </p>
                    {i === 0 && (
                      <p className={HINT}>
                        Who plays: the Knockout night winners
                        {field ? ` (${field.through.length} through so far${field.waiting ? `, ${plural(field.waiting, "battle")} to go` : ""})` : ""}.
                      </p>
                    )}
                    {r.advanceMode === "min_score" ? (
                      <p className={HINT}>Everyone scoring {r.minScore ?? 0} or more goes through (change it in Judging rules below).</p>
                    ) : (
                      <CountForm
                        action={setGoThrough}
                        fields={{ id: r.id }}
                        value={r.advanceCount}
                        label="How many go through:"
                        suffix={scored ? "(scored: locked)" : undefined}
                        disabled={!canEdit || scored}
                      />
                    )}
                    {warning && size && (
                      <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-2.5 py-1.5 text-sm leading-snug text-gold">
                        {warning} ({size.n} {size.from}.)
                      </p>
                    )}
                    {canEdit && nights.length === 0 && (
                      <div className="self-start">
                        <ActButton
                          action={deleteRound}
                          fields={{ id: r.id }}
                          label="Remove this round"
                          tone="danger"
                          small
                          confirm={`Remove “${r.name}”? You can add it back later.`}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {canEdit && (
            <div className="border-t border-bone/10 px-4 py-3 sm:px-5">
              {list.rounds.length === 0 ? (
                <ActButton
                  action={startStandardFormat}
                  fields={{}}
                  label="Set up the Quarter & Semi Finals and The Final Remix"
                  pendingLabel="Setting up…"
                  tone="primary"
                />
              ) : (
                <ActButton action={addKnockoutRound} fields={{}} label="Add another round" pendingLabel="Adding…" />
              )}
              <p className={`mt-1.5 ${HINT}`}>
                {list.rounds.length === 0
                  ? `Adds ${STANDARD_FORMAT.filter((r) => r.kind !== "draw").map((r) => r.name).join(", ")}. Change anything after.`
                  : "Goes just before The Final Remix, and needs its own night on the Calendar."}
              </p>
            </div>
          )}
        </Panel>
      )}

      {list.ready && (
        <Panel
          id="final-remix"
          title="4. The Final Remix"
          hint="The last few DJs play once more and the judges crown one winner."
        >
          {!final ? (
            list.rounds.length === 0 ? (
              <p className={HINT}>Set up the Quarter & Semi Finals above (it adds The Final Remix too), or plan the season on the Calendar.</p>
            ) : canEdit ? (
              <ActButton action={addFinalRemix} fields={{}} label="Add The Final Remix" tone="primary" />
            ) : (
              <p className={HINT}>Not set up yet.</p>
            )
          ) : (
            <div className="flex flex-col gap-2">
              {knockouts.length ? (
                <CountForm
                  action={setFinalists}
                  value={finalists}
                  label="How many play The Final Remix:"
                  disabled={!canEdit || locked.has(knockouts.at(-1)!.id)}
                />
              ) : (
                <p className={HINT}>Add a round first: the finalists are the top of the last one.</p>
              )}
              <p className={HINT}>
                That&apos;s the top of {knockouts.at(-1)?.name ?? "the last Semi Final round"}. Usually 4 to 6. Then the judges pick one
                winner.{" "}
                {nightsByRound.get(final.id)?.[0] ? (
                  <>Night: {day(nightsByRound.get(final.id)![0]!.startsAt)}.</>
                ) : (
                  <Link href="/admin/events" className="text-gold underline underline-offset-2">
                    No night yet: add one (type: The Final Remix).
                  </Link>
                )}
              </p>
            </div>
          )}
        </Panel>
      )}

      {!list.ready ? (
        <Panel title="Rounds aren't switched on yet">
          <p className="text-sm leading-relaxed text-bone-dim">{list.error}</p>
        </Panel>
      ) : (
        <>
          {list.rounds.length === 0 ? (
            <Panel
              title="Judging rules"
              hint="Not set up yet. Each Quarter / Semi Final night and The Final Remix need these: how many judges, and what they score out of. Set them up in one tap and change anything after."
              collapsible
            >
              <ul className="mb-4 flex flex-col gap-1.5 text-sm text-bone">
                {STANDARD_FORMAT.map((r) => (
                  <li key={r.name}>· {roundInWords(r)}</li>
                ))}
              </ul>
              {canEdit && (
                <ActButton
                  action={startStandardFormat}
                  fields={{}}
                  label="Set up the Quarter & Semi Finals and The Final Remix"
                  pendingLabel="Setting up…"
                  tone="primary"
                />
              )}
            </Panel>
          ) : (
            <Panel
              title="Judging rules"
              aside={<Pill>{list.rounds.length}</Pill>}
              hint="The details Run the night uses on each Quarter / Semi Final night and The Final Remix: how many judges, what they score out of, and saves. Set once; rarely changed. Knockout nights don't use these: the judges just pick each battle's winner."
              padded={false}
              collapsible
            >
              <ol className="divide-y divide-bone/10">
                {list.rounds.map((r, i) => {
                  const nights = nightsByRound.get(r.id) ?? [];
                  const size = djsIn(r, i, list.rounds);
                  const warning = size ? cutCountWarning(r, size.n) : null;
                  const usedBy =
                    r.kind === "draw"
                      ? nights.length
                        ? `Used by ${nights.length} Open Decks night${nights.length === 1 ? "" : "s"}: ${nights.map((n) => n.label).join(", ")}`
                        : "Open Decks nights get this by themselves."
                      : nights.length
                        ? `Night: ${nights.map((n) => n.label).join(", ")}${locked.has(r.id) ? " · scored, rules locked" : ""}`
                        : "No night uses this round yet. Pick it on one night in the Calendar.";
                  const about = (
                          <span className="min-w-0 flex-1">
                            <span className="block break-words font-semibold text-bone">{roundInWords(r)}</span>
                            <span className="mt-0.5 block text-sm leading-snug text-bone-dim">
                              <span className="text-haze">{ROUND_KIND_LABEL[r.kind]}</span> · {usedBy}
                            </span>
                            {warning && size && (
                              <span className="mt-1.5 block rounded-lg border border-gold/40 bg-gold/[0.06] px-2.5 py-1.5 text-sm leading-snug text-gold">
                                {warning} ({size.n} {size.from}.)
                              </span>
                            )}
                          </span>
                  );
                  const number = <span className="mt-0.5 w-5 shrink-0 text-sm font-semibold text-bone-dim">{i + 1}</span>;
                  // Without owner rights there's nothing to open: the summary is
                  // the whole round, so no "View" button that opens nothing.
                  if (!canEdit) {
                    return (
                      <li key={r.id} className="flex min-h-14 items-start gap-3 px-4 py-2.5 sm:px-5">
                        {number}
                        {about}
                      </li>
                    );
                  }
                  return (
                    <li key={r.id}>
                      <details className="group/row">
                        <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 px-4 py-2.5 hover:bg-bone/[0.03] sm:px-5 [&::-webkit-details-marker]:hidden">
                          {number}
                          {about}
                          <span className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone group-open/row:hidden">
                            Edit
                          </span>
                          <span className="hidden min-h-11 shrink-0 items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone group-open/row:inline-flex">
                            Close
                          </span>
                        </summary>
                        <div className="border-t border-bone/10 bg-basement/40 p-4 sm:p-5">
                            <RoundForm round={r} locked={locked.has(r.id)} season={CURRENT_SEASON} />
                            <div className="mt-4 flex flex-wrap gap-2 border-t border-bone/10 pt-3">
                              {i > 0 && (
                                <ActButton action={moveRound} fields={{ id: r.id, dir: "up" }} label="Move up" small />
                              )}
                              {i < list.rounds.length - 1 && (
                                <ActButton action={moveRound} fields={{ id: r.id, dir: "down" }} label="Move down" small />
                              )}
                              <ActButton
                                action={deleteRound}
                                fields={{ id: r.id }}
                                label="Delete round"
                                tone="danger"
                                small
                                confirm={`Delete “${r.name}”? Nights can't use it after this.`}
                              />
                            </div>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ol>
            </Panel>
          )}

          {canEdit && (
            <Panel title="Add judging rules" hint="For another night, or to build your own. Goes at the end; move it after." collapsible>
              <RoundForm season={CURRENT_SEASON} />
            </Panel>
          )}
        </>
      )}
    </AdminPage>
  );
}
