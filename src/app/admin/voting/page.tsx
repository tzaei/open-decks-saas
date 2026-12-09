import { redirect } from "next/navigation";

import { AdminPage, EmptyState, Panel, Pill, Row } from "../Chrome";
import { ActButton } from "../ActButton";
import { getAdminUser } from "@/lib/admin";
import { getCopy } from "@/lib/copy";
import { isSupabaseConfigured } from "@/lib/data";
import { denverNightOf, denverToday, toDenverISO } from "@/lib/dates";
import { DEFAULT_VOTE_HOURS, drawNightWindow } from "@/lib/draw-night";
import { formatDenver, hoursBetween, isoToDenverLocal } from "@/lib/denver-time";
import { requestNow } from "@/lib/request-now";
import { windowState, type WindowState } from "@/lib/rounds";
import { isMissingSchema, listRounds } from "@/lib/rounds-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { setVotingStopped } from "./actions";
import { WindowForm } from "./WindowForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Voting", robots: { index: false } };

type BoardDj = {
  id: string;
  stage_name: string;
  voting_opens_at: string | null;
  voting_closes_at: string | null;
};

type EventRow = {
  id: string;
  label: string;
  kind: string;
  starts_at: string;
  status: string;
  round_id?: string | null;
  vote_opens_at?: string | null;
  vote_closes_at?: string | null;
};

