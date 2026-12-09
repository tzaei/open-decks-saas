import Link from "next/link";

import {
  battleCount,
  nightOrder,
  normalize,
  pairSeeds,
  seedChallengers,
  splitSizes,
  suggestNights,
  tieOrderFrom,
  type Seeded,
} from "@/lib/s2-challengers";
import {
  loadAdminChallengers,
  loadChallengerNights,
  loadDrawResults,
  type AdminBattle,
  type AdminChallengers,
  type ChallengerNight,
  type DrawResults,
} from "@/lib/s2-challengers-data";
import { CURRENT_SEASON as CURRENT } from "@/lib/signup-terms";
import { ActButton } from "../ActButton";
import { Fold, Panel, Pill } from "../Chrome";
import { BTN_PLAIN, H3, HINT, ROWS } from "../ui";
import {
  confirmSchedule,
  lockChallengers,
  shiftBattleAction,
  splitBattles,
  unlockChallengers,
} from "./challenger-actions";
import { MoveBattle } from "./MoveBattle";
import { SwapBattle } from "./SwapBattle";

const day = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
    })
    .replace(",", "");

const nightName = (n: { startsAt: string; label: string }) =>
  `${day(n.startsAt)} · ${n.label}`;
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** What the overview at the top of Season setup says about this stage. */
export type ChallengerStatus = {
  pill: string;
  tone: "acid" | "gold" | "haze" | "dim";
  line: string;
};

export function challengerStatus(
  state: AdminChallengers,
  draws: DrawResults,
): ChallengerStatus {
  if (!state.ready)
    return { pill: "Not switched on", tone: "dim", line: state.error };
  if (!state.record?.lockedAt) {
    const open = draws.ready ? draws.nights.filter((n) => n.open) : [];
    const n = draws.ready ? seedChallengers(draws.nights).seeds.length : 0;
    return open.length
      ? {
          pill: "Waiting",
          tone: "dim",
          line: `Starts once Open Decks voting is over. ${plural(n, "DJ")} still in so far → ${plural(battleCount(n), "battle")}.`,
        }
      : {
          pill: "Ready to lock",
          tone: "gold",
          line: `Voting is over: ${plural(n, "DJ")} → ${plural(battleCount(n), "battle")}. Lock the battles below.`,
        };
  }
  const played = state.battles.filter((b) => b.b !== null);
  if (!state.record.confirmedAt) {
    const placed = played.filter((b) => b.eventId).length;
    return {
      pill: "Locked",
      tone: "gold",
      line: `${plural(played.length, "battle")}, ${placed} on a night. Next: confirm the schedule (this emails the DJs).`,
    };
  }
  const done = new Set(
    played.filter((b) => b.publishedAt).map((b) => b.eventId),
  );
  const all = new Set(played.map((b) => b.eventId));
  return done.size === all.size
    ? {
        pill: "Done",
        tone: "acid",
        line: "Every Knockout night is published. The winners are in the Quarter Finals.",
      }
    : {
        pill: "Confirmed",
        tone: "acid",
        line: `DJs emailed. ${done.size} of ${plural(all.size, "night")} published.`,
      };
}

/**
 * Season setup → Knockouts (the one-battle-each stage).
 *
 * In order, one step showing at a time:
 *   1. Before locking: "If the Knockouts started now…", the pairings
 *      from the Open Decks results as they stand, ties for the owner to
 *      order, then "Lock the battles" once voting is over.
 *   2. Locked: which Knockout nights (with a suggested number), split the
 *      battles across them, move or reorder any battle.
 *   3. "Confirm the schedule": the DJs are emailed.
 *   4. After: moves still allowed (its DJs get a corrected email).
 *
 * `picks` are the owner's tie order from the preview form (?order=…).
 */
