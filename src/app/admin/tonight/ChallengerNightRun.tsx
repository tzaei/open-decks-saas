import Link from "next/link";

import {
  KNOCKOUT_SAVES_PER_NIGHT,
  MAX_JUDGE_SCORE,
  nightOrder,
  normalize,
  recheckBattle,
  savesOf,
  type BattleSide,
} from "@/lib/s2-challengers";
import { loadArrivals } from "@/lib/knockout-checkin";
import { loadAdminChallengers, type AdminBattle } from "@/lib/s2-challengers-data";
import { knockoutChanges } from "@/lib/s2-challenger-mail";
import { requestNow } from "@/lib/request-now";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { ActButton } from "../ActButton";
import { EmptyState, Pill } from "../Chrome";
import { HowItWorks } from "../HowItWorks";
import { H2, HINT } from "../ui";
import { BattleCard, type CardSide } from "./BattleCard";
import { publishChallengerNight, saveKnockoutDj, unpublishChallengerNight } from "./challenger-actions";
import { JudgesStepper } from "./JudgesStepper";
import { LiveDoor } from "./LiveDoor";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** A Knockout night, as the tonight page reads it. */
export type ChallengerEvent = {
  id: string;
  label: string;
  startsAt: string;
  resultsPublishedAt: string | null;
  /** How many judges score it (events.knockout_judges; 3 when unset). */
  judges: number;
};

const sideOf = (b: AdminBattle, dj: string | null): BattleSide | null =>
  !dj ? null : dj === b.a ? "a" : dj === b.b ? "b" : b.c && dj === b.c ? "c" : null;

const hasTotals = (b: AdminBattle) => b.scoreA !== null && b.scoreB !== null && (!b.c || b.scoreC !== null);

/**
 * Run the night on a Knockout night: how many judges, then one card per
 * battle in running order where each judge's score for each DJ is typed in.
 * Door tickets (from the Door sheet) add 2 points each, the top points win,
 * a tie at the top is the judges' pick. Then "Publish tonight's results".
 * Nothing is public until then, and the publish can be undone.
 */
