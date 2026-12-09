import { redirect } from "next/navigation";


import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { getNightTypeNames } from "@/lib/copy";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { denverToday, toDenverISO } from "@/lib/dates";
import {
  DEFAULT_ROOM,
  clockLabel,
  denverClock,
  denverDateTime,
  isNightKind,
  nightTypeLabelFor,
  roundChipAddsSomething,
  type NightTypeNames,
} from "@/lib/night-types";
import { requestNow } from "@/lib/request-now";
import { isOneNightRound } from "@/lib/rounds";
import {
  addDaysYmd,
  alignToWeekday,
  nextNightAfter,
  shortDate,
  type PlanExisting,
  type PlanRound,
} from "@/lib/season-plan";
import { ActButton } from "../ActButton";
import { saveNight } from "../actions";
import { AdminPage, EmptyState, Fold, Panel, Pill } from "../Chrome";
import { ROWS } from "../ui";
import { listRounds } from "@/lib/rounds-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { seasonStart } from "@/lib/audiences";
import { nightSeason } from "@/lib/seasons";
import { SeasonSwitch, pickSeason } from "../SeasonSwitch";
import { NightForm, NightRowActions, type NightFormValues, type RoundOption } from "./NightForm";
import { NightTypeNamesForm } from "./NightTypeNamesForm";
import { OpenPanel } from "./OpenPanel";
import { PlanSeason } from "./PlanSeason";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar", robots: { index: false } };

type NightRow = {
  id: string;
  kind: string;
  label: string;
  starts_at: string;
  doors_at: string | null;
  room: string | null;
  notes: string | null;
  hidden: boolean;
  status: string;
  round_id?: string | null;
  season?: number | null;
};

/**
 * The season a night belongs to (and so the words for its type). A night with
 * its season recorded uses it; before nights carried one (rounds not switched
 * on), a night still to come is this season's and a past one goes by its date,
 * cut at this season's first entry (seasonStart).
 */
function seasonOf(night: NightRow, upcoming: boolean, since: string | null): number {
  return upcoming ? (night.season ?? CURRENT_SEASON) : nightSeason(night, since, CURRENT_SEASON);
}

/** Chip colors by kind, so a list of nights can be scanned by type. */
const CHIP: Record<string, string> = {
  lottery: "border-haze/50 text-haze",
  challenger: "border-acid/50 text-acid",
  showdown: "border-gold/60 text-gold",
  showcase: "border-bone/40 text-bone",
  special: "border-gold/60 text-gold",
};

/**
 * The Calendar.
 *
 * Built for someone who has never opened it: see what's coming up, tap a
 * night to change it, and add a night (folded away below the list, since it
 * is the rarer job). Season 1's nights sit folded away under "Past" so they
 * don't crowd the season ahead.
 */
