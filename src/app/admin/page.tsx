import { redirect } from "next/navigation";

import Link from "next/link";

import { battlesOnNight } from "@/lib/s2-challengers-data";
import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { loadAdminTodos, type Todo } from "@/lib/admin-todo";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { denverNightOf, denverToday } from "@/lib/dates";
import { loadSeasonNights } from "@/lib/nights-data";
import { requestNow } from "@/lib/request-now";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { signupsOpen } from "@/lib/signups-state";
import {
  AUTO_NAMES,
  automaticEmailsPaused,
  nextAutomaticEmails,
  type UpNext,
} from "@/lib/voting-mail";
import { AdminPage as Shell, Panel } from "./Chrome";
import { BTN_PLAIN, BTN_PRIMARY, ROW, ROWS } from "./ui";
import { Readiness } from "./Readiness";
import { entryCounts } from "./signups/counts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin", robots: { index: false } };

type Night = {
  id: string;
  label: string;
  kind: string;
  starts_at: string;
  round_id: string | null;
};

/**
 * The admin panel is the CMS — there is no second system to keep in sync.
 * Everything here reads through the service role *after* the admin check, so a
 * missing session shows the sign-in wall rather than an empty dashboard that
 * looks like data loss.
 */
export default async function AdminPage() {
  if (!isSupabaseConfigured()) {
    return (
      <Wall
        title="Not connected yet"
        body="The Supabase project hasn't been set up, so there's nothing to administer. Add the environment variables and reload."
      />
    );
  }

  const user = await getAdminUser();
  if (!user) redirect("/admin/sign-in");

  const supabase = createSupabaseAdminClient();
  // Request time, read once (the house rule for clocks in server renders).
  const nowMs = await requestNow();
  const now = new Date(nowMs);
  // The night running now: a show night runs until 4 AM Denver.
  const tonightKey = denverNightOf(now);

  /*
   * Home: today at a glance, each card one job with one button.
   *
   * Everything is the current season only. Season 1 lives in its archive.
   */
  const [
    isSuper,
    open,
    { data: signups, error },
    { data: nights },
    { data: board },
    { data: queued },
    autoNext,
    autoPaused,
    { data: switches },
    todos,
  ] = await Promise.all([
    getSuperadminUser().then(Boolean),
    signupsOpen(),
    supabase.from("signups").select("status, checked_in_at").eq("season", CURRENT_SEASON),
    // From ten hours back, so a show that started at 8 PM is still "tonight"
    // at 1 AM. Hidden nights are not on anyone's calendar.
    supabase
      .from("events")
      .select("id, label, kind, starts_at, round_id")
      .gte("starts_at", new Date(nowMs - 10 * 3_600_000).toISOString())
      .eq("hidden", false)
      .order("starts_at")
      .limit(6),
    supabase
      .from("djs")
      .select("id, voting_opens_at, voting_closes_at")
      .eq("season", CURRENT_SEASON)
      .eq("status", "active"),
    supabase
      .from("scheduled_jobs")
      .select("id, run_at, kind")
      .eq("status", "scheduled")
      .order("run_at")
      .limit(20),
    nextAutomaticEmails(supabase, nowMs, 500).catch(() => [] as UpNext[]),
    automaticEmailsPaused(supabase).catch(() => false),
    // The emergency switch on the Voting page overrides every window.
    supabase.from("settings").select("voting_open").eq("id", true).maybeSingle(),
    getSuperadminUser().then((u) => loadAdminTodos(supabase, nowMs, Boolean(u))),
  ]);
  const votingStopped = switches?.voting_open === false;

  const counts = entryCounts(
    (signups ?? []) as { status: string; checked_in_at: string | null }[],
    tonightKey,
  );

  /* ----------------------------------------------------- tonight, or next */
  const upcoming = (nights ?? []) as Night[];
  const tonight = upcoming.find((n) => denverNightOf(n.starts_at) === tonightKey) ?? null;
  const next = upcoming.find((n) => n !== tonight && Date.parse(n.starts_at) > nowMs) ?? null;

  // What kind of night each is, from its round (Season setup) or its type.
  const roundIds = [tonight?.round_id, next?.round_id].filter((x): x is string => Boolean(x));
  const { data: rounds } = roundIds.length
    ? await supabase.from("season_rounds").select("id, kind").in("id", roundIds)
    : { data: [] as { id: string; kind: string }[] };
  const roundKind = new Map((rounds ?? []).map((r) => [r.id as string, r.kind as string]));
  const typeOf = (n: Night): "scored" | "draw" | "other" => {
    const rk = n.round_id ? roundKind.get(n.round_id) : undefined;
    if (rk === "scored" || rk === "final") return "scored";
    // A Knockout night (one battle each) is run from Run the night too.
    if (n.kind === "challenger" && !rk) return "scored";
    if (rk === "draw" || n.kind === "lottery") return "draw";
    return "other";
  };

  // A Knockout night with battles on it is run battle by battle, not by the cut.
  const tonightBattles = tonight && typeOf(tonight) === "scored" ? (await battlesOnNight(tonight.id)).length : 0;
  const nightCard = tonight
    ? typeOf(tonight) === "scored"
      ? {
          label: "Tonight",
          title: tonight.label,
          body: tonightBattles
            ? `Starts ${clock(tonight.starts_at)}. Knockout night, ${tonightBattles} battle${tonightBattles === 1 ? "" : "s"}: tap each winner, then publish tonight's results.`
            : `Starts ${clock(tonight.starts_at)}. Check DJs in, score, call the cut, publish.`,
          actions: [{ href: `/admin/tonight?night=${tonight.id}`, label: "Run tonight →", primary: true }],
        }
      : typeOf(tonight) === "draw"
        ? {
            label: "Tonight",
            title: tonight.label,
            body: `Starts ${clock(tonight.starts_at)} · ${counts.inHat} waiting to be drawn · ${counts.here} checked in. Check people in as they arrive, then draw.`,
            actions: [{ href: "/admin/signups", label: "Start check-in & draw →", primary: true }],
          }
        : {
            label: "Tonight",
            title: tonight.label,
            body: `Starts ${clock(tonight.starts_at)}.`,
            actions: [{ href: "/admin/events", label: "See the calendar →" }],
          }
    : {
        label: "Today · no show",
        title: next ? `Next: ${next.label}` : "Nothing scheduled",
        body: next
          ? `${day(next.starts_at)}, ${clock(next.starts_at)} · ${fromToday(next.starts_at, now)}.${
              typeOf(next) === "scored"
                ? ""
                : typeOf(next) === "draw"
                  ? ` ${counts.inHat} waiting to be drawn so far.`
                  : ""
            }`
          : "Nothing on the calendar. Add the season's nights so the public calendar fills in.",
        // One button that names the job: get ready for the next night, on
        // the page that night is run from.
        actions: next
          ? [
              {
                href:
                  typeOf(next) === "scored"
                    ? `/admin/tonight?night=${next.id}`
                    : typeOf(next) === "draw"
                      ? "/admin/signups"
                      : "/admin/events",
                label: `Get ready for ${next.label} →`,
                primary: true,
              },
            ]
          : [{ href: "/admin/events", label: "Add the next night →", primary: true }],
      };

  /* ----------------------------------------------------------- voting */
  const onBoard = board ?? [];
  // The same nights the front page shows as tabs, read the same way.
  // Only draw nights are voted on; judged nights (rounds, the final) have no voting.
  const voteNights = (
    await loadSeasonNights(CURRENT_SEASON, nowMs, {
      client: supabase,
      typeNames: null,
    })
  ).nights.filter((n) => !n.judged);
  const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);
  const votingNow = voteNights.filter((n) => n.state === "voting");
  const nextNight = voteNights.find((n) => n.state === "upcoming" && n.djs.length > 0);
  const lastClosed = voteNights.filter((n) => n.state === "closed").at(-1);
  const djsOf = (n: { djs: unknown[] }) => `${n.djs.length} DJ${n.djs.length === 1 ? "" : "s"}`;
  const votingLine = votingStopped
    ? "All voting is stopped. Nobody can vote until it's turned back on in Voting."
    : onBoard.length === 0
      ? "Nobody on the board yet. Drawn DJs appear on the front page."
      : voteNights.length === 0
        ? "No voting window set for anyone on the board."
        : [
            ...votingNow.map((n) => `${n.label} (${n.dateLabel}) open now for ${djsOf(n)} · closes ${when(ms(n.closesAt))}`),
            ...(nextNight ? [nextNight.opensAt
                    ? `${nextNight.label} (${nextNight.dateLabel}) opens ${when(ms(nextNight.opensAt))} for ${djsOf(nextNight)}`
                    : `${nextNight.label} (${nextNight.dateLabel}): ${djsOf(nextNight)}, voting times not set`] : []),
            ...(!votingNow.length && !nextNight && lastClosed ? [`${lastClosed.label} closed ${when(ms(lastClosed.closesAt))}`] : []),
          ].join(". ");

  /* --------------------------------------------------- automatic emails */
  // The next moment something goes to drawn DJs, counted across every DJ it
  // goes to at that moment. Skipped and switched-off ones aren't "next".
  const live = autoNext.filter((u) => u.state === "scheduled" || u.state === "due" || u.state === "paused");
  const first = live[0] ?? null;
  const sameMoment = first
    ? live.filter((u) => u.kind === first.kind && u.seq === first.seq && u.at === first.at)
    : [];
  const autoBody = !first
    ? "Nothing planned. They start when a drawn DJ's voting window opens."
    : `${AUTO_NAMES[first.kind]} → ${sameMoment.length} ${first.signup ? (sameMoment.length === 1 ? "entry" : "entries") : sameMoment.length === 1 ? "DJ" : "DJs"} · ${
        first.state === "due" ? "going out within the hour" : `${when(first.at)} (sent within the hour)`
      }`;

  /* ------------------------------------------------------------ inbox */
  let waiting = 0;
  if (isSuper) {
    const { count } = await supabase
      .from("contact_messages")
      .select("*", { count: "exact", head: true })
      .eq("status", "new");
    waiting = count ?? 0;
  }

  const jobs = queued ?? [];
  // The outbox runs once an hour (at :05), so a job is only late once that
  // run has come and gone. Still "scheduled" after that, it didn't go out.
  const LATE_AFTER_MS = 75 * 60_000;
  const dueAt = (j: { run_at: unknown }) => Date.parse(j.run_at as string);
  const late = jobs.filter((j) => dueAt(j) < nowMs - LATE_AFTER_MS);
  const firstJob = jobs[0] ?? null;
  const jobsDetail = late.length
    ? `${late.length === 1 ? "Didn't go out" : `${late.length} didn't go out`} (was due ${when(dueAt(late[0]!))}) – tap to check.`
    : firstJob
      ? dueAt(firstJob) <= nowMs
        ? "Next is going out within the hour."
        : `Next goes out ${when(dueAt(firstJob))}.`
      : undefined;

  return (
    <Shell title="Home">
      <TodoList todos={todos} />

      <Readiness />

      {error && (
        <Panel title="Can't read the entries">
          <p className="text-sm leading-relaxed text-bone-dim">{error.message}</p>
        </Panel>
      )}

      <TodayCard {...nightCard} />

      <Panel title="This week" padded={false}>
        <div className={ROWS}>
          <StatusRow
            href="/admin/signups"
            label="Sign-ups"
            value={`${counts.entered} entered`}
            detail={`${counts.inHat} waiting to be drawn · ${counts.drawn} drawn · ${counts.here} here tonight · entries ${
              open ? "open" : "closed"
            }${counts.notCounted ? ` · ${counts.notCounted} declined or duplicate` : ""}`}
          />
          <StatusRow
            href="/admin/voting"
            label={votingStopped ? "Voting · stopped" : "Voting"}
            value={onBoard.length ? `${onBoard.length} on the board` : "No one drawn yet"}
            detail={votingLine}
            warn={votingStopped}
          />
          <StatusRow
            href="/admin/email/automatic"
            label="Automatic emails"
            value={autoPaused ? "Paused" : first ? `Next: ${AUTO_NAMES[first.kind]}` : "Nothing due"}
            detail={
              autoPaused
                ? `Nothing goes to drawn DJs until they're switched back on.${first ? ` Would be next: ${autoBody}` : ""}`
                : first
                  ? autoBody.replace(/^[^→]*→ /, "To ")
                  : autoBody
            }
            warn={autoPaused}
          />
          <StatusRow
            href="/admin/preview/knockouts"
            label="Knockouts"
            value="Preview the front page"
            detail="How the Knockouts tab will look once the battles are locked and confirmed. Staff only; nothing is saved."
          />
          {isSuper && (
            <StatusRow
              href="/admin/email/scheduled"
              label="Scheduled emails"
              value={jobs.length ? `${jobs.length} scheduled` : "Nothing scheduled"}
              detail={jobsDetail}
              warn={late.length > 0}
            />
          )}
          {isSuper && (
            <StatusRow
              href="/admin/inbox"
              label="Inbox"
              value={waiting ? `${waiting} waiting` : "Nothing waiting"}
              warn={waiting > 0}
            />
          )}
        </div>
      </Panel>

      <p className="text-sm text-bone-dim">Signed in as {user.email}</p>
    </Shell>
  );
}