/** One line of the season's voting timeline: a draw night, or a group of drawn DJs. */
type Entry = {
  key: string;
  /** The draw night on the calendar these DJs came out of the hat on, if any. */
  night: { id: string; label: string; startsAt: string } | null;
  opens: string | null;
  closes: string | null;
  sortMs: number;
  djs: BoardDj[];
  drawnOn: { label: string; startsAt: string }[];
  /** One plain line when the night and its DJs disagree about the times. */
  mismatch?: string | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "in 5 hours", "in 3 days". */
function inTime(ms: number): string {
  const hours = Math.ceil(ms / 3_600_000);
  return hours <= 48 ? plural(hours, "hour") : plural(Math.round(hours / 24), "day");
}

/** "Wed Nov 11". */
const day = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");

const STATE_CHIP: Record<WindowState, string> = {
  unset: "border-gold/50 text-gold",
  upcoming: "border-haze/50 text-haze",
  open: "border-acid/60 bg-acid/10 text-acid",
  closed: "border-bone/20 text-bone-dim",
};

/** "Mon 12 PM", in Denver. */
const dayHour = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", hour: "numeric", minute: "2-digit" })
    .replace(":00", "")
    .replace(",", "");

function stateText(state: WindowState, opens: string | null, closes: string | null, now: number): string {
  if (state === "unset" || !opens || !closes) return "No voting times yet";
  if (state === "upcoming") return `Opens ${dayHour(opens)} (in ${inTime(Date.parse(opens) - now)})`;
  if (state === "open") return `Open now · closes ${dayHour(closes)} (${inTime(Date.parse(closes) - now)} left)`;
  return "Closed";
}

/**
 * What fans actually see for a draw night. /api/vote checks each DJ's own
 * window, so when the night's DJs carry a window that is the truth; the
 * night's own times only stand in while nobody has been drawn (or the DJs
 * have none). When the two disagree, one plain line says so.
 */
function fansWindow(e: Entry): void {
  if (!e.night) return;
  const counts = new Map<string, { opens: string; closes: string; djs: string[] }>();
  const none: string[] = [];
  for (const d of e.djs) {
    if (!d.voting_opens_at || !d.voting_closes_at) {
      none.push(d.stage_name);
      continue;
    }
    const key = `${Date.parse(d.voting_opens_at)}|${Date.parse(d.voting_closes_at)}`;
    const c = counts.get(key) ?? { opens: d.voting_opens_at, closes: d.voting_closes_at, djs: [] };
    c.djs.push(d.stage_name);
    counts.set(key, c);
  }
  const windows = [...counts.values()].sort((a, b) => b.djs.length - a.djs.length);
  const main = windows[0];
  const same = (a: string | null, b: string | null) => Boolean(a && b && Date.parse(a) === Date.parse(b));
  const nightSet = Boolean(e.opens && e.closes);
  let mismatch: string | null = null;
  if (main) {
    if (nightSet && !(same(e.opens, main.opens) && same(e.closes, main.closes))) {
      mismatch = `The night is saved as ${formatDenver(e.opens!)} → ${formatDenver(e.closes!)}, but its DJs are on the times shown above, which is what fans see. Save below to line them up.`;
    } else if (windows.length > 1) {
      const odd = windows.slice(1).flatMap((w) => w.djs);
      mismatch = `${odd.join(", ")} ${odd.length === 1 ? "has" : "have"} different times from the rest of this night. Save below to line them up.`;
    }
    e.opens = main.opens;
    e.closes = main.closes;
  }
  if (!mismatch && none.length && (main || nightSet)) {
    mismatch = `${none.join(", ")} ${none.length === 1 ? "has" : "have"} no voting times, so fans can't vote for them yet. Save below to fix it.`;
  }
  e.mismatch = mismatch;
}

/**
 * Season 2 voting: the one place its times are set.
 *
 * A DJ can be voted for only inside their own window, which /api/vote checks.
 * Fans vote only for the draw nights: each draw night owns a window, and its
 * DJs get it the moment they're drawn. Every night after the draws (the
 * scored rounds and the final) is judges only, so it has no voting times and
 * isn't listed. This page lists the draw nights in order, each with its
 * status and an Edit, and carries the switch that overrides them all.
 */
export default async function VotingPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/sign-in");

  const supabase = createSupabaseAdminClient();
  const [t, settings, board, roundList, now] = await Promise.all([
    getCopy(),
    supabase.from("settings").select("voting_open").single(),
    supabase
      .from("djs")
      .select("id, stage_name, voting_opens_at, voting_closes_at")
      .eq("season", CURRENT_SEASON)
      .eq("status", "active")
      .order("voting_opens_at", { ascending: true, nullsFirst: false })
      .order("stage_name"),
    listRounds(CURRENT_SEASON),
    requestNow(),
  ]);
  const votingOn = settings.data?.voting_open ?? true;
  const voteHours = Number(t("s2.vote_hours")) || DEFAULT_VOTE_HOURS;
  const djs = (board.data ?? []) as BoardDj[];
  const startOfToday = Date.parse(toDenverISO(`${denverToday(new Date(now))}T00:00`));

  // This season's nights. With the rounds migrations: their rounds and own
  // windows. Without them, only enough to know whether a draw night is left.
  let events: EventRow[] = [];
  {
    const full = await supabase
      .from("events")
      .select("id, label, kind, starts_at, status, round_id, vote_opens_at, vote_closes_at")
      .eq("season", CURRENT_SEASON)
      .order("starts_at");
    if (!full.error) {
      events = (full.data ?? []) as EventRow[];
    } else if (isMissingSchema(full.error)) {
      const basic = await supabase
        .from("events")
        .select("id, label, kind, starts_at, status")
        .eq("kind", "lottery")
        .gte("starts_at", new Date(startOfToday).toISOString())
        .order("starts_at");
      events = (basic.data ?? []) as EventRow[];
    }
  }
  const roundById = new Map((roundList.ready ? roundList.rounds : []).map((r) => [r.id, r]));
  const roundOf = (e: EventRow) => (e.round_id ? (roundById.get(e.round_id) ?? null) : null);
  // Only draw nights have voting. Rounds after them are judges only.
  const drawNights = events.filter(
    (e) => e.status !== "cancelled" && (roundOf(e)?.kind === "draw" || (!e.round_id && e.kind === "lottery")),
  );
  const nextDraw = drawNights.find((e) => Date.parse(e.starts_at) >= startOfToday) ?? null;

  // The draw night each DJ came out of the hat on.
  const drawnOn = new Map<string, string>();
  if (djs.length) {
    const { data } = await supabase
      .from("signups")
      .select("dj_id, drawn_event_id")
      .in(
        "dj_id",
        djs.map((d) => d.id),
      )
      .not("drawn_event_id", "is", null);
    for (const s of data ?? []) drawnOn.set(s.dj_id as string, s.drawn_event_id as string);
  }
  const eventById = new Map(events.map((e) => [e.id, e]));

  const entries: Entry[] = [];
  /*
   * Draw nights own their windows: each one on the calendar with DJs drawn on
   * it (or the next one still to come) is one entry, edited as a night. DJs
   * drawn with no night recorded are grouped by the window they carry.
   */
  const groups = new Map<string, Entry>();
  const drawNightIds = new Set(drawNights.map((e) => e.id));
  const nightEntry = (e: EventRow) => {
    let g = groups.get(e.id);
    if (!g) {
      const usual = drawNightWindow(denverNightOf(e.starts_at), voteHours);
      g = {
        key: e.id,
        night: { id: e.id, label: e.label, startsAt: e.starts_at },
        opens: e.vote_opens_at ?? null,
        closes: e.vote_closes_at ?? null,
        sortMs: Date.parse(e.vote_opens_at ?? usual.opensAt),
        djs: [],
        drawnOn: [],
      };
      groups.set(e.id, g);
    }
    return g;
  };
  if (nextDraw) nightEntry(nextDraw);
  for (const dj of djs) {
    const drawnNight = drawnOn.get(dj.id);
    if (drawnNight && drawNightIds.has(drawnNight)) {
      // Listed under its night even after moving on to a round, so the
      // night's line-up reads whole; the edit only moves the ones still on it.
      nightEntry(eventById.get(drawnNight)!).djs.push(dj);
      continue;
    }
    const key = `${dj.voting_opens_at ?? "none"}|${dj.voting_closes_at ?? "none"}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        night: null,
        opens: dj.voting_opens_at,
        closes: dj.voting_closes_at,
        sortMs: dj.voting_opens_at ? Date.parse(dj.voting_opens_at) : Number.POSITIVE_INFINITY,
        djs: [],
        drawnOn: [],
      };
      groups.set(key, g);
    }
    g.djs.push(dj);
    const ev = eventById.get(drawnOn.get(dj.id) ?? "");
    if (ev && !g.drawnOn.some((x) => x.label === ev.label && x.startsAt === ev.starts_at)) {
      g.drawnOn.push({ label: ev.label, startsAt: ev.starts_at });
    }
  }
  entries.push(...groups.values());
  for (const e of entries) fansWindow(e);
  entries.sort((a, b) => a.sortMs - b.sortMs);

  const openNow = entries.filter((x) => windowState(x.opens, x.closes, now) === "open");

  return (
    <AdminPage title="Voting" intro="Each draw night has its own voting window. Times are Denver.">
      {/* The switch that overrides every window. */}
      {votingOn ? (
        <Panel padded={false}>
          <Row
            action={
              <ActButton
                action={setVotingStopped}
                fields={{ stop: "true" }}
                label="Stop all voting now"
                pendingLabel="Stopping…"
                tone="danger"
                confirm="Stop all voting now? Nobody can vote for any DJ, whatever their window says, until you turn voting back on here."
              />
            }
          >
            <p className="flex flex-wrap items-center gap-2 text-[0.9375rem] text-bone">
              <Pill tone="acid">Voting on</Pill>
              {openNow.length > 0
                ? `Fans can vote now: ${openNow.map((x) => (x.night ? x.night.label : plural(x.djs.length, "drawn DJ"))).join(", ")}`
                : "Not open for any night right now"}
            </p>
            <p className="mt-1 text-sm text-bone-dim">Stopping closes voting for everyone, whatever the times below say.</p>
          </Row>
        </Panel>
      ) : (
        <section className="flex flex-col gap-2 rounded-xl border border-gold/50 bg-gold/[0.08] p-4">
          <p className="text-base font-semibold text-gold">All voting is stopped</p>
          <p className="text-[0.9375rem] leading-snug text-bone">
            Nobody can vote for any DJ, whatever the windows below say.
          </p>
          <div>
            <ActButton
              action={setVotingStopped}
              fields={{ stop: "false" }}
              label="Turn voting back on"
              pendingLabel="Turning on…"
              tone="primary"
              confirm="Turn voting back on? Every DJ whose window is open can be voted for straight away."
            />
          </div>
        </section>
      )}

      <Panel
        title="Draw nights"
        aside={<Pill>{entries.length}</Pill>}
        hint={`Fans vote from the Friday noon after each draw night, for ${plural(voteHours, "hour")}. The first name drawn sets it. From the Knockouts on, it's judges only.`}
        padded={false}
      >
        {board.error ? (
          <EmptyState>Can&rsquo;t read the board: {board.error.message}</EmptyState>
        ) : entries.length === 0 ? (
          <EmptyState>Nothing yet. A draw night shows up here once a name comes out of the hat.</EmptyState>
        ) : (
          <ol className="divide-y divide-bone/10">
            {entries.map((x) => (
              <TimelineEntry key={x.key} entry={x} now={now} voteHours={voteHours} />
            ))}
          </ol>
        )}
      </Panel>
    </AdminPage>
  );
}