export default async function AdminCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser();
  if (!user) redirect("/admin/sign-in");
  const season = pickSeason(await searchParams);
  const isCurrent = season === CURRENT_SEASON;
  const since = await seasonStart();

  const supabase = createSupabaseAdminClient();
  // With round_id when rounds are switched on (migration 0037); without it
  // otherwise, so the Calendar works either way.
  const roundList = await listRounds(CURRENT_SEASON);
  const base = "id, kind, label, starts_at, doors_at, room, notes, hidden, status";
  let data: unknown[] | null = null;
  if (roundList.ready) {
    ({ data } = await supabase
      .from("events")
      .select(`${base}, round_id, season`)
      .order("starts_at", { ascending: true }));
  }
  if (!data) {
    ({ data } = await supabase.from("events").select(base).order("starts_at", { ascending: true }));
  }
  const nights = (data ?? []) as NightRow[];
  // Each round says which nights have it, so the picker can show a scored
  // round or final as taken (one night each) and the draw round as shared.
  const nightsOfRound = new Map<string, { id: string; label: string }[]>();
  for (const n of nights) {
    if (!n.round_id) continue;
    nightsOfRound.set(n.round_id, [...(nightsOfRound.get(n.round_id) ?? []), { id: n.id, label: n.label }]);
  }
  const rounds: RoundOption[] | undefined = roundList.ready
    ? roundList.rounds.map((r) => ({
        id: r.id,
        label: r.name,
        kind: r.kind,
        shared: !isOneNightRound(r.kind),
        usedBy: nightsOfRound.get(r.id) ?? [],
      }))
    : undefined;
  const roundNames = new Map((rounds ?? []).map((r) => [r.id, r.label]));
  const roundKinds = new Map((rounds ?? []).map((r) => [r.id, r.kind]));
  const [typeNames, isSuper] = await Promise.all([getNightTypeNames(), getSuperadminUser().then(Boolean)]);

  // "Coming up" starts at midnight in Denver, so tonight stays on the list
  // all night.
  const nowMs = await requestNow();
  const startOfToday = new Date(toDenverISO(`${denverToday(new Date(nowMs))}T00:00`)).getTime();
  const upcoming = nights.filter((n) => new Date(n.starts_at).getTime() >= startOfToday);
  // Past nights, one season at a time: this season's under "Past nights",
  // the other season's on its own view (?season=1).
  const allPast = nights.filter((n) => new Date(n.starts_at).getTime() < startOfToday).reverse();
  const pastIn = (s: number) => allPast.filter((n) => seasonOf(n, false, since) === s);
  const past = pastIn(season);
  const otherSeason = isCurrent ? CURRENT_SEASON - 1 : CURRENT_SEASON;
  const seasonCounts = {
    [season]: past.length + (isCurrent ? upcoming.length : 0),
    [otherSeason]: pastIn(otherSeason).length + (isCurrent ? 0 : upcoming.length),
  };
  // The same count as the "Coming up" list, with how many of those the
  // public can't see (hidden or cancelled).
  const hiddenUpcoming = upcoming.filter((n) => n.hidden).length;
  const cancelledUpcoming = upcoming.filter((n) => n.status === "cancelled" && !n.hidden).length;

  // For planning: Season setup's rounds, and the nights the plan must not
  // repeat (this season's, plus anything still to come).
  const today = denverToday(new Date(nowMs));
  const planRounds: PlanRound[] = roundList.ready
    ? roundList.rounds.map((r) => ({ id: r.id, name: r.name, kind: r.kind, position: r.position }))
    : [];
  const planExisting: PlanExisting[] = nights
    .filter((n) => n.season === CURRENT_SEASON || new Date(n.starts_at).getTime() >= startOfToday)
    .map((n) => ({
      id: n.id,
      date: denverDateTime(n.starts_at).date,
      label: n.label,
      kind: n.kind,
      roundId: n.round_id ?? null,
      cancelled: n.status === "cancelled",
    }));
  // The next Wednesday with nothing on it yet.
  const takenDates = new Set(planExisting.filter((e) => !e.cancelled).map((e) => e.date));
  let suggestedFirst = alignToWeekday(today, 3);
  while (takenDates.has(suggestedFirst)) suggestedFirst = addDaysYmd(suggestedFirst, 7);
  const seasonNightsAhead = planExisting.filter((e) => !e.cancelled && e.date >= today).length;

  // What's already planned, by stage, and how many DJs have been drawn so
  // far, for the planner's numbers.
  const mine = nights.filter((n) => n.season === CURRENT_SEASON && n.status !== "cancelled");
  const stageCounts = {
    openDecks: mine.filter((n) => n.kind === "lottery").length,
    challenger: mine.filter((n) => n.kind === "challenger" && !(n.round_id && roundKinds.get(n.round_id) !== "draw")).length,
    knockouts: mine.filter((n) => n.kind === "showdown" || (n.round_id && roundKinds.get(n.round_id) === "scored")).length,
    final: mine.filter((n) => (n.round_id && roundKinds.get(n.round_id) === "final") || (n.kind === "special" && /\bfinal\b/i.test(n.label))).length,
  };
  const { count: drawnSoFar } = await supabase
    .from("djs")
    .select("id", { count: "exact", head: true })
    .eq("season", CURRENT_SEASON)
    .in("status", ["active", "eliminated"]);
  const nothingAhead = seasonNightsAhead === 0;

  const planPanel = (
    <OpenPanel
      title="Plan the season"
      hint="Open Decks nights, then Knockout nights, the Quarter & Semi Finals and The Final Remix. The numbers are filled in: check the list, then add it."
      startOpen={nothingAhead}
    >
      {!roundList.ready ? (
        <p className="text-sm leading-relaxed text-bone-dim">{roundList.error}</p>
      ) : (
        <PlanSeason
          existing={planExisting}
          today={today}
          suggestedFirst={suggestedFirst}
          counts={stageCounts}
          drawnSoFar={drawnSoFar ?? 0}
          canSetUpRounds={isSuper}
        />
      )}
    </OpenPanel>
  );

  if (!isCurrent) {
    return (
      <AdminPage
        title="Calendar"
        intro={`Season ${season}'s nights, kept as the record.`}
      >
        <SeasonSwitch path="/admin/events" season={season} counts={seasonCounts} noun="nights" />
        <Panel padded={false}>
          {past.length === 0 ? (
            <EmptyState>No Season {season} nights on record.</EmptyState>
          ) : (
            <NightList nights={past} withYear readOnly since={since} roundNames={roundNames} roundKinds={roundKinds} typeNames={typeNames} />
          )}
        </Panel>
      </AdminPage>
    );
  }

  return (
    <AdminPage title="Calendar" intro="Every night on the public calendar. Tap a night to change it.">
      <SeasonSwitch
        path="/admin/events"
        season={season}
        counts={seasonCounts}
        noun="nights"
        note={`${upcoming.length} coming up${hiddenUpcoming > 0 ? ` · ${hiddenUpcoming} hidden from the site` : ""}${
          cancelledUpcoming > 0 ? ` · ${cancelledUpcoming} cancelled` : ""
        }`}
      />

      {nothingAhead && <Panel padded={false}>{planPanel}</Panel>}

      <Panel title="Coming up" aside={<Pill>{upcoming.length}</Pill>} padded={false}>
        {upcoming.length === 0 ? (
          <EmptyState>Nothing scheduled yet. Plan the season above, or add a night below.</EmptyState>
        ) : (
          <NightList
            nights={upcoming}
            upcoming
            since={since}
            rounds={rounds}
            roundNames={roundNames}
            roundKinds={roundKinds}
            typeNames={typeNames}
            planRounds={planRounds}
            planExisting={planExisting}
          />
        )}
      </Panel>

      {/* The occasional tools, folded into one list. */}
      <Panel padded={false}>
        <div className={ROWS}>
          {!nothingAhead && planPanel}
          <Fold title="Add a night" hint={`Next free Wednesday (${shortDate(suggestedFirst)}) as an Open Decks night, doors 8 PM at The Warehouse. Change anything.`}>
            <NightForm rounds={rounds} season={CURRENT_SEASON} typeNames={typeNames} defaultDate={suggestedFirst} />
          </Fold>
          <Fold title="Night type names" hint="What each kind of night is called, here and on the public calendar.">
            <NightTypeNamesForm names={typeNames} />
          </Fold>
          <Fold
            title={`Past Season ${season} nights`}
            hint={`${past.length} night${past.length === 1 ? "" : "s"}, not on the public calendar.`}
          >
            <div className="-m-4 sm:-m-5">
              <NightList nights={past} withYear since={since} rounds={rounds} roundNames={roundNames} roundKinds={roundKinds} typeNames={typeNames} />
            </div>
          </Fold>
        </div>
      </Panel>
    </AdminPage>
  );
}