/** "Fri, Nov 7, 12:00 PM" in Denver, or a dash. */
function when(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "Wed Nov 11" in Denver. */
function day(iso: string): string {
  return new Date(iso)
    .toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");
}

/** "8:00 PM" in Denver. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "tomorrow", "in 6 days", by Denver calendar day. */
function fromToday(iso: string, now: Date): string {
  const toUtc = (ymd: string) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  const days = Math.round((toUtc(denverToday(new Date(iso))) - toUtc(denverToday(now))) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

/** Today: the one thing to do now, with its button. */
function TodayCard({
  label,
  title,
  body,
  actions,
}: {
  label: string;
  title: string;
  body: string;
  actions: { href: string; label: string; primary?: boolean }[];
}) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-acid/35 bg-panel p-4 sm:p-5">
      <p className="text-sm font-semibold text-acid">{label}</p>
      <h2 className="font-display text-[1.75rem] leading-none text-bone">{title}</h2>
      <p className="text-[0.9375rem] leading-snug text-bone-dim">{body}</p>
      {actions.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {actions.map((a) => (
            <Link key={a.href} href={a.href} className={a.primary ? BTN_PRIMARY : BTN_PLAIN}>
              {a.label}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

/** One line of status that opens its page. */
function StatusRow({
  href,
  label,
  value,
  detail,
  warn = false,
}: {
  href: string;
  label: string;
  value: string;
  detail?: string;
  warn?: boolean;
}) {
  return (
    <Link href={href} className={`${ROW} transition-colors hover:bg-bone/[0.03]`}>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className={`text-sm ${warn ? "font-semibold text-gold" : "text-bone-dim"}`}>{label}</span>
          <span className="text-base font-semibold text-bone">{value}</span>
        </span>
        {detail && (
          <span className={`mt-0.5 block text-sm leading-snug ${warn ? "text-gold" : "text-bone-dim"}`}>{detail}</span>
        )}
      </span>
      <span
        aria-hidden="true"
        className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-bone/30 px-3 text-sm font-semibold text-bone"
      >
        Open ›
      </span>
    </Link>
  );
}

/**
 * "These need to get done": the first thing on Home, so nobody has to work
 * out what's next. Each job is one big button to the page that does it.
 */
function TodoList({ todos }: { todos: Todo[] }) {
  if (todos.length === 0) {
    return (
      <section className="flex items-center gap-3 rounded-xl border border-acid/40 bg-acid/[0.06] p-4 sm:p-5">
        <span aria-hidden="true" className="text-2xl leading-none text-acid">
          ✓
        </span>
        <p className="text-base font-semibold text-bone">All done. Nothing needs doing right now.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="todo-h" className="flex flex-col gap-3 rounded-2xl border-2 border-gold/60 bg-gold/[0.07] p-4 sm:p-5">
      <h2 id="todo-h" className="font-display text-2xl font-extrabold uppercase leading-none tracking-wide text-gold sm:text-3xl">
        {todos.length === 1 ? "This needs to get done" : `These ${todos.length} things need to get done`}
      </h2>
      <ol className="flex flex-col gap-2.5">
        {todos.map((t, i) => (
          <li key={t.key}>
            <Link
              href={t.href}
              className={`flex flex-col gap-3 rounded-xl border bg-panel p-4 transition-colors sm:flex-row sm:items-center ${
                t.urgent ? "border-gold/60 hover:border-gold" : "border-bone/20 hover:border-bone/50"
              }`}
            >
              <span className="flex min-w-0 flex-1 items-start gap-3">
                <span
                  aria-hidden="true"
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base font-bold text-basement ${
                    t.urgent ? "bg-gold" : "bg-bone"
                  }`}
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-lg font-bold leading-snug text-bone">{t.title}</span>
                  <span className="mt-0.5 block text-[0.9375rem] leading-snug text-bone-dim">{t.detail}</span>
                </span>
              </span>
              <span
                className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-5 text-[0.9375rem] font-bold text-basement ${
                  t.urgent ? "bg-gold" : "bg-haze"
                }`}
              >
                {t.cta} →
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Wall({ title, body }: { title: string; body: string }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-5 py-24 text-center">
      <h1 className="text-[length:var(--text-title)]">{title}</h1>
      <p className="mt-4 leading-relaxed text-bone-dim">{body}</p>
    </main>
  );
}
