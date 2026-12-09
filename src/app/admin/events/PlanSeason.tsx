"use client";

import { startTransition, useActionState, useState } from "react";

import { DEFAULT_DOORS, DEFAULT_STARTS, clockLabel } from "@/lib/night-types";
import {
  DEFAULT_DRAWN_PER_NIGHT,
  DEFAULT_FINALISTS,
  MAX_FINALISTS,
  MIN_FINALISTS,
  STAGE_WORDS,
  WEEKDAYS,
  alignToWeekday,
  formatProblems,
  planFormat,
  pointsNightName,
  shortDate,
  suggestChallengerNights,
  suggestKnockouts,
  weekdayOfYmd,
  type FormatNight,
  type PlanExisting,
} from "@/lib/season-plan";
import { createSeasonPlan, type PlanResult } from "./plan-actions";

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze";

const toInt = (v: string, min: number, max: number, fallback: number) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What's already on this season's calendar, by stage. */
export type StageCounts = { openDecks: number; challenger: number; knockouts: number; final: number };

/**
 * Plan the season, in the owner's format, one screen, sensible numbers
 * already in so a single tap works:
 *
 *   1. Open Decks nights: how many more (named on from the ones held).
 *   2. Knockout nights: how many (2 or 3, suggested from the DJs expected).
 *   3. Quarter & Semi Finals: how many nights, and how many go through each.
 *   4. The Final Remix: and how many play it.
 *
 * Then the full list of dates and names, which can be tweaked (date, name),
 * and one "Add these N nights to the calendar". Dates already taken are
 * stepped over, never doubled. Whatever Season setup needs is made too.
 */