function NightList({
  nights,
  withYear = false,
  upcoming = false,
  readOnly = false,
  since,
  rounds,
  roundNames,
  roundKinds,
  typeNames,
  planRounds = [],
  planExisting = [],
}: {
  nights: NightRow[];
  withYear?: boolean;
  upcoming?: boolean;
  /** A finished season's nights: shown, not editable. */
  readOnly?: boolean;
  /** This season's first entry, for nights that record no season. */
  since: string | null;
  rounds?: RoundOption[];
  roundNames: Map<string, string>;
  roundKinds: Map<string, RoundOption["kind"]>;
  typeNames: NightTypeNames;
  /** For "Add the next one", on this season's nights still to come. */
  planRounds?: PlanRound[];
  planExisting?: PlanExisting[];
}) {
  return (
    <ul className="divide-y divide-bone/10">
      {nights.map((night) => {
        const season = seasonOf(night, upcoming, since);
        const typeLabel = chipLabel(night, season, typeNames, roundKinds);
        const head = (
          <>
              <span className="w-12 shrink-0 text-center leading-tight">
                <span className="block text-sm text-bone-dim">
                  {new Date(night.starts_at).toLocaleString("en-US", {
                    timeZone: "America/Denver",
                    weekday: "short",
                  })}
                </span>
                <span className="block text-base font-semibold text-bone">
                  {new Date(night.starts_at).toLocaleString("en-US", {
                    timeZone: "America/Denver",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
                {withYear && (
                  <span className="block font-mono text-sm text-bone-dim">
                    {new Date(night.starts_at).toLocaleString("en-US", {
                      timeZone: "America/Denver",
                      year: "numeric",
                    })}
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold text-bone">{night.label}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2 py-0 text-sm font-medium leading-6 ${
                      CHIP[night.kind] ?? CHIP.special
                    }`}
                  >
                    {typeLabel}
                  </span>
                  {night.round_id &&
                    roundNames.has(night.round_id) &&
                    roundChipAddsSomething(
                      roundNames.get(night.round_id) ?? "",
                      typeLabel,
                      night.label,
                    ) && (
                    <span className="rounded-full border border-haze/40 bg-haze/10 px-2 py-0 text-sm font-medium leading-6 text-haze">
                      {roundNames.get(night.round_id)}
                    </span>
                  )}
                  {night.hidden && (
                    <span className="rounded-full bg-bone/10 px-2 py-0 text-sm font-medium leading-6 text-bone-dim">
                      Hidden
                    </span>
                  )}
                  {night.status === "cancelled" && (
                    <span className="rounded-full bg-bone/10 px-2 py-0 text-sm font-medium leading-6 text-bone-dim">
                      Cancelled
                    </span>
                  )}
                  <span className="text-sm text-bone-dim">
                    Doors {denverClock(night.doors_at ?? night.starts_at)}
                    {night.room && night.room !== DEFAULT_ROOM ? ` · ${night.room}` : ""}
                  </span>
                </span>
              </span>
          </>
        );
        if (readOnly) {
          return (
            <li key={night.id} className="flex min-h-14 items-center gap-3 px-4 py-2.5 sm:px-5">
              {head}
            </li>
          );
        }
        return (
        <li key={night.id}>
          <details className="group/row">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-bone/[0.03] sm:px-5 [&::-webkit-details-marker]:hidden">
              {head}
              <span className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone group-open/row:hidden">
                Edit
              </span>
              <span className="hidden min-h-11 shrink-0 items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone group-open/row:inline-flex">
                Close
              </span>
            </summary>
            <div className="border-t border-bone/10 bg-basement/40 p-4 sm:p-5">
              {/* Rounds are this season's: a night from another season gets no picker. */}
              <NightForm
                night={toFormValues(night)}
                season={season}
                typeNames={typeNames}
                rounds={night.season === undefined || night.season === null || night.season === CURRENT_SEASON ? rounds : undefined}
              />
              {upcoming && season === CURRENT_SEASON && (
                <AddNextOne night={night} rounds={rounds} planRounds={planRounds} planExisting={planExisting} />
              )}
              <NightRowActions id={night.id} label={night.label} hidden={night.hidden} />
            </div>
          </details>
        </li>
        );
      })}
    </ul>
  );
}

/**
 * "Add the next one": the same weekday a week on (or the next free week),
 * same times and room, the next name in sequence and the right round. Goes
 * through saveNight, so it is checked and logged like any other new night.
 */
function AddNextOne({
  night,
  rounds,
  planRounds,
  planExisting,
}: {
  night: NightRow;
  rounds?: RoundOption[];
  planRounds: PlanRound[];
  planExisting: PlanExisting[];
}) {
  const starts = denverDateTime(night.starts_at);
  const doors = denverDateTime(night.doors_at ?? night.starts_at);
  const next = nextNightAfter(
    { date: starts.date, label: night.label, kind: night.kind, roundId: night.round_id ?? null },
    planRounds,
    planExisting,
  );
  // Nothing left to add after this one: say nothing rather than explain why.
  if (!next) return null;
  const what = `${next.label} · ${shortDate(next.date)} · doors ${clockLabel(doors.time)}${next.roundName ? ` · ${next.roundName}` : ""}`;
  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-bone/10 pt-3">
      <p className="text-sm text-bone-dim">
        Next one: <span className="text-bone">{what}</span>
      </p>
      <div>
        <ActButton
          action={saveNight}
          fields={{
            date: next.date,
            kind: next.kind,
            label: next.label,
            doors: doors.time,
            starts: starts.time,
            room: night.room ?? DEFAULT_ROOM,
            // Only when rounds are switched on (the form sends the same).
            ...(rounds ? { round_id: next.roundId ?? "" } : {}),
          }}
          label="Add the next one"
          pendingLabel="Adding…"
          confirm={`Add “${next.label}” on ${shortDate(next.date)}? It goes on the public calendar straight away.`}
        />
      </div>
    </div>
  );
}

/**
 * The type chip for a night. On a Season 2 night stored as the final's kind,
 * it only says "Final" when the night really is the final (its round is the
 * final, or, with no round, its name says so); a party or other one-off
 * night saved with that kind reads as a special night instead.
 */
function chipLabel(
  night: NightRow,
  season: number,
  typeNames: NightTypeNames,
  roundKinds: Map<string, RoundOption["kind"]>,
): string {
  const label = nightTypeLabelFor(night.kind, season, typeNames);
  if (season < 2 || night.kind !== "special") return label;
  const roundKind = night.round_id ? roundKinds.get(night.round_id) : undefined;
  const isFinal = roundKind ? roundKind === "final" : /\bfinal\b/i.test(night.label);
  return isFinal ? label : nightTypeLabelFor("showcase", season, typeNames);
}

function toFormValues(night: NightRow): NightFormValues {
  const starts = denverDateTime(night.starts_at);
  const doors = denverDateTime(night.doors_at ?? night.starts_at);
  return {
    id: night.id,
    kind: isNightKind(night.kind) ? night.kind : "special",
    label: night.label,
    date: starts.date,
    doors: doors.time,
    starts: starts.time,
    room: night.room ?? DEFAULT_ROOM,
    notes: night.notes ?? "",
    hidden: night.hidden,
    roundId: night.round_id ?? "",
  };
}