function TimelineEntry({
  entry: x,
  now,
  voteHours,
}: {
  entry: Entry;
  now: number;
  voteHours: number;
}) {
  const state = windowState(x.opens, x.closes, now);

  const title = x.night
    ? `${x.night.label} · ${day(x.night.startsAt)}`
    : x.drawnOn.length === 1
      ? `Drawn ${day(x.drawnOn[0]!.startsAt)} · ${x.drawnOn[0]!.label}`
      : x.drawnOn.length > 1
        ? `Drawn ${x.drawnOn.map((d) => day(d.startsAt)).join(", ")}`
        : "Drawn DJs";
  return (
    <li id={x.night ? `night-${x.night.id}` : undefined} className="scroll-mt-24 px-4 py-3 sm:px-5">
      <details className="group/row">
        <summary className="flex cursor-pointer list-none items-start gap-3 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="break-words text-base text-bone">{title}</h3>
              <span
                className={`max-w-full rounded-full border px-2.5 py-0.5 text-sm font-medium leading-5 ${STATE_CHIP[state]}`}
              >
                {stateText(state, x.opens, x.closes, now)}
              </span>
            </div>
            <p className="mt-1 text-sm text-bone">
        {x.opens && x.closes
          ? `${formatDenver(x.opens)} → ${formatDenver(x.closes)} (${plural(hoursBetween(x.opens, x.closes), "hour")})`
          : x.night
            ? "No window yet. The first name drawn sets the usual one."
            : "These DJs have no voting window, so nobody can vote for them."}
            </p>
            {x.mismatch && <p className="mt-1 text-sm leading-snug text-gold">{x.mismatch}</p>}
            <p className="mt-0.5 text-sm leading-snug text-bone-dim">
              {x.djs.length
                ? `${plural(x.djs.length, "DJ")}: ${x.djs.map((d) => d.stage_name).join(", ")}`
                : "Nobody drawn yet."}
            </p>
          </div>
          <span className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone hover:border-bone">
            <span className="group-open/row:hidden">Edit</span>
            <span className="hidden group-open/row:inline">Close</span>
          </span>
        </summary>
        <div className="mt-3">
          <DrawGroupEdit group={x} voteHours={voteHours} closed={state === "closed"} />
        </div>
      </details>
    </li>
  );
}