export async function ChallengerNightRun({ event }: { event: ChallengerEvent }) {
  const state = await loadAdminChallengers(CURRENT_SEASON);
  if (!state.ready) {
    return <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-sm text-gold">{state.error}</p>;
  }
  const name = (id: string | null) => (id ? (state.djs.get(id)?.name ?? "Unknown DJ") : "");
  const mine = state.battles.filter((b) => b.eventId === event.id && b.b !== null);
  const order = nightOrder(normalize(mine.map((b) => ({ id: b.id, eventId: b.eventId, position: b.position }))), event.id);
  const battles = order.map((s) => mine.find((b) => b.id === s.id)!);
  const published = Boolean(event.resultsPublishedAt);
  const picked = battles.filter((b) => b.winner);
  // The judges' saves: losers who go through anyway (up to 3 a night).
  const savedCount = battles.reduce((n, b) => n + savesOf(b).length, 0);
  const losing = picked.reduce((n, b) => n + (b.c ? 2 : 1), 0) - savedCount;
  // Door tickets can come in after a winner is decided: publish checks again.
  const changed = battles.filter((b) => recheckBattle(b) !== null);
  const notScored = battles.filter((b) => !hasTotals(b)).length;
  const toPick = battles.filter((b) => hasTotals(b) && !b.winner).length;
  const ready = battles.length > 0 && picked.length === battles.length && changed.length === 0;
  const tickets = battles.reduce((n, b) => n + b.ticketsA + b.ticketsB + (b.c ? b.ticketsC : 0), 0);
  const scored = battles.filter((b) => hasTotals(b)).length;
  const f = { event_id: event.id };
  const number = new Map(battles.map((b, i) => [b.id, i + 1]));
  // DJ check-in (the Door's second tab, or DJ check-in under Tonight).
  const arrivals = await loadArrivals(event.id);
  const tonightDjs = battles.flatMap((b) => [b.a, b.b, b.c].filter((x): x is string => Boolean(x)));
  const hereCount = tonightDjs.filter((id) => arrivals[id]).length;
  const nowMs = await requestNow();
  // Over (the morning after): the door and check-in are history, not news.
  const over = nowMs > Date.parse(event.startsAt) + 10 * 3_600_000;
  // DJs owed an email about a change that hasn't been published yet.
  const unpublished = published
    ? 0
    : await knockoutChanges(createSupabaseAdminClient(), nowMs)
        .then((c) => c.pending.filter((x) => x.emailed).length)
        .catch(() => 0);

  // Checked in or not: only worth showing while the night is on.
  const here = (id: string | null) => (over || !id ? undefined : (arrivals[id] ?? null));

  // Where the night stands, in one line, and what to do next.
  const next = published
    ? { tone: "acid" as const, text: `Done: the results are on the website (published ${when(event.resultsPublishedAt!)}).` }
    : battles.length === 0
      ? null
      : ready
        ? { tone: "haze" as const, text: `All ${battles.length} battles have a winner. Next: publish the results.` }
        : notScored > 0
          ? {
              tone: "dim" as const,
              text: `${scored} of ${battles.length} battles scored. Next: type the judges' scores into each battle below.`,
            }
          : { tone: "gold" as const, text: "Every battle is scored. A few need a look before you can publish: see the gold notes below." };

  return (
    <>
      <div className="flex flex-col gap-3 rounded-xl border border-bone/12 bg-panel px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            <h2 className="text-lg font-bold normal-case leading-snug tracking-normal text-bone [font-family:var(--font-body)]">
              {event.label}
            </h2>
            <p className="text-sm text-bone-dim">
              {when(event.startsAt)} · {battles.length} battle{battles.length === 1 ? "" : "s"} · {tickets} door ticket
              {tickets === 1 ? "" : "s"}
            </p>
          </div>
          <Pill tone={published ? "acid" : "dim"}>{published ? "Results on the website" : "Results not public yet"}</Pill>
        </div>

        {!published && !over && (
          <div className="flex flex-col gap-1">
            <LiveDoor tickets={tickets} />
            {tonightDjs.length > 0 && (
              <p className={`text-sm font-semibold ${hereCount === tonightDjs.length ? "text-acid" : "text-bone"}`}>
                {hereCount} of {tonightDjs.length} DJs checked in
              </p>
            )}
          </div>
        )}

        <p className="flex flex-wrap gap-x-5 text-[0.9375rem]">
          <Link
            href={`/admin/door?event=${event.id}`}
            className="inline-flex min-h-11 items-center font-semibold text-haze underline underline-offset-2"
          >
            Door sheet →
          </Link>
          {!published && (
            <Link
              href={`/admin/knockout-checkin?event=${event.id}`}
              className="inline-flex min-h-11 items-center font-semibold text-haze underline underline-offset-2"
            >
              DJ check-in →
            </Link>
          )}
        </p>

        {!state.record?.confirmedAt && (
          <p className="text-sm text-gold">
            The schedule isn&apos;t confirmed yet, so the DJs haven&apos;t been emailed. Confirm it in{" "}
            <Link href="/admin/season#challenger-nights" className="underline underline-offset-2">
              Season setup
            </Link>
            .
          </p>
        )}

        <div className="border-t border-bone/10 pt-3">
          <JudgesStepper eventId={event.id} judges={event.judges} published={published} scored={scored} />
        </div>
      </div>

      {next && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border-2 px-4 py-3 ${
            next.tone === "acid"
              ? "border-acid/50 bg-acid/[0.07]"
              : next.tone === "haze"
                ? "border-haze/60 bg-haze/[0.08]"
                : next.tone === "gold"
                  ? "border-gold/50 bg-gold/[0.07]"
                  : "border-bone/15"
          }`}
        >
          <p className="text-base font-bold leading-snug text-bone">{next.text}</p>
          {ready && !published && (
            <a href="#publish" className="inline-flex min-h-11 items-center font-semibold text-haze underline underline-offset-2">
              Go to Publish ↓
            </a>
          )}
        </div>
      )}

      {!published && notScored > 0 && (
        <HowItWorks
          steps={[
            <>After each battle, type each judge&apos;s score for each DJ: one number out of {MAX_JUDGE_SCORE} per judge.</>,
            <>
              Door tickets add themselves (2 points each, from the{" "}
              <Link href={`/admin/door?event=${event.id}`} className="font-semibold text-haze underline underline-offset-2">
                Door sheet
              </Link>
              ). The top points win.
            </>,
            <>When every battle has a winner, tap Publish at the bottom.</>,
          ]}
          note="Scores save by themselves and stay private: nobody sees them until you publish."
        />
      )}

      <section aria-label="Tonight's battles">
        {battles.length === 0 ? (
          <EmptyState>No battles on this night. Put some on it in Season setup.</EmptyState>
        ) : (
          <ol className="flex flex-col gap-5">
            {battles.map((b, i) => {
              const sides: CardSide[] = [
                { key: "a", name: name(b.a), seed: b.seedA, tickets: b.ticketsA, total: b.scoreA, scores: b.judgeScores?.a ?? null, arrivedAt: here(b.a) },
                { key: "b", name: name(b.b), seed: b.seedB, tickets: b.ticketsB, total: b.scoreB, scores: b.judgeScores?.b ?? null, arrivedAt: here(b.b) },
                ...(b.c
                  ? [
                      {
                        key: "c" as const,
                        name: name(b.c),
                        seed: b.seedC,
                        tickets: b.ticketsC,
                        total: b.scoreC,
                        scores: b.judgeScores?.c ?? null,
                        arrivedAt: here(b.c),
                      },
                    ]
                  : []),
              ];
              return (
                <BattleCard
                  // A new judge count starts the boxes afresh.
                  key={`${b.id}-${event.judges}`}
                  battleId={b.id}
                  n={i + 1}
                  judges={event.judges}
                  sides={sides}
                  winner={sideOf(b, b.winner)}
                  published={published || Boolean(b.publishedAt)}
                  problem={b.publishedAt ? null : recheckBattle(b)}
                />
              );
            })}
          </ol>
        )}
      </section>

      {battles.length > 0 && (
        <section id="saves" className="scroll-mt-4 rounded-xl border border-bone/12 bg-panel px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className={H2}>Judges&apos; saves</h2>
            <p className={`text-sm font-semibold ${savedCount ? "text-haze" : "text-bone-dim"}`}>
              {savedCount} of {KNOCKOUT_SAVES_PER_NIGHT} saves used
            </p>
          </div>
          <p className={HINT}>
            The judges can save up to {KNOCKOUT_SAVES_PER_NIGHT} DJs who lost tonight. A saved DJ goes through to the
            Quarter Finals with the winners. The battle&apos;s result stands.
            {published
              ? " The results are published, so a save shows on the website straight away and the DJ is emailed that they've been saved."
              : " Nothing is public until you publish."}
          </p>
          {(() => {
            const rows = battles.flatMap((b) =>
              b.winner
                ? [b.a, b.b, b.c]
                    .filter((x): x is string => Boolean(x) && x !== b.winner)
                    .map((dj) => ({ b, dj, saved: savesOf(b).includes(dj) }))
                : [],
            );
            if (!rows.length) {
              return <p className="mt-2 text-[0.9375rem] text-bone-dim">Once a battle has a winner, the DJ who lost shows here.</p>;
            }
            const full = savedCount >= KNOCKOUT_SAVES_PER_NIGHT;
            return (
              <ul className="mt-3 flex flex-col divide-y divide-bone/10 overflow-hidden rounded-lg border border-bone/12">
                {rows.map(({ b, dj, saved }) => {
                  const status = state.djs.get(dj)?.status ?? "active";
                  // Out for another reason (e.g. a no-show marked by hand): not a save.
                  const canSave = status === "active" || (published && status === "eliminated" && Boolean(b.losersPrior?.[dj]));
                  return (
                    <li key={dj} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2">
                      <span className="min-w-0 text-[0.9375rem] leading-snug">
                        <span className={`font-semibold ${saved ? "text-haze" : "text-bone"}`}>{name(dj)}</span>
                        <span className="text-bone-dim">
                          {" "}
                          · Battle {number.get(b.id)} · lost to {name(b.winner)}
                        </span>
                        {saved && <span className="ml-2 font-semibold text-haze">Saved · through</span>}
                      </span>
                      {saved ? (
                        <ActButton
                          action={saveKnockoutDj}
                          fields={{ event_id: event.id, dj_id: dj, dj_name: name(dj), save: "no" }}
                          label="Undo save"
                          tone="quiet"
                          small
                          confirm={
                            published
                              ? `Take back ${name(dj)}'s save? They're out of the competition again, and the website shows that.`
                              : `Take back ${name(dj)}'s save?`
                          }
                        />
                      ) : canSave && !full ? (
                        <ActButton
                          action={saveKnockoutDj}
                          fields={{ event_id: event.id, dj_id: dj, dj_name: name(dj), save: "yes" }}
                          label="Save"
                          pendingLabel="Saving…"
                          tone="primary"
                          small
                          confirm={
                            published
                              ? `Save ${name(dj)}? They go through to the Quarter Finals. It shows on the website now, and they're emailed that they've been saved.`
                              : `Save ${name(dj)}? They go through to the Quarter Finals when you publish.`
                          }
                        />
                      ) : (
                        <span className="text-sm text-bone-dim">{canSave ? "All saves used" : "Out (marked by hand)"}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </section>
      )}

      {!published && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-xl border border-bone/12 px-4 py-2 text-[0.9375rem] text-bone-dim">
          <span>
            Someone can&apos;t make it, or a battle needs changing?
            {unpublished > 0 && (
              <span className="text-gold">
                {" "}
                {unpublished} DJ{unpublished === 1 ? " hasn't" : "s haven't"} been told about a change yet.
              </span>
            )}
          </span>
          <Link
            href={`/admin/knockout-nights`}
            className="inline-flex min-h-11 items-center font-semibold text-haze underline underline-offset-2"
          >
            Change the battles →
          </Link>
        </p>
      )}

      <section id="publish" className="scroll-mt-4 rounded-xl border border-bone/12 bg-panel px-4 py-3">
        <h2 className={H2}>Publish tonight&apos;s results</h2>
        <p className={HINT}>Puts the results on the website and marks the losers out (except any judges&apos; saves). You can undo it.</p>
        <div className="mt-3 flex flex-col gap-3">
          {!published ? (
            !ready ? (
              <div className="flex flex-col gap-1 text-[0.9375rem] leading-snug">
                {notScored > 0 && (
                  <p className="text-bone-dim">
                    Save the scores for every battle first: {notScored} of {battles.length} not scored yet.
                  </p>
                )}
                {toPick > 0 && (
                  <p className="text-gold">
                    {toPick} battle{toPick === 1 ? " needs" : "s need"} a winner: on the card, pick the judges&apos; choice
                    if it&apos;s a tie, or tap Save scores.
                  </p>
                )}
                {changed.length > 0 && (
                  <p className="text-gold">
                    Check {changed.length === 1 ? "this battle" : "these battles"} and save again:{" "}
                    {changed.map((b) => `Battle ${number.get(b.id)}`).join(", ")}.
                  </p>
                )}
                {battles.length === 0 && <p className="text-bone-dim">No battles to publish.</p>}
              </div>
            ) : (
              <ActButton
                action={publishChallengerNight}
                fields={f}
                label="Publish tonight's results"
                pendingLabel="Publishing…"
                tone="primary"
                big
                confirm={`Publish tonight's results? ${picked.length + savedCount} DJs go through to the Quarter Finals${
                  savedCount ? ` (${savedCount} of them judges' saves)` : ""
                } and ${losing} ${losing === 1 ? "is" : "are"} out. It shows on the website straight away.`}
              />
            )
          ) : (
            <>
              <p className="text-[0.9375rem] text-acid">Published {when(event.resultsPublishedAt!)}.</p>
              <ActButton
                action={unpublishChallengerNight}
                fields={f}
                label="Undo publish"
                tone="danger"
                confirm="Take tonight's results off the website? Every DJ it marked out goes back in. The winners and scores are kept."
              />
            </>
          )}
        </div>
      </section>
    </>
  );
}