export async function ChallengerNights({
  canEdit,
  nowMs,
  picks,
}: {
  canEdit: boolean;
  nowMs: number;
  picks: string[];
}) {
  const [state, nights] = await Promise.all([
    loadAdminChallengers(CURRENT),
    loadChallengerNights(CURRENT),
  ]);
  if (!state.ready) {
    return (
      <Panel id="challenger-nights" title="2. Knockouts">
        <p className={HINT}>{state.error}</p>
      </Panel>
    );
  }
  const locked = Boolean(state.record?.lockedAt);
  const confirmed = Boolean(state.record?.confirmedAt);
  return (
    <Panel
      id="challenger-nights"
      title="2. Knockouts"
      hint="Every DJ still in plays one battle. Top seed plays bottom seed. The judges pick each winner; winners go to the Quarter Finals."
      aside={
        confirmed ? (
          <Pill tone="acid">Confirmed</Pill>
        ) : locked ? (
          <Pill tone="gold">Locked</Pill>
        ) : (
          <Pill>Not locked</Pill>
        )
      }
      padded={false}
    >
      <div className={ROWS}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:p-5">
          <Link
            href="/admin/preview/knockouts"
            className="inline-flex min-h-12 items-center justify-center rounded-full border-2 border-haze px-6 text-base font-bold text-white transition-colors hover:bg-haze/15"
          >
            Preview the front page →
          </Link>
          <p className={`min-w-0 flex-1 basis-56 ${HINT}`}>
            {confirmed
              ? "See the Knockouts exactly as fans see them on the front page."
              : "See how the front page's Knockouts will look once the battles are locked and confirmed. Staff only; nothing is saved and nobody is emailed."}
          </p>
        </div>
        {locked ? (
          <Schedule
            state={state}
            nights={nights}
            canEdit={canEdit}
            nowMs={nowMs}
          />
        ) : (
          <Preview
            nowMs={nowMs}
            picks={picks}
            canEdit={canEdit}
            nights={nights}
          />
        )}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------ preview */

async function Preview({
  nowMs,
  picks,
  canEdit,
  nights,
}: {
  nowMs: number;
  picks: string[];
  canEdit: boolean;
  nights: ChallengerNight[];
}) {
  const results = await loadDrawResults(CURRENT, nowMs);
  if (!results.ready) {
    return (
      <div className="p-4 sm:p-5">
        <p className={HINT}>
          Couldn&apos;t read the Open Decks nights: {results.error}
        </p>
      </div>
    );
  }
  const draws = results.nights;
  const first = seedChallengers(draws);
  const { order, problems } = tieOrderFrom(picks, first.ties);
  const seeding = order.length ? seedChallengers(draws, order) : first;
  const open = draws.filter((n) => n.open);
  const n = seeding.seeds.length;
  const pairs = pairSeeds(n);
  const bySeed = new Map(seeding.seeds.map((s) => [s.seed, s]));
  const battles = battleCount(n);
  const suggest = suggestNights(battles);
  const upcoming = nights.filter(
    (x) => !x.published && Date.parse(x.startsAt) > nowMs - 12 * 3600_000,
  );
  const problem = open.length
    ? `Not yet: voting for ${open.map((d) => d.label).join(", ")} isn't over. You can lock the battles once every Open Decks night's voting has closed.`
    : results.unplaced.length
      ? `${results.unplaced.map((d) => d.stageName).join(", ")} ${results.unplaced.length === 1 ? "is" : "are"} still in but not on any Open Decks night. Check them in DJs first.`
      : seeding.problem;

  return (
    <>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div>
          <h3 className={H3}>If the Knockouts started now…</h3>
          <p className={`mt-0.5 ${HINT}`}>
            {n >= 2
              ? `${plural(n, "DJ")} still in → ${plural(battles, "battle")}${n % 2 ? ", and the three lowest seeds play one three-way battle" : ""}. This changes until Open Decks voting is over.`
              : "Nobody to pair yet."}
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {draws.map((d) => (
              <li key={d.eventId}>
                <Pill tone={d.open ? "gold" : "acid"}>
                  {d.label} ·{" "}
                  {d.open
                    ? Date.parse(d.startsAt) > nowMs
                      ? "to come"
                      : "voting open"
                    : d.djs.length === 0
                      ? "nobody drawn"
                      : "voting closed"}
                </Pill>
              </li>
            ))}
          </ul>
        </div>

        {seeding.ties.length > 0 && (
          // Folded away by default: nothing here needs doing. Open when the admin
          // has just changed an order, or one of their picks didn't take.
          <details
            className="group rounded-lg border border-bone/12 bg-basement/40"
            open={problems.length > 0 || picks.some(Boolean) || undefined}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm text-bone-dim [&::-webkit-details-marker]:hidden">
              <span>
                <span className="font-semibold text-bone">
                  {seeding.unresolved === seeding.ties.length
                    ? `${plural(seeding.ties.length, "tie")}, settled by random draw`
                    : seeding.unresolved > 0
                      ? `${plural(seeding.ties.length, "tie")}: ${seeding.unresolved} by random draw, the rest by you`
                      : `${plural(seeding.ties.length, "tie")}, settled by you`}
                </span>{" "}
                · nothing to do
              </span>
              <span
                aria-hidden="true"
                className="shrink-0 transition-transform group-open:rotate-180"
              >
                ▾
              </span>
            </summary>
            <form
              method="get"
              action="/admin/season#challenger-nights"
              className="border-t border-bone/12 p-3"
            >
              <p className={HINT}>
                Same night, same votes. A random draw puts them in order, and
                it&apos;s saved when you lock. It barely matters: tied DJs sit
                next to each other, so swapping them only swaps their opponents.
                To change one anyway, pick the order and tap Use this order. 1st
                gets the higher seed.
              </p>
              {problems.map((p) => (
                <p key={p} className="mt-1 text-sm text-gold">
                  {p}
                </p>
              ))}
              <div className="mt-2 flex flex-col gap-3">
                {seeding.ties.map((t, gi) => {
                  // As seeded now: the admin's order if they set one, otherwise the draw's.
                  const mine = seeding.seeds
                    .filter((x) => t.djs.some((d) => d.djId === x.djId))
                    .map((x) => x.djId);
                  return (
                    <fieldset
                      key={t.key}
                      className="rounded-lg border border-bone/12 bg-basement/40 p-2.5"
                    >
                      <legend className="px-1 text-sm font-semibold text-bone">
                        {t.nightLabel} · #{t.place} · {plural(t.votes, "vote")}{" "}
                        each ·{" "}
                        <span className="font-normal text-bone-dim">
                          {t.resolved ? "your order" : "random draw"}
                        </span>
                      </legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {t.djs.map((_, i) => (
                          <label
                            key={i}
                            className="flex items-center gap-2 text-sm text-bone-dim"
                          >
                            <span className="w-8 shrink-0">{i + 1}.</span>
                            <select
                              name="order"
                              defaultValue={mine[i] ?? ""}
                              aria-label={`Tie ${gi + 1}, place ${i + 1}`}
                              className="min-h-11 w-full rounded-lg border border-bone/20 bg-basement px-3 text-[0.9375rem] text-bone"
                            >
                              <option value="">Pick…</option>
                              {t.djs.map((d) => (
                                <option key={d.djId} value={d.djId}>
                                  {d.stageName}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
              <button type="submit" className={`${BTN_PLAIN} mt-3`}>
                Use this order
              </button>
            </form>
          </details>
        )}

        {n >= 2 && (
          <div>
            <h3 className={H3}>The battles</h3>
            <p className={HINT}>
              Seeded by place on their own Open Decks night (all the #1s, then
              the #2s…), then votes, then the earlier night.
            </p>
            <ol className="mt-2 flex flex-col gap-1.5">
              {pairs.map((p) => (
                <li
                  key={p.position}
                  className="rounded-lg border border-bone/12 bg-basement/40 px-3 py-2 text-[0.9375rem]"
                >
                  <Side s={bySeed.get(p.a)!} tied={tiedIds(seeding)} />
                  <span className="mx-1.5 text-bone-dim">vs</span>
                  <Side s={bySeed.get(p.b)!} tied={tiedIds(seeding)} />
                  {p.c !== undefined && (
                    <>
                      <span className="mx-1.5 text-bone-dim">vs</span>
                      <Side s={bySeed.get(p.c)!} tied={tiedIds(seeding)} />
                      <span className="ml-1.5 text-bone-dim">· three-way</span>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}

        {battles > 0 && (
          <p className="rounded-lg border border-haze/30 bg-haze/[0.06] px-3 py-2 text-[0.9375rem] leading-snug text-bone">
            {plural(battles, "battle")}: plan{" "}
            {plural(suggest, "Knockout night")} (
            {splitSizes(battles, suggest).join(" + ")} a night).{" "}
            {upcoming.length
              ? `${upcoming.length} on the Calendar so far.`
              : "None on the Calendar yet."}{" "}
            <Link
              href="/admin/events"
              className="text-haze underline underline-offset-2"
            >
              Calendar
            </Link>
          </p>
        )}

        <div className="border-t border-bone/10 pt-3">
          {!canEdit ? (
            <p className={HINT}>Locking needs the owner account.</p>
          ) : problem ? (
            <p className="text-[0.9375rem] text-gold">{problem}</p>
          ) : (
            <>
              <ActButton
                action={lockChallengers}
                fields={{
                  order: order.join(","),
                  expect: seeding.seeds.map((s) => s.djId).join(","),
                }}
                label={`Lock the ${plural(battles, "battle")}`}
                pendingLabel="Locking…"
                tone="primary"
                confirm={`Lock these ${plural(battles, "battle")}? The pairings are fixed and spread across the Knockout nights for you. Nobody is emailed yet: that only happens when you tap Confirm. You can still undo this until then.`}
              />
              <p className={`mt-1.5 ${HINT}`}>
                Nobody is emailed yet. That happens when you confirm the
                schedule.
              </p>
            </>
          )}
        </div>
      </div>
      <Fold
        title="How everyone placed"
        hint="The seed list, with each DJ's night, place and votes."
      >
        <SeedTable seeds={seeding.seeds} tied={tiedIds(seeding)} />
      </Fold>
    </>
  );
}

const tiedIds = (s: ReturnType<typeof seedChallengers>) =>
  new Set(s.ties.flatMap((t) => t.djs.map((d) => d.djId)));

function Side({ s, tied }: { s: Seeded; tied: Set<string> }) {
  return (
    <span className="text-bone">
      <span className="mr-1 text-sm font-semibold text-haze">#{s.seed}</span>
      {s.stageName}
      {tied.has(s.djId) && (
        <span className="ml-1 text-sm font-semibold text-gold">(tie)</span>
      )}
    </span>
  );
}

function SeedTable({ seeds, tied }: { seeds: Seeded[]; tied: Set<string> }) {
  if (!seeds.length) return <p className={HINT}>Nobody yet.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-bone/10">
      <table className="w-full text-sm">
        <thead className="bg-panel-2 text-bone-dim">
          <tr>
            <th className="px-2 py-2 text-left font-medium">Seed</th>
            <th className="px-2 py-2 text-left font-medium">DJ</th>
            <th className="px-2 py-2 text-left font-medium">Night</th>
            <th className="px-2 py-2 text-right font-medium">Place</th>
            <th className="px-2 py-2 text-right font-medium">Votes</th>
          </tr>
        </thead>
        <tbody>
          {seeds.map((s) => (
            <tr key={s.djId} className="border-t border-bone/10">
              <td className="px-2 py-2 font-bold text-bone">{s.seed}</td>
              <td className="px-2 py-2 text-bone">
                {s.stageName}
                {tied.has(s.djId) && (
                  <span className="ml-1.5 font-semibold text-gold">tie</span>
                )}
              </td>
              <td className="px-2 py-2 text-bone-dim">{s.nightLabel}</td>
              <td className="px-2 py-2 text-right text-bone-dim">#{s.place}</td>
              <td className="px-2 py-2 text-right text-bone-dim">{s.votes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------- after locking */

function Schedule({
  state,
  nights,
  canEdit,
  nowMs,
}: {
  state: Extract<AdminChallengers, { ready: true }>;
  nights: ChallengerNight[];
  canEdit: boolean;
  nowMs: number;
}) {
  const confirmed = Boolean(state.record?.confirmedAt);
  const played = state.battles.filter((b) => b.b !== null);
  const bye = state.battles.find((b) => b.b === null) ?? null;
  const name = (id: string | null) =>
    id ? (state.djs.get(id)?.name ?? "Unknown DJ") : "TBD";
  const nightById = new Map(nights.map((n) => [n.id, n]));
  const slots = normalize(
    played.map((b) => ({ id: b.id, eventId: b.eventId, position: b.position })),
  );
  const battleById = new Map(played.map((b) => [b.id, b]));
  const usedNights = [
    ...new Set(
      slots.map((s) => s.eventId).filter((x): x is string => Boolean(x)),
    ),
  ];
  const shown = [
    ...nights
      .filter((n) => !n.published || usedNights.includes(n.id))
      .map((n) => n.id),
    ...usedNights.filter((id) => !nightById.has(id)),
  ].sort((a, b) =>
    (nightById.get(a)?.startsAt ?? "").localeCompare(
      nightById.get(b)?.startsAt ?? "",
    ),
  );
  const unscheduled = nightOrder(slots, null);
  const options = nights
    .filter((n) => !n.published)
    .map((n) => ({ id: n.id, label: nightName(n) }));
  const suggest = suggestNights(played.length);
  const upcoming = nights.filter(
    (n) =>
      !n.published &&
      !n.hidden &&
      Date.parse(n.startsAt) > nowMs - 12 * 3600_000,
  );
  const anyPlaced = played.some((b) => b.eventId);
  const hasTotals = (b: AdminBattle) =>
    b.scoreA !== null || b.scoreB !== null || b.scoreC !== null;
  // Door tickets were counted on the battle's night (migration 0053).
  const hasTickets = (b: AdminBattle) =>
    b.ticketsA + b.ticketsB + b.ticketsC > 0;
  const decided = played.some(
    (b) => b.winner || b.publishedAt || hasTotals(b) || hasTickets(b),
  );
  const djCount =
    played.reduce((sum, b) => sum + (b.c ? 3 : 2), 0) + (bye ? 1 : 0);
  const swappable = played.filter(
    (b) =>
      b.eventId &&
      !b.winner &&
      !b.publishedAt &&
      !hasTotals(b) &&
      !hasTickets(b) &&
      !nightById.get(b.eventId)?.published,
  );
  const sidesOf = (o: AdminBattle) =>
    [
      { id: o.a, seed: o.seedA as number | null },
      { id: o.b!, seed: o.seedB },
      ...(o.c ? [{ id: o.c, seed: o.seedC }] : []),
    ];
  const opponentsOf = (o: AdminBattle, dj: string) =>
    sidesOf(o)
      .filter((s) => s.id !== dj)
      .map((s) => name(s.id))
      .join(" and ");
  /** This battle's DJs, each with who they play now. */
  const swapDjs = (b: AdminBattle) =>
    sidesOf(b).map((s) => ({ id: s.id, name: name(s.id), seed: s.seed, against: opponentsOf(b, s.id) }));
  /** Every battle on a night as it stands, and the nights: for the seeding warnings. */
  const seedAll = played
    .filter((o) => o.eventId)
    .map((o) => ({
      id: o.id,
      eventId: o.eventId,
      djs: sidesOf(o).map((s) => ({ id: s.id, name: name(s.id), seed: s.seed ?? 0 })),
    }));
  const seedNights = nights.map((n) => ({ id: n.id, label: nightName(n) }));
  /** Whole battles on other nights this one can trade nights with. */
  const battleTargets = (b: AdminBattle) =>
    shown
      .filter((id) => id !== b.eventId && nightById.has(id))
      .map((id) => ({
        night: nightName(nightById.get(id)!),
        battles: swappable
          .filter((o) => o.eventId === id)
          .sort((x, y) => x.position - y.position)
          .map((o) => ({ id: o.id, what: sidesOf(o).map((s) => name(s.id)).join(" vs ") })),
      }))
      .filter((g) => g.battles.length > 0);
  /** DJs in other battles (any night) this battle's DJ can trade places with. */
  const swapTargets = (b: AdminBattle) =>
    shown
      .filter((id) => nightById.has(id))
      .map((id) => ({
        night: nightName(nightById.get(id)!),
        djs: swappable
          .filter((o) => o.eventId === id && o.id !== b.id)
          .sort((x, y) => x.position - y.position)
          .flatMap((o) =>
            sidesOf(o).map((s) => ({
              id: s.id,
              name: name(s.id),
              night: nightName(nightById.get(id)!),
              against: opponentsOf(o, s.id),
              label: `${name(s.id)}${s.seed !== null ? ` (#${s.seed})` : ""} vs ${opponentsOf(o, s.id)}`,
            })),
          ),
      }))
      .filter((g) => g.djs.length > 0);

  const battleRow = (b: AdminBattle, i: number, count: number) => {
    const what = `${name(b.a)} vs ${name(b.b)}${b.c ? ` vs ${name(b.c)}` : ""}`;
    const night = b.eventId ? nightById.get(b.eventId) : null;
    const canMove =
      canEdit &&
      !b.winner &&
      !b.publishedAt &&
      !hasTotals(b) &&
      !hasTickets(b) &&
      !night?.published;
    return (
      <li
        key={b.id}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5"
      >
        <span className="w-6 shrink-0 text-sm font-semibold text-bone-dim">
          {i + 1}
        </span>
        <span className="min-w-0 flex-1 text-[0.9375rem] leading-snug text-bone [overflow-wrap:anywhere]">
          <span className="block">
            <span className="mr-1 text-sm font-semibold text-haze">
              #{b.seedA}
            </span>
            {name(b.a)}
          </span>
          <span className="block">
            <span className="mr-1 text-bone-dim">vs</span>
            <span className="mr-1 text-sm font-semibold text-haze">
              #{b.seedB}
            </span>
            {name(b.b)}
          </span>
          {b.c && (
            <span className="block">
              <span className="mr-1 text-bone-dim">vs</span>
              <span className="mr-1 text-sm font-semibold text-haze">
                #{b.seedC}
              </span>
              {name(b.c)}
              <span className="ml-1.5 text-sm text-bone-dim">
                · three-way
              </span>
            </span>
          )}
          {b.publishedAt && b.winner && (
            <span className="block text-sm text-acid">
              {name(b.winner)} won
            </span>
          )}
          {!b.publishedAt && b.winner && (
            <span className="block text-sm text-bone-dim">
              Winner picked, not published
            </span>
          )}
          {!b.winner && hasTotals(b) && (
            <span className="block text-sm text-bone-dim">
              Judges&apos; totals in, so it stays on this night
            </span>
          )}
          {!b.winner && !hasTotals(b) && hasTickets(b) && (
            <span className="block text-sm text-bone-dim">
              Door tickets in, so it stays on this night
            </span>
          )}
        </span>
        {canMove && (
          <details className="group/mv relative">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone-dim hover:border-bone hover:text-bone [&::-webkit-details-marker]:hidden">
              {confirmed ? "Swap" : "Move"}
            </summary>
            <div className="absolute right-0 z-20 mt-1.5 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-xl border border-bone/15 bg-panel-2 p-3 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.9)]">
              {/* Once confirmed, one DJ trades places with a DJ in another
                  battle, so every night keeps its battles. Before that a
                  battle can go anywhere. */}
              {confirmed && b.eventId ? (
                <SwapBattle
                  battleId={b.id}
                  what={what}
                  battles={battleTargets(b)}
                  all={seedAll}
                  seedNights={seedNights}
                  djs={swapDjs(b)}
                  night={night ? nightName(night) : "its night"}
                  others={swapTargets(b)}
                />
              ) : (
                <MoveBattle
                  battleId={b.id}
                  value={b.eventId}
                  nights={options}
                  confirmed={confirmed}
                  what={what}
                />
              )}
              {b.eventId && count > 1 && (
                <div className="flex flex-col gap-1">
                  <span className="text-sm text-bone-dim">
                    Order on the night
                  </span>
                  <div className="flex gap-2">
                    {i > 0 && (
                      <ActButton
                        action={shiftBattleAction}
                        fields={{ battle_id: b.id, dir: "up" }}
                        label="Earlier"
                        small
                      />
                    )}
                    {i < count - 1 && (
                      <ActButton
                        action={shiftBattleAction}
                        fields={{ battle_id: b.id, dir: "down" }}
                        label="Later"
                        small
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          </details>
        )}
      </li>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        <h3 className={H3}>
          {confirmed ? "The schedule" : "Step 2: put the battles on nights"}
        </h3>
        {!confirmed && (
          <p className="text-[0.9375rem] leading-snug text-bone">
            {plural(played.length, "battle")}: plan{" "}
            {plural(suggest, "Knockout night")} (
            {splitSizes(played.length, suggest).join(" + ")} a night).{" "}
            {upcoming.length
              ? `${upcoming.length} on the Calendar:`
              : "None on the Calendar yet."}{" "}
            {upcoming.map((n) => nightName(n)).join(", ")}
            {upcoming.length ? "." : ""}{" "}
            <Link
              href="/admin/events"
              className="text-haze underline underline-offset-2"
            >
              {upcoming.length < suggest
                ? "Add them on the Calendar"
                : "Calendar"}
            </Link>{" "}
            <span className="text-bone-dim">(type: Knockout night).</span>
          </p>
        )}
        {canEdit && !confirmed && upcoming.length > 0 && (
          <p className={HINT}>
            The site spreads the battles out for you: the top DJs are shared across the nights (no night gets all the
            best or all the lowest), and each night starts with its strongest battle. You can still move any battle below.
          </p>
        )}
        {canEdit && !confirmed && upcoming.length > 0 && (
          <ActButton
            action={splitBattles}
            fields={{}}
            label={
              anyPlaced
                ? "Spread them out again"
                : `Spread the battles across the ${plural(upcoming.length, "night")}`
            }
            pendingLabel="Splitting…"
            tone={anyPlaced ? "plain" : "primary"}
            confirm={
              anyPlaced
                ? "Spread them out again? Any battles you moved by hand go back to where the site puts them."
                : undefined
            }
          />
        )}
        {bye && (
          <p className={HINT}>
            Bye (from before byes were dropped):{" "}
            <span className="text-bone">
              #{bye.seedA} {name(bye.a)}
            </span>{" "}
            goes straight through to the Quarter Finals.
          </p>
        )}
        {confirmed && (
          <p className={HINT}>
            Confirmed {day(state.record!.confirmedAt!)}: every DJ was emailed
            their night. Swapping a DJ into another battle now emails everyone in both battles straight away.
          </p>
        )}
      </div>

      {shown.map((id) => {
        const night = nightById.get(id);
        const list = nightOrder(slots, id).map((s) => battleById.get(s.id)!);
        return (
          <section key={id} className="border-t border-bone/10">
            <div className="flex flex-wrap items-center gap-2 px-4 pt-3 sm:px-5">
              <h3 className={`${H3} min-w-0 flex-1`}>
                {night
                  ? nightName(night)
                  : "A night that isn't a Knockout night any more"}
              </h3>
              <Pill
                tone={night?.published ? "acid" : list.length ? "haze" : "dim"}
              >
                {night?.published ? "Published" : plural(list.length, "battle")}
              </Pill>
              {confirmed && night && (
                <Link
                  href={`/admin/tonight?night=${id}`}
                  className="inline-flex min-h-11 items-center text-[0.9375rem] text-haze underline underline-offset-2"
                >
                  Run the night →
                </Link>
              )}
            </div>
            {list.length === 0 ? (
              <p className={`px-4 pb-3 pt-1 sm:px-5 ${HINT}`}>
                No battles on this night.
              </p>
            ) : (
              <ol className="mt-1 divide-y divide-bone/[0.07]">
                {list.map((b, i) => battleRow(b, i, list.length))}
              </ol>
            )}
          </section>
        );
      })}

      {unscheduled.length > 0 && (
        <section className="border-t border-bone/10">
          <div className="flex flex-wrap items-center gap-2 px-4 pt-3 sm:px-5">
            <h3 className={`${H3} min-w-0 flex-1 text-gold`}>No night yet</h3>
            <Pill tone="gold">{plural(unscheduled.length, "battle")}</Pill>
          </div>
          <ol className="mt-1 divide-y divide-bone/[0.07]">
            {unscheduled.map((s, i) =>
              battleRow(battleById.get(s.id)!, i, unscheduled.length),
            )}
          </ol>
        </section>
      )}

      {!confirmed && (
        <div className="flex flex-col gap-2 border-t border-bone/10 p-4 sm:p-5">
          <h3 className={H3}>Step 3: confirm the schedule</h3>
          {!canEdit ? (
            <p className={HINT}>Confirming needs the owner account.</p>
          ) : unscheduled.length > 0 ? (
            <p className="text-[0.9375rem] text-gold">
              {plural(unscheduled.length, "battle")} still{" "}
              {unscheduled.length === 1 ? "needs" : "need"} a night. Split them,
              or move each one onto a night.
            </p>
          ) : (
            <>
              <p className={HINT}>
                Check the days above. Confirming emails all {djCount} DJs their
                night, when to be there and who they battle, and puts the
                schedule on the website.
              </p>
              <ActButton
                action={confirmSchedule}
                fields={{}}
                label="Confirm the schedule"
                pendingLabel="Confirming…"
                tone="primary"
                confirm={`Ready to send? Once you confirm, all ${djCount} DJs are emailed within the hour with their Knockout night, what time to arrive and who they're battling, and the battles go up on the website straight away. The emails can't be taken back, so check the nights and pairings look right first. Send them now?`}
              />
            </>
          )}
        </div>
      )}

      {canEdit && !confirmed && (
        <Fold
          title="Undo the lock"
          hint="Only before the schedule is confirmed and before any battle has a result."
        >
          {decided ? (
            <p className={HINT}>
              A battle already has a result or door tickets, so this stays locked.
            </p>
          ) : (
            <ActButton
              action={unlockChallengers}
              fields={{}}
              label="Unlock the battles"
              tone="danger"
              confirm="Unlock the battles? The pairings come off the website and are worked out again from the Open Decks results. Nobody is emailed."
            />
          )}
        </Fold>
      )}
    </>
  );
}