function DrawGroupEdit({
  group: g,
  voteHours,
  closed,
}: {
  group: Entry;
  voteHours: number;
  closed: boolean;
}) {
  const local = (iso: string | number) => isoToDenverLocal(iso) ?? "";
  const usual = drawNightWindow(denverNightOf(g.night?.startsAt ?? new Date()), voteHours);
  const opens = local(g.opens ?? usual.opensAt);
  const closes = local(g.closes ?? usual.closesAt);
  if (g.night) {
    return (
      <WindowForm
        target="night"
        eventId={g.night.id}
        opens={opens}
        closes={closes}
        submitLabel={g.djs.length ? `Save for ${g.night.label} and its DJs` : `Save for ${g.night.label}`}
        warning={
          closed
            ? "This window has already closed. Changing it reopens or moves a finished vote."
            : "Only DJs still on this night's window move."
        }
      />
    );
  }
  return (
    <>
      <WindowForm
        target="board"
        ids={g.djs.map((d) => d.id)}
        opens={opens}
        closes={closes}
        submitLabel={g.djs.length === 1 ? `Move ${g.djs[0]!.stage_name}` : `Move all ${g.djs.length}`}
        warning={closed ? "This window has already closed. Changing it reopens or moves a finished vote." : undefined}
      />
      {g.djs.length > 1 && (
        <details className="mt-3 border-t border-bone/10 pt-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-[0.9375rem] text-bone-dim hover:text-gold">
            Change one DJ only
          </summary>
          <div className="mt-2 flex flex-col gap-4">
            {g.djs.map((d) => (
              <div key={d.id}>
                <p className="mb-2 text-sm text-bone">{d.stage_name}</p>
                <WindowForm
                  target="board"
                  scope="dj"
                  ids={[d.id]}
                  opens={opens}
                  closes={closes}
                  submitLabel={`Move ${d.stage_name}`}
                />
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
