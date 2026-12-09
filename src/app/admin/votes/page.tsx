import { redirect } from "next/navigation";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { decryptEmail } from "@/lib/crypto";
import { voteDay } from "@/lib/dates";
import { loadSeasonNights } from "@/lib/nights-data";
import { requestNow } from "@/lib/request-now";
import { analyzeVotes, type VoteRow, type VoterRow } from "@/lib/vote-signals";
import { removeVote } from "../actions";
import { ConfirmForm } from "../ConfirmForm";
import { AdminPage, Panel, Pill } from "../Chrome";
import { BTN_PLAIN, H2 } from "../ui";
import { PillSubmit } from "../SubmitButton";
import { SeasonSwitch, pickSeason, seasonHref } from "../SeasonSwitch";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { seasonStart } from "@/lib/audiences";
import { allVoterActivity } from "@/lib/season-votes";
import { voterInSeason } from "@/lib/seasons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Votes", robots: { index: false } };

type Search = { range?: string; dj?: string; show?: string; week?: string; season?: string };

/**
 * The vote log.
 *
 * Two questions, in order: does anything look wrong tonight, and who voted
 * when. Signals sit at the top because that's the thing worth acting on;
 * the raw log sits below because that's the thing worth checking against.
 */
export default async function VotesPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin/sign-in");
  const isSuper = Boolean(await getSuperadminUser());

  const params = await searchParams;
  /*
   * One season at a time. A vote belongs to the season of the DJ it was cast
   * for (djs.season), so the season's DJs are read first and every vote,
   * tally and signal below is limited to them. Before this the log, the
   * leader board and the signals ran across both seasons at once.
   */
  const season = pickSeason(params);
  const isCurrent = season === CURRENT_SEASON;
  // A finished season has no votes today, so it always opens on all of it.
  const range = !isCurrent || params.range === "all" ? "all" : "today";
  const supabase = createSupabaseAdminClient();
  // Must match how `votes.vote_date` is stamped; see `voteDay`.
  const today = voteDay();

  const { data: allDjs } = await supabase
    .from("djs")
    .select("id, stage_name, status, voting_opens_at, voting_closes_at, entered_at, season")
    .order("stage_name");
  const djs = (allDjs ?? []).filter((d) => ((d.season as number | null) ?? 1) === season);
  const seasonDjIds = djs.map((d) => d.id as string);
  const otherSeason = isCurrent ? CURRENT_SEASON - 1 : CURRENT_SEASON;
  const otherDjIds = (allDjs ?? [])
    .filter((d) => ((d.season as number | null) ?? 1) === otherSeason)
    .map((d) => d.id as string);
  // `in` on an empty list is not valid; a nil id matches nothing.
  const idsOrNone = (ids: string[]) => (ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  // A DJ from the other season in the URL is ignored, not shown as empty.
  const djParam = params.dj && seasonDjIds.includes(params.dj) ? params.dj : undefined;

  let voteQuery = supabase
    .from("votes")
    .select("id, dj_id, voter_id, ip_hash, vote_date, created_at, user_agent")
    .in("dj_id", idsOrNone(seasonDjIds))
    .order("created_at", { ascending: false })
    .limit(2000);
  if (range === "today") voteQuery = voteQuery.eq("vote_date", today);
  if (djParam) voteQuery = voteQuery.eq("dj_id", djParam);

  const [{ data: votes }, { data: voters }, { data: tallies }, { count: seasonVotes }, { count: otherSeasonVotes }] =
    await Promise.all([
      voteQuery,
      supabase
        .from("voters")
        .select("id, created_at, flagged, flag_reason, created_ip_hash, email_encrypted")
        .limit(5000),
      // The standing itself, read from the tallies rather than counted from the
      // log — the log is capped and filterable, and "who is winning" must not
      // depend on either.
      supabase
        .from("vote_tallies")
        .select("dj_id, total_votes, today_votes, today_date")
        .in("dj_id", idsOrNone(seasonDjIds))
        .order("total_votes", { ascending: false }),
      // Each season's whole total, for the season buttons.
      supabase.from("votes").select("id", { count: "exact", head: true }).in("dj_id", idsOrNone(seasonDjIds)),
      supabase.from("votes").select("id", { count: "exact", head: true }).in("dj_id", idsOrNone(otherDjIds)),
    ]);

  /*
   * Weeks, so the board can be read one week at a time.
   *
   * The tallies are cumulative and the log runs across the whole season, so
   * with two weeks live "who is in the lead" mixed a finished week's 454 with
   * a week that has not started collecting. A cohort is its shared closing
   * time, the same definition used everywhere else.
   */
  const cohorts = [
    ...new Set(
      (djs ?? [])
        .map((d) => d.voting_closes_at as string | null)
        .filter((c): c is string => Boolean(c)),
    ),
  ].sort();
  /*
   * From Season 2 a "week" is a night: the same nights the front page shows
   * as tabs (`loadSeasonNights`): each calendar night with its draws or its
   * line-up, each in its own window. Only draw nights are voted on, so judged
   * nights (rounds after the draws) aren't listed. A night filter keeps only
   * the votes cast inside that night's window.
   */
  const byNight = season >= 2;
  // Draw nights only: judged nights (rounds after the draws) have no votes.
  const nights = byNight
    ? (await loadSeasonNights(season, await requestNow(), { client: supabase, typeNames: null })).nights
        .filter((n) => !n.judged)
        .map((n, i) => ({ ...n, number: i + 1 }))
    : [];
  const unit = byNight ? "Night" : "Week";
  const nightsOf = new Map<string, Set<number>>();
  for (const n of nights) for (const d of n.djs) nightsOf.set(d.id, (nightsOf.get(d.id) ?? new Set()).add(n.number));
  const weekOf = new Map(
    (djs ?? [])
      .filter((d) => d.voting_closes_at)
      .map((d) => [d.id as string, cohorts.indexOf(d.voting_closes_at as string) + 1]),
  );
  const groupCount = byNight ? nights.length : cohorts.length;
  const weekFilter =
    typeof params.week === "string" && /^\d+$/.test(params.week) ? Number(params.week) : null;
  const chosenNight = byNight && weekFilter ? (nights[weekFilter - 1] ?? null) : null;
  const inWeek = (djId: string) =>
    !weekFilter || (byNight ? Boolean(nightsOf.get(djId)?.has(weekFilter)) : weekOf.get(djId) === weekFilter);
  const inNightWindow = (v: VoteRow) => {
    if (!chosenNight?.opensAt || !chosenNight.closesAt) return true;
    const t = Date.parse(v.created_at);
    return t >= Date.parse(chosenNight.opensAt) && t < Date.parse(chosenNight.closesAt);
  };

  const voteRows = ((votes ?? []) as VoteRow[]).filter((v) => inWeek(v.dj_id) && inNightWindow(v));
  const voterRows = (voters ?? []) as VoterRow[];
  const djName = new Map((djs ?? []).map((d) => [d.id, d.stage_name]));
  const voterById = new Map(voterRows.map((v) => [v.id, v]));

  const signals = analyzeVotes(voteRows, voterRows);

  const voteById = new Map(voteRows.map((v) => [v.id, v]));

  /**
   * A signal, resolved to the people it names.
   *
   * The signals always carried `voteIds` so staff could act on them, and the
   * page never rendered them — so "10 different accounts, one identical
   * device" was an accusation with no way to see who was accused, or to
   * check it. Voiding a real vote is not recoverable, so the evidence has to
   * be on the same screen as the claim.
   */
  const emails = new Map<string, string>();
  const emailOf = (voterId: string) => {
    const known = emails.get(voterId);
    if (known) return known;
    const row = voterById.get(voterId) as (VoterRow & { email_encrypted?: string }) | undefined;
    let email = "(unknown)";
    if (row?.email_encrypted) {
      try {
        email = decryptEmail(row.email_encrypted);
      } catch {
        email = "(unreadable)";
      }
    }
    emails.set(voterId, email);
    return email;
  };
  /*
   * The network a vote came from, as a letter: "A", "B", … in the order they
   * first appear on this page. The stored value is a scrambled code that
   * changes daily; the letter keeps the one useful fact (these votes came
   * from the same connection) without showing it.
   */
  const networkLetters = new Map<string, string>();
  const networkOf = (ipHash: string | null) => {
    if (!ipHash) return "-";
    let letter = networkLetters.get(ipHash);
    if (!letter) {
      letter = letterFor(networkLetters.size);
      networkLetters.set(ipHash, letter);
    }
    return letter;
  };

  const evidenceFor = (voteIds: string[]) =>
    voteIds
      .map((id) => voteById.get(id))
      .filter((v): v is VoteRow => Boolean(v))
      .map((v) => ({
        id: v.id,
        email: emailOf(v.voter_id),
        dj: djName.get(v.dj_id) ?? "-",
        at: new Date(v.created_at).toLocaleString("en-US", {
          timeZone: "America/Denver",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }),
        network: networkOf(v.ip_hash),
        flagged: Boolean(
          voterRows.find((x) => x.id === v.voter_id)?.flagged,
        ),
      }));
  const flaggedVoteIds = new Set(
    signals.filter((s) => s.severity === "suspicious").flatMap((s) => s.voteIds),
  );

  const perDj = new Map<string, number>();
  for (const vote of voteRows) {
    perDj.set(vote.dj_id, (perDj.get(vote.dj_id) ?? 0) + 1);
  }

  // Built from the roster, not from the tallies.
  //
  // A competitor only gets a `vote_tallies` row once somebody votes for them,
  // so anyone still on nought was simply missing from this list — which is the
  // opposite of useful. Nought votes on the board is the thing worth seeing:
  // it is a competitor nobody has backed yet, and staff can act on that.
  const tallyByDj = new Map((tallies ?? []).map((t) => [t.dj_id as string, t]));

  const leaderboard = (djs ?? [])
    // Everyone competing, plus anyone knocked out who still holds votes —
    // their count is part of the record and shouldn't vanish from the log.
    .filter((d) => d.status === "active" || (tallyByDj.get(d.id)?.total_votes ?? 0) > 0)
    // And only the chosen week, when one is chosen.
    .filter((d) => inWeek(d.id as string))
    .map((d) => {
      const t = tallyByDj.get(d.id);
      return {
        id: d.id as string,
        name: d.stage_name as string,
        total: Number(t?.total_votes ?? 0),
        // today_votes is only meaningful on the day it was written.
        today: t?.today_date === today ? Number(t?.today_votes ?? 0) : 0,
        inRange: perDj.get(d.id) ?? 0,
      };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  /*
   * Who's in the lead, one board per night. Each night's DJs only ever
   * compete with each other, so a season-wide leader is a number with
   * nothing behind it. Season 1 and a single night keep one board.
   */
  const leaderGroups: { title: string; rows: typeof leaderboard }[] =
    byNight && nights.length > 0 && !weekFilter
      ? [
          ...nights
            .map((n) => ({
              title: `Who's in the lead · ${n.label} (${n.dateLabel})`,
              rows: leaderboard.filter((r) => n.djs.some((d) => d.id === r.id)),
            }))
            .reverse(),
          {
            title: "Not on a draw night yet",
            rows: leaderboard.filter((r) => !nightsOf.has(r.id)),
          },
        ].filter((g) => g.rows.length > 0)
      : [
          {
            title:
              chosenNight
                ? `Who's in the lead · ${chosenNight.label} (${chosenNight.dateLabel})`
                : "Who's in the lead",
            rows: leaderboard,
          },
        ];

  /**
   * The log, optionally narrowed to what needs eyes.
   *
   * "Flagged" here is the union of two facts: votes a signal points at, and
   * votes from any voter carrying a flag — auto-frozen clusters and manual
   * flags alike. Finding these used to mean scrolling the full log looking
   * for gold rows; on a 300-row night that is how things get missed.
   */
  const flaggedOnly = params.show === "flagged";
  const flaggedVoterIds = new Set(
    voterRows.filter((v) => v.flagged).map((v) => v.id),
  );
  const isFlaggedVote = (vote: VoteRow) =>
    flaggedVoteIds.has(vote.id) || flaggedVoterIds.has(vote.voter_id);
  const flaggedCount = voteRows.filter(isFlaggedVote).length;

  // The season's flagged accounts, counted the same way as Voters and Flagged.
  const [{ activity }, since] = await Promise.all([allVoterActivity(supabase), seasonStart()]);
  const flaggedAccounts = voterRows.filter(
    (v) => v.flagged && voterInSeason(v, activity, season, since, CURRENT_SEASON),
  );
  const flaggedAccountVotes = flaggedAccounts.reduce(
    (sum, v) => sum + (activity.get(v.id)?.get(season)?.votes ?? 0),
    0,
  );
  const logRows = flaggedOnly ? voteRows.filter(isFlaggedVote) : voteRows;

  const selectedDj = djParam ? (djName.get(djParam) ?? null) : null;
  /** This page with some filters changed; the season always carried. */
  const href = (o: { range?: string; week?: number | null; dj?: string | null; flagged?: boolean } = {}) =>
    seasonHref("/admin/votes", season, {
      range: o.range ?? range,
      week: (o.week === undefined ? weekFilter : o.week) ? String(o.week === undefined ? weekFilter : o.week) : null,
      dj: o.dj === undefined ? djParam : o.dj,
      show: (o.flagged ?? flaggedOnly) ? "flagged" : null,
    });
  const rangeHref = (dj?: string) => href({ dj: dj ?? null });

  return (
    <AdminPage
      title={!isCurrent ? "Votes" : range === "today" ? "Today's votes" : "Every vote this season"}
      intro={
        selectedDj
          ? `Showing only votes cast for ${selectedDj}.`
          : `Who's ahead, what looks off, and every vote. Season ${season} DJs only.`
      }
      width="max-w-6xl"
      action={
        <div className="flex flex-wrap gap-2">
          {/* A finished season has no "today": it shows all of it. */}
          {isCurrent && (
            <>
              <RangeTab href={href({ range: "today" })} active={range === "today"}>
                Today
              </RangeTab>
              <RangeTab href={href({ range: "all" })} active={range === "all"}>
                All season
              </RangeTab>
            </>
          )}
          {/* One tap between "everything" and "what needs eyes". Gold when
              armed, and the count shows before you commit to the filter. */}
          <a
            href={href({ flagged: !flaggedOnly })}
            aria-current={flaggedOnly ? "true" : undefined}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition-colors ${
              flaggedOnly
                ? "border-gold bg-gold text-basement"
                : "border-gold/45 text-gold hover:bg-gold/10"
            }`}
          >
            ⚑ Flagged votes
            <span className="opacity-70">{flaggedCount}</span>
          </a>
        </div>
      }
    >
      <SeasonSwitch
        path="/admin/votes"
        season={season}
        counts={{ [season]: seasonVotes ?? 0, [otherSeason]: otherSeasonVotes ?? 0 }}
        noun="votes"
        // The range chosen on this season's page comes back with you.
        keep={{ range: params.range === "all" ? "all" : null }}
      />

      <Panel
        aside={
          djParam ? (
            <a
              href={href({ dj: null, flagged: false })}
              className="inline-flex min-h-11 items-center rounded-full border border-bone/20 px-4 text-sm text-bone-dim hover:text-gold"
            >
              Clear
            </a>
          ) : null
        }
      >
        {/* Weeks first, because that is the coarser cut.
            The tallies are cumulative and the log spans the season, so with two
            weeks live the board mixed a finished week's totals with one that
            has not started collecting. */}
        {groupCount > 1 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            <a
              href={href({ week: null })}
              aria-current={!weekFilter ? "true" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm transition-colors ${
                !weekFilter
                  ? "border-haze bg-haze font-semibold text-basement"
                  : "border-bone/20 text-bone-dim hover:border-bone hover:text-bone"
              }`}
            >
              {byNight ? "Every night" : "Every week"}
            </a>
            {Array.from({ length: groupCount }, (_, i) => {
              const n = i + 1;
              const on = weekFilter === n;
              const size = byNight
                ? (nights[n - 1]?.djs.length ?? 0)
                : [...weekOf.values()].filter((w) => w === n).length;
              return (
                <a
                  key={n}
                  href={href({ week: n })}
                  aria-current={on ? "true" : undefined}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition-colors ${
                    on
                      ? "border-haze bg-haze font-semibold text-basement"
                      : "border-bone/20 text-bone-dim hover:border-bone hover:text-bone"
                  }`}
                >
                  {unit} {n}
                  <span className={on ? "opacity-70" : "opacity-60"}>{size}</span>
                </a>
              );
            })}
          </div>
        )}

        {/* A plain GET form: the filter lives in the URL, so a filtered view
            can be bookmarked, shared with the other admins, or reloaded. */}
        <form method="get" action="/admin/votes" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="range" value={range} />
          {weekFilter && <input type="hidden" name="week" value={weekFilter} />}
          {!isCurrent && <input type="hidden" name="season" value={season} />}
          <select
            name="dj"
            defaultValue={djParam ?? ""}
            aria-label="Which DJ"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-bone/15 bg-basement px-3 text-base text-bone outline-none focus:border-haze"
          >
            <option value="">Every DJ</option>
            {(djs ?? []).filter((d) => inWeek(d.id as string)).map((d) => (
              <option key={d.id} value={d.id}>
                {d.stage_name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className={BTN_PLAIN}
          >
            Show
          </button>
        </form>
      </Panel>

      <section className="grid grid-cols-3 divide-x divide-bone/10 overflow-hidden rounded-xl border border-bone/12 bg-panel">
        <Stat label="Votes" value={voteRows.length} />
        <Stat
          label="Voters"
          value={new Set(voteRows.map((v) => v.voter_id)).size}
        />
        <Stat
          label="Needs a look"
          value={signals.filter((s) => s.severity === "suspicious").length + flaggedAccounts.length}
          warn
        />
      </section>

      {leaderGroups.map(({ title, rows }) => {
        const topTotal = rows[0]?.total ?? 0;
        // Nobody has a vote yet: no places and no colours, or the first name
        // in the alphabet looks like it's winning.
        const anyVotes = topTotal > 0;
        return rows.length > 0 && (
        <Panel
          key={title}
          title={title}
          hint={
            !anyVotes
              ? "No votes yet. Tap a name for their votes once voting opens."
              : leaderGroups.length > 1
                ? "Each night ranked on its own, newest first. Tap a name for their votes."
                : "Tap a name for their votes."
          }
        >
          <ul className="-mx-2 flex flex-col">
            {rows.map((row, i) => {
              const share = topTotal ? Math.round((row.total / topTotal) * 100) : 0;
              const ranked = anyVotes && row.total > 0;
              const tone = !ranked ? "text-bone" : i === 0 ? "text-gold" : i < 3 ? "text-acid" : "text-bone";
              return (
                <li key={row.id}>
                  <a
                    href={rangeHref(row.id)}
                    className={`flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 hover:bg-basement ${
                      djParam === row.id ? "bg-basement" : ""
                    }`}
                  >
                    {anyVotes && (
                      <span className="w-7 shrink-0 text-sm tabular-nums text-bone-dim">
                        {ranked ? String(i + 1).padStart(2, "0") : ""}
                      </span>
                    )}
                    <span
                      className={`w-40 shrink-0 truncate text-sm font-medium ${tone}`}
                    >
                      {row.name}
                    </span>
                    {anyVotes && (
                    <span className="hidden h-2 flex-1 overflow-hidden rounded-full bg-basement sm:block">
                      <span
                        className={`block h-full rounded-full ${i === 0 ? "bg-gold" : "bg-haze"}`}
                        style={{ width: `${share}%` }}
                      />
                    </span>
                    )}
                    {anyVotes && (
                    <span
                      className={`ml-auto shrink-0 text-right text-sm tabular-nums sm:ml-0 sm:w-40 ${
                        row.total === 0 ? "text-bone-dim/60" : "text-bone-dim"
                      }`}
                    >
                      {row.total === 0 ? "no votes yet" : `${row.total.toLocaleString()} total`}
                      {row.today > 0 && (
                        <span className="text-acid"> · +{row.today} today</span>
                      )}
                    </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </Panel>
      );
      })}

      {/* Signals — what a human should actually look at. */}
      <section className="flex flex-col gap-2">
        <h2 className={H2}>What looks off</h2>
        {flaggedAccounts.length > 0 && (
          <a
            href={isSuper ? seasonHref("/admin/flagged", season) : undefined}
            className="flex flex-col gap-3 rounded-xl border border-gold/50 border-l-4 border-l-gold bg-gold/[0.07] p-4 sm:flex-row sm:items-center"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-gold">
                ⚑ {flaggedAccounts.length} flagged {flaggedAccounts.length === 1 ? "account" : "accounts"}
              </span>
              <span className="mt-0.5 block text-[0.9375rem] leading-snug text-bone">
                Caught as possible fake or duplicate accounts. They can&apos;t vote until someone clears them.
                {flaggedAccountVotes > 0
                  ? ` ${flaggedAccountVotes} earlier ${flaggedAccountVotes === 1 ? "vote" : "votes"} on record.`
                  : " None of them has cast a vote."}
              </span>
            </span>
            {isSuper && (
              <span className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-gold px-5 text-sm font-bold text-basement">
                Review them →
              </span>
            )}
          </a>
        )}
        {signals.length === 0 ? (
          <p className="rounded-xl border border-bone/12 bg-panel px-4 py-3 text-[0.9375rem] text-bone-dim">
            {flaggedAccounts.length > 0
              ? "Nothing else looks off: vote timing, devices and sign-ups look like real people."
              : "Nothing unusual. Timing, devices and sign-ups all look like real people."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {signals.map((signal) => (
              <li
                key={signal.id}
                className={`rounded-xl border p-4 ${
                  signal.severity === "suspicious"
                    ? "border-gold/50 bg-gold/[0.06]"
                    : "border-smoke-2 bg-smoke"
                }`}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`rounded-full px-3 py-1 text-sm font-medium ${
                      signal.severity === "suspicious"
                        ? "bg-gold text-basement"
                        : "bg-smoke-2 text-bone-dim"
                    }`}
                  >
                    {signal.severity === "suspicious" ? "Suspicious" : "Expected"}
                  </span>
                  <h3 className="text-base text-bone">{signal.title}</h3>
                  <span className="text-sm text-bone-dim font-medium">
                    {signal.voteIds.length} votes
                  </span>
                </div>
                <p className="mt-2 max-w-prose text-sm leading-relaxed text-bone-dim">
                  {signal.detail}
                </p>

                {/* The evidence, on the same screen as the claim. Collapsed so
                    the list of signals stays scannable, but one tap away —
                    nobody should be voiding a vote on a headline alone. */}
                <details className="mt-3">
                  <summary className="cursor-pointer list-none text-sm text-bone-dim underline underline-offset-4 hover:text-gold font-medium">
                    Show the {signal.voteIds.length} votes
                  </summary>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[34rem] text-left">
                      <thead>
                        <tr className="text-sm text-bone-dim font-medium">
                          <th className="py-1 pr-3 font-normal">Voter</th>
                          <th className="py-1 pr-3 font-normal">Voted for</th>
                          <th className="py-1 pr-3 font-normal">When</th>
                          <th className="py-1 pr-3 font-normal">Connection</th>
                        </tr>
                      </thead>
                      <tbody>
                        {evidenceFor(signal.voteIds).map((row) => (
                          <tr
                            key={row.id}
                            className="border-t border-bone/10 align-top font-mono text-sm"
                          >
                            <td className="break-all py-1.5 pr-3 text-bone">
                              {row.email}
                              {row.flagged && (
                                <span className="ml-2 text-gold">flagged</span>
                              )}
                            </td>
                            <td className="py-1.5 pr-3 text-bone-dim">{row.dj}</td>
                            <td className="whitespace-nowrap py-1.5 pr-3 text-bone-dim">
                              {row.at}
                            </td>
                            <td className="py-1.5 pr-3 text-bone-dim">{row.network}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-3 text-sm text-bone-dim opacity-70 font-medium">
                      {new Set(evidenceFor(signal.voteIds).map((r) => r.network)).size}{" "}
                      different connection
                      {new Set(evidenceFor(signal.voteIds).map((r) => r.network)).size === 1
                        ? ""
                        : "s"}{" "}
                      ·{" "}
                      {new Set(evidenceFor(signal.voteIds).map((r) => r.dj)).size} DJ
                      {new Set(evidenceFor(signal.voteIds).map((r) => r.dj)).size === 1
                        ? ""
                        : "s"}{" "}, many of both usually means a real crowd
                    </p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* The raw log. */}
      <section className="flex flex-col gap-2">
        <h2 className={`${H2} flex flex-wrap items-center gap-2`}>
          Every vote <Pill>{logRows.length.toLocaleString()}</Pill>
        </h2>
        <p className="max-w-prose text-sm leading-snug text-bone-dim">
          Times are Denver. Votes with the same connection letter came from the same Wi-Fi or phone network that
          day. We never see the address itself.
        </p>

        {logRows.length === 0 && (
          <p className="rounded-xl border border-bone/12 bg-panel px-4 py-3 text-[0.9375rem] text-bone-dim">
            {!isCurrent
              ? `No votes match. Try "Every ${unit.toLowerCase()}" or "Every DJ" above to see all of Season ${season}.`
              : range === "today"
                ? "No votes yet today. They appear here as people vote; tap All season to see earlier ones."
                : "No votes this season yet. They appear here as soon as someone votes for a Season " + season + " DJ."}
          </p>
        )}

        {/* Phone: one card per vote. A 46rem table on a 375px screen means
            reading the log through a letterbox, and the columns that matter
            (when, who, which DJ) are the ones that get scrolled off. */}
        <ul className="mt-1 flex flex-col gap-2 sm:hidden">
          {logRows.slice(0, 100).map((vote) => {
            const voter = voterById.get(vote.voter_id);
            const suspicious = isFlaggedVote(vote);
            return (
              <li
                key={vote.id}
                className={`rounded-xl border p-3 ${
                  suspicious ? "border-gold/50 bg-gold/[0.06]" : "border-smoke-2 bg-smoke"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[1.05rem] leading-tight text-bone">
                      {djName.get(vote.dj_id) ?? "-"}
                    </p>
                    <p className="mt-1 text-sm text-bone-dim font-medium">
                      {new Date(vote.created_at).toLocaleString("en-US", {
                        timeZone: "America/Denver",
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  {isSuper && isCurrent && (
                  <ConfirmForm
                    action={removeVote}
                    message="Remove this vote? This cannot be undone."
                    className="shrink-0"
                  >
                    <input type="hidden" name="id" value={vote.id} />
                    <PillSubmit>Remove</PillSubmit>
                  </ConfirmForm>
                  )}
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-bone/10/60 pt-3">
                  <div>
                    <dt className="text-sm text-bone-dim font-medium">
                      Voter
                    </dt>
                    <dd className="break-all text-sm text-bone">
                      {emailOf(vote.voter_id)}
                      {voter?.flagged && (
                        <span className="ml-1.5 text-gold">flagged</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-bone-dim font-medium">
                      Connection · device
                    </dt>
                    <dd className="text-sm text-bone">
                      {networkOf(vote.ip_hash)} · {deviceOf(vote.user_agent)}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>

        {/* Desktop keeps the dense table — that's what it's good for. */}
        <div className="mt-1 hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[46rem] border-collapse text-left">
            <thead>
              <tr className="border-b border-bone/10">
                {["Time", "DJ", "Voter", "Connection", "Device", ""].map((h) => (
                  <th
                    key={h}
                    className="py-2 pr-4 text-sm text-bone-dim font-medium"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logRows.slice(0, 300).map((vote) => {
                const voter = voterById.get(vote.voter_id);
                const suspicious = isFlaggedVote(vote);
                return (
                  <tr
                    key={vote.id}
                    className={`border-b border-bone/10/60 ${suspicious ? "bg-gold/[0.05]" : ""}`}
                  >
                    <td className="py-2.5 pr-4 font-mono text-sm text-bone-dim">
                      {new Date(vote.created_at).toLocaleString("en-US", {
                        timeZone: "America/Denver",
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </td>
                    <td className="py-2.5 pr-4 text-sm text-bone">
                      {djName.get(vote.dj_id) ?? "-"}
                    </td>
                    <td className="max-w-[16rem] truncate py-2.5 pr-4 text-sm text-bone-dim">
                      {emailOf(vote.voter_id)}
                      {voter?.flagged && (
                        <span className="ml-2 rounded bg-gold/20 px-1.5 py-0.5 text-gold">
                          flagged
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-sm text-bone-dim">
                      {networkOf(vote.ip_hash)}
                    </td>
                    <td className="py-2.5 pr-4 text-sm text-bone-dim">
                      {deviceOf(vote.user_agent)}
                    </td>
                    <td className="py-2.5">
                      {isSuper && isCurrent && (
                      <ConfirmForm
                        action={removeVote}
                        message="Remove this vote? This cannot be undone."
                      >
                        <input type="hidden" name="id" value={vote.id} />
                        <PillSubmit full={false}>Remove</PillSubmit>
                      </ConfirmForm>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {voteRows.length > 300 && (
          <p className="mt-3 text-sm text-bone-dim font-medium">
            Showing the 300 most recent of {voteRows.length.toLocaleString()}.
            Export the full list from Voters.
          </p>
        )}
      </section>
    </AdminPage>
  );
}

function RangeTab({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      className={`inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold transition-colors ${
        active
          ? "bg-smoke-2 text-bone"
          : "border border-bone/20 text-bone-dim hover:text-bone"
      }`}
    >
      {children}
    </a>
  );
}

function Stat({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: number;
  warn?: boolean;
}) {
  return (
    <div className="px-2 py-2.5 text-center">
      <p
        className={`text-xl font-bold leading-tight tabular-nums ${
          warn && value > 0 ? "text-gold" : "text-bone"
        }`}
      >
        {value.toLocaleString()}
      </p>
      <p className="text-sm leading-tight text-bone-dim">{label}</p>
    </div>
  );
}

/** "A", "B", … "Z", "AA", "AB", … */
function letterFor(i: number): string {
  let out = "";
  let n = i;
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** A phone or computer in plain words, from the browser's description of itself. */
function deviceOf(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  if (!ua) return "Unknown";
  if (/bot\b|crawl|spider|curl|python|node-fetch|axios|headless/i.test(ua)) return "A script, not a person";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "Windows computer";
  if (/CrOS/i.test(ua)) return "Chromebook";
  if (/Linux/i.test(ua)) return "Linux computer";
  return "Other";
}