export function PlanSeason({
  existing,
  today,
  suggestedFirst,
  counts,
  drawnSoFar,
  canSetUpRounds,
}: {
  /** This season's nights, and anything else still to come. */
  existing: PlanExisting[];
  /** Denver's date today, "YYYY-MM-DD". */
  today: string;
  /** The next free Wednesday. */
  suggestedFirst: string;
  counts: StageCounts;
  /** DJs drawn so far this season. */
  drawnSoFar: number;
  /** The owner account: the Quarter & Semi Finals and The Final Remix need Season setup. */
  canSetUpRounds: boolean;
}) {
  const [firstDate, setFirstDate] = useState(suggestedFirst);
  const [weekday, setWeekday] = useState(3);
  const [doors, setDoors] = useState(DEFAULT_DOORS);
  const [starts, setStarts] = useState(DEFAULT_STARTS);
  const [hidden, setHidden] = useState(false);

  const perNight = counts.openDecks > 0 && drawnSoFar > 0 ? Math.round(drawnSoFar / counts.openDecks) : DEFAULT_DRAWN_PER_NIGHT;
  const [more, setMore] = useState(String(Math.max(0, 4 - counts.openDecks)));
  const moreN = toInt(more, 0, 20, 0);
  const expected = drawnSoFar + moreN * perNight;
  const [finalists, setFinalists] = useState(String(DEFAULT_FINALISTS));
  const finalN = toInt(finalists, MIN_FINALISTS, MAX_FINALISTS, DEFAULT_FINALISTS);
  const [challengers, setChallengers] = useState<string | null>(null);
  const challengerN = challengers === null ? Math.max(0, suggestChallengerNights(expected) - counts.challenger) : toInt(challengers, 0, 6, 0);
  const [koCounts, setKoCounts] = useState<string[] | null>(null);
  const koDefault = counts.knockouts > 0 ? [] : suggestKnockouts(expected, finalN).map(String);
  const kos = (koCounts ?? koDefault).map((v, i, all) => (i === all.length - 1 ? finalN : toInt(v, 1, 200, 12)));
  const [withFinal, setWithFinal] = useState(counts.final === 0);

  const [edits, setEdits] = useState<Record<string, { date?: string; label?: string }>>({});
  const base = planFormat({
        firstDate,
        weekday,
        openDecks: moreN,
        challengerNights: challengerN,
        knockouts: canSetUpRounds ? kos : [],
        final: canSetUpRounds && withFinal,
        existing,
        existingOpenDecks: counts.openDecks,
        existingChallenger: counts.challenger,
        existingKnockouts: counts.knockouts,
      });
  const nights: FormatNight[] = base.map((n) => ({ ...n, ...edits[`${n.stage}:${n.label}`] }));
  const problems = formatProblems(nights, existing, today);
  const timesOk = Boolean(doors && starts && starts >= doors);

  const [result, create, pending] = useActionState<PlanResult, FormData>(async (prev, data) => {
    const r = await createSeasonPlan(prev, data);
    if (r?.ok) setEdits({});
    return r;
  }, null);

  const setKo = (i: number, v: string) => {
    const list = [...(koCounts ?? koDefault)];
    list[i] = v;
    setKoCounts(list);
  };
  const setKoNights = (n: number) => {
    const list = [...(koCounts ?? koDefault)];
    while (list.length < n) list.splice(Math.max(0, list.length - 1), 0, String(Math.max(finalN + 1, 12)));
    setKoCounts(list.slice(Math.max(0, list.length - n)));
  };

  // Each stage's colour, used on its card and on its nights in the list.
  const dates = (stage: string) => nights.filter((n) => n.stage === stage && n.date).map((n) => shortDate(n.date));
  const hasFinalStage = canSetUpRounds && counts.final === 0;

  return (
    <div className="flex flex-col gap-6">
      {/* ------------------------------------------------ 1. when */}
      <section className="flex flex-col gap-3">
        <StepHead n={1} title="When does it start?" />
        <div className="flex flex-col gap-3 rounded-xl border border-bone/12 bg-basement/40 p-4 sm:flex-row sm:items-end sm:gap-5">
          <label className="flex min-w-0 flex-col gap-1.5 sm:w-60">
            <span className="text-sm font-medium text-bone-dim">First new night</span>
            <input
              type="date"
              value={firstDate}
              min={today}
              onChange={(e) => {
                setFirstDate(e.target.value);
                if (e.target.value) setWeekday(weekdayOfYmd(e.target.value));
              }}
              className={input}
            />
          </label>
          <p className="text-[0.9375rem] leading-snug text-bone sm:pb-2.5">
            Every <span className="font-semibold">{WEEKDAYS[weekday]}</span> after that · doors{" "}
            <span className="font-semibold">{clockLabel(doors)}</span>, show{" "}
            <span className="font-semibold">{clockLabel(starts)}</span>
          </p>
        </div>
        <details className="group/t">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm text-bone-dim hover:text-bone [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="transition-transform group-open/t:rotate-90">›</span>
            Change the night of the week or the times
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-bone-dim">Night of the week</span>
              <select
                value={weekday}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  setWeekday(d);
                  if (firstDate) setFirstDate(alignToWeekday(firstDate, d));
                }}
                className={input}
              >
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}s
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-bone-dim">Doors open</span>
              <input type="time" value={doors} onChange={(e) => setDoors(e.target.value)} className={input} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-bone-dim">Show starts</span>
              <input type="time" value={starts} onChange={(e) => setStarts(e.target.value)} className={input} />
              {!timesOk && <span className="text-sm text-gold">The show can&apos;t start before doors.</span>}
            </label>
          </div>
        </details>
      </section>

      {/* ------------------------------------------------ 2. how many */}
      <section className="flex flex-col gap-3">
        <StepHead n={2} title="How many of each?" sub="The numbers are already filled in. Change any of them with − and +." />
        <div className="grid gap-3 lg:grid-cols-2">
          <StageCard
            tone="haze"
            n={1}
            title="Open Decks nights"
            note={counts.openDecks ? `${plural(counts.openDecks, "night")} already held. Names carry on from there.` : "DJs drawn from the hat, fans vote."}
            dates={dates("open_decks")}
          >
            <Stepper label="More nights" value={moreN} min={0} max={20} onChange={(v) => setMore(String(v))} />
          </StageCard>

          <StageCard
            tone="acid"
            n={2}
            title="Knockout nights"
            note={`Every DJ still in plays one battle. About ${expected} DJs by then (${drawnSoFar} so far), so ${suggestChallengerNights(expected)} nights is about right.`}
            dates={dates("challenger")}
          >
            <Stepper label="Nights" value={challengerN} min={0} max={6} onChange={(v) => setChallengers(String(v))} />
          </StageCard>

          <StageCard
            tone="gold"
            n={3}
            title="Quarter & Semi Finals"
            note="Judges' points only. The top scores go through each night."
            dates={dates("knockout")}
          >
            {!canSetUpRounds ? (
              <p className="text-sm text-bone-dim">Only the owner account can set up the Quarter & Semi Finals.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                <Stepper label="Nights" value={kos.length} min={0} max={6} onChange={(v) => setKoNights(v)} />
                {kos.map((g, i) =>
                  i === kos.length - 1 ? (
                    <p key={i} className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-lg bg-bone/[0.04] px-3 text-[0.9375rem] text-bone">
                      <span className="font-semibold">{pointsNightName(i, kos.length, counts.knockouts)}</span>
                      <span className="text-bone-dim">→ top {finalN} play The Final Remix</span>
                    </p>
                  ) : (
                    <Stepper
                      key={i}
                      label={`${pointsNightName(i, kos.length, counts.knockouts)} → top`}
                      after="go through"
                      value={toInt((koCounts ?? koDefault)[i] ?? String(g), 1, 200, g)}
                      min={finalN + 1}
                      max={200}
                      onChange={(v) => setKo(i, String(v))}
                    />
                  ),
                )}
              </div>
            )}
          </StageCard>

          <StageCard
            tone="bone"
            n={4}
            title="The Final Remix"
            note={counts.final ? "Already on the calendar." : "The judges crown one winner."}
            dates={dates("final")}
          >
            {hasFinalStage && (
              <div className="flex flex-col gap-2.5">
                <Stepper
                  label="Finalists"
                  value={finalN}
                  min={MIN_FINALISTS}
                  max={MAX_FINALISTS}
                  onChange={(v) => setFinalists(String(v))}
                />
                <label className="flex min-h-11 items-center gap-3 text-[0.9375rem] text-bone">
                  <input type="checkbox" checked={withFinal} onChange={(e) => setWithFinal(e.target.checked)} className="h-5 w-5 accent-haze" />
                  Put it on the calendar now
                </label>
              </div>
            )}
          </StageCard>
        </div>
      </section>

      {/* ------------------------------------------------ 3. check and add */}
      <section className="flex flex-col gap-3">
        <StepHead
          n={3}
          title={nights.length ? `Check the ${plural(nights.length, "date")}` : "Check the dates"}
          sub={nights.length ? "Tap a date or a name to change it." : undefined}
        />
        {nights.length === 0 ? (
          <p className="rounded-xl border border-bone/12 px-4 py-3 text-[0.9375rem] text-bone-dim">Nothing to add with those numbers.</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!window.confirm(`Add these ${nights.length} nights to the calendar? They show on the website${hidden ? " later (hidden for now)" : " straight away"}. Nobody is emailed.`)) return;
              const data = new FormData();
              data.set(
                "nights",
                JSON.stringify(
                  nights.map((n) => ({ date: n.date, label: n.label, stage: n.stage, index: n.knockout?.index, goThrough: n.knockout?.goThrough })),
                ),
              );
              data.set("doors", doors);
              data.set("starts", starts);
              if (hidden) data.set("hidden", "on");
              startTransition(() => create(data));
            }}
            className="flex flex-col gap-4"
          >
            <ol className="flex flex-col gap-2">
              {nights.map((n) => {
                const key = `${n.stage}:${base.find((b) => b.key === n.key)!.label}`;
                const problem = problems.get(n.key);
                const tone = TONE[STAGE_TONE[n.stage] ?? "bone"];
                return (
                  <li
                    key={n.key}
                    className={`rounded-xl border border-l-4 bg-basement/40 py-2.5 pl-3.5 pr-3 ${tone.edge} ${
                      problem ? "border-gold/60" : "border-bone/12"
                    }`}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                      <span className={`text-xs font-bold uppercase tracking-wide sm:w-40 sm:shrink-0 ${tone.text}`}>
                        {STAGE_WORDS[n.stage]}
                        {n.knockout ? <span className="block font-medium normal-case tracking-normal text-bone-dim">top {n.knockout.goThrough} go through</span> : null}
                      </span>
                      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)]">
                        <input
                          type="date"
                          value={n.date}
                          min={today}
                          aria-label={`Date for ${n.label}`}
                          onChange={(e) => setEdits((x) => ({ ...x, [key]: { ...x[key], date: e.target.value } }))}
                          className={input}
                        />
                        <input
                          value={n.label}
                          maxLength={80}
                          aria-label={`Name for ${n.label}`}
                          onChange={(e) => setEdits((x) => ({ ...x, [key]: { ...x[key], label: e.target.value } }))}
                          className={input}
                        />
                      </div>
                    </div>
                    {problem && <p className="mt-1.5 text-sm text-gold">{problem}</p>}
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-col gap-3 rounded-xl border border-haze/40 bg-haze/[0.06] p-4">
              <label className="flex min-h-10 items-center gap-3 text-[0.9375rem] text-bone">
                <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="h-5 w-5 accent-haze" />
                Keep them off the public calendar for now
              </label>
              <button
                type="submit"
                disabled={pending || problems.size > 0 || !timesOk}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-haze px-6 text-base font-bold text-basement transition-opacity disabled:opacity-50 sm:w-auto sm:self-start"
              >
                {pending ? "Adding…" : `Add ${plural(nights.length, "night")} to the calendar`}
              </button>
              {problems.size > 0 && <p className="text-sm text-gold">Fix the {problems.size === 1 ? "date" : "dates"} marked in gold first.</p>}
              {!timesOk && <p className="text-sm text-gold">Fix the show time in step 1 first.</p>}
              <p className="text-sm text-bone-dim">Nobody is emailed. You can change or cancel any night after.</p>
            </div>
          </form>
        )}

        {result && (
          <p role="status" className={`text-[0.9375rem] leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
            {result.message}
          </p>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------- pieces */

type Tone = "haze" | "acid" | "gold" | "bone";
const TONE: Record<Tone, { text: string; badge: string; edge: string; card: string }> = {
  haze: { text: "text-haze", badge: "bg-haze text-basement", edge: "!border-l-haze", card: "border-haze/35" },
  acid: { text: "text-acid", badge: "bg-acid text-basement", edge: "!border-l-acid", card: "border-acid/35" },
  gold: { text: "text-gold", badge: "bg-gold text-basement", edge: "!border-l-gold", card: "border-gold/35" },
  bone: { text: "text-bone", badge: "bg-bone text-basement", edge: "!border-l-bone", card: "border-bone/30" },
};
const STAGE_TONE: Record<string, Tone> = { open_decks: "haze", challenger: "acid", knockout: "gold", final: "bone" };

function StepHead({ n, title, sub }: { n: number; title: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-bone-dim">Step {n}</p>
      <h3 className="text-lg font-bold leading-snug text-bone">{title}</h3>
      {sub && <p className="text-sm leading-snug text-bone-dim">{sub}</p>}
    </div>
  );
}

function StageCard({
  tone,
  n,
  title,
  note,
  dates,
  children,
}: {
  tone: Tone;
  n: number;
  title: string;
  note: string;
  dates: string[];
  children: React.ReactNode;
}) {
  const t = TONE[tone];
  return (
    <div className={`flex flex-col gap-3 rounded-xl border bg-basement/40 p-4 ${t.card}`}>
      <div className="flex items-start gap-3">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${t.badge}`}>{n}</span>
        <div className="min-w-0">
          <p className={`text-base font-bold leading-7 ${t.text}`}>{title}</p>
          <p className="text-sm leading-snug text-bone-dim">{note}</p>
        </div>
      </div>
      {children}
      {dates.length > 0 && (
        <p className="text-sm leading-snug text-bone-dim">
          <span className="text-bone">{dates.length === 1 ? "Date:" : "Dates:"}</span> {dates.join(" · ")}
        </p>
      )}
    </div>
  );
}

/** − 3 +: big buttons, no typing, can't go out of range. */
function Stepper({
  label,
  after,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  after?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const btn =
    "flex h-11 w-11 items-center justify-center rounded-full border border-bone/25 text-xl font-bold text-bone transition-colors hover:border-bone/60 disabled:opacity-30";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-[0.9375rem] font-medium text-bone">{label}</span>
      <div className="flex items-center gap-2" role="group" aria-label={label}>
        <button type="button" aria-label="One fewer" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className={btn}>
          −
        </button>
        <span aria-live="polite" className="min-w-10 text-center text-2xl font-bold tabular-nums text-bone">
          {value}
        </span>
        <button type="button" aria-label="One more" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className={btn}>
          +
        </button>
      </div>
      {after && <span className="text-[0.9375rem] text-bone-dim">{after}</span>}
    </div>
  );
}
