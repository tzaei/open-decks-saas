import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { requestNow } from "@/lib/request-now";
import { loadAdminChallengers, type AdminBattle } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, EmptyState, Panel, Pill } from "../Chrome";
import { KnockoutChangesPanel } from "../KnockoutChangesPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Knockout nights", robots: { index: false } };

const TZ = "America/Denver";
const denverDate = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).replace(":00", "");

type Night = { id: string; label: string; startsAt: string; doorsAt: string | null; published: boolean };

/**
 * This week's Knockout night at a glance, for anyone running it: no need to go
 * through Season setup. It opens on tonight's night (else the next one, else
 * the last), with buttons for the other nights; the night's battles in order;
 * Run the battles and the Door sheet one tap away; and the "Someone can't
 * make their night?" box, open, to swap, reschedule or move anyone.
 */
export default async function KnockoutNightsPage({ searchParams }: { searchParams: Promise<{ night?: string }> }) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin/sign-in?next=/admin/knockout-nights");
  const params = await searchParams;
  const now = await requestNow();

  const [state, { data: events }] = await Promise.all([
    loadAdminChallengers(CURRENT_SEASON),
    createSupabaseAdminClient()
      .from("events")
      .select("id, label, starts_at, doors_at, status, hidden, results_published_at")
      .eq("season", CURRENT_SEASON)
      .eq("kind", "challenger")
      .neq("status", "cancelled")
      .order("starts_at"),
  ]);
  const nights: Night[] = (events ?? []).map((e) => ({
    id: e.id as string,
    label: e.label as string,
    startsAt: e.starts_at as string,
    doorsAt: (e.doors_at as string | null) ?? null,
    published: Boolean(e.results_published_at),
  }));

  if (!state.ready) {
    return (
      <AdminPage title="Knockout nights">
        <EmptyState>{state.error}</EmptyState>
      </AdminPage>
    );
  }
  if (!nights.length || !state.record?.lockedAt) {
    return (
      <AdminPage title="Knockout nights" intro="This week's Knockout night, its battles, and changes for anyone who can't make it.">
        <EmptyState>
          The Knockout battles aren&apos;t set up yet. That happens in{" "}
          <Link href="/admin/season#challenger-nights" className="underline underline-offset-2">
            Season setup
          </Link>
          .
        </EmptyState>
      </AdminPage>
    );
  }

  // Tonight's night, else the next one coming, else the last one.
  const today = denverDate(now);
  const pick =
    nights.find((n) => n.id === params.night) ??
    nights.find((n) => denverDate(Date.parse(n.startsAt)) === today) ??
    nights.find((n) => denverDate(Date.parse(n.startsAt)) > today) ??
    nights.at(-1)!;
  const name = (id: string | null) => (id ? (state.djs.get(id)?.name ?? "Unknown DJ") : "");
  const onNight = state.battles.filter((b) => b.eventId === pick.id).sort((x, y) => x.position - y.position);
  const played = onNight.filter((b) => b.b);
  const through = onNight.filter((b) => !b.b);
  const tickets = played.reduce((n, b) => n + b.ticketsA + b.ticketsB + b.ticketsC, 0);
  const isToday = denverDate(Date.parse(pick.startsAt)) === today;

  const statusOf = (b: AdminBattle) =>
    b.publishedAt && b.winner
      ? { tone: "acid" as const, text: `${name(b.winner)} won` }
      : b.winner
        ? { tone: "haze" as const, text: `${name(b.winner)} wins (not published)` }
        : b.scoreA !== null
          ? { tone: "gold" as const, text: "Scores in" }
          : b.ticketsA + b.ticketsB + b.ticketsC > 0
            ? { tone: "dim" as const, text: `${b.ticketsA + b.ticketsB + b.ticketsC} door tickets` }
            : null;

  return (
    <AdminPage title="Knockout nights" intro="Each Knockout night's battles, with Run the battles, the Door sheet and every change one tap away.">
      {/* The nights, like the front page: tap one to see it. */}
      <nav aria-label="Knockout nights" className="flex flex-wrap gap-2">
        {nights.map((n, i) => {
          const on = n.id === pick.id;
          const d = denverDate(Date.parse(n.startsAt));
          const tag = n.published ? "Results in" : d === today ? "Tonight" : d < today ? "Results to publish" : "Coming up";
          return (
            <Link
              key={n.id}
              href={`/admin/knockout-nights?night=${n.id}`}
              aria-current={on ? "page" : undefined}
              className={`flex min-h-16 min-w-[8.5rem] flex-col items-center justify-center rounded-2xl border px-3 py-2 text-center ${
                on ? "border-haze bg-haze/15" : "border-bone/20 hover:border-haze/60"
              }`}
            >
              <span className="text-xs font-semibold uppercase tracking-wide text-bone-dim">Night {i + 1}</span>
              <span className="text-base font-bold text-bone">{day(n.startsAt)}</span>
              <span className={`text-xs font-semibold ${tag === "Tonight" ? "text-haze" : "text-bone-dim"}`}>{tag}</span>
            </Link>
          );
        })}
      </nav>

      <Panel
        title={`${pick.label} · ${day(pick.startsAt)}`}
        aside={
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/admin/tonight?night=${pick.id}`}
              className="inline-flex min-h-11 items-center rounded-full bg-haze px-4 text-[0.9375rem] font-bold text-basement hover:opacity-90"
            >
              Run the battles →
            </Link>
            <Link
              href={`/admin/door?event=${pick.id}`}
              className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-4 text-[0.9375rem] font-semibold text-bone hover:border-bone"
            >
              Door tickets →
            </Link>
          </div>
        }
      >
        <p className="flex flex-wrap items-center gap-2 text-[0.9375rem] text-bone-dim">
          <span>
            Doors {clock(pick.doorsAt ?? pick.startsAt)} · {played.length} battle{played.length === 1 ? "" : "s"}
            {tickets ? ` · ${tickets} door ticket${tickets === 1 ? "" : "s"}` : ""}
          </span>
          {isToday && <Pill tone="haze">Tonight</Pill>}
          {pick.published && <Pill tone="acid">Results on the website</Pill>}
        </p>

        <ol className="mt-3 flex flex-col divide-y divide-bone/10 rounded-xl border border-bone/12">
          {played.map((b, i) => {
            const st = statusOf(b);
            const sides = [
              { id: b.a, seed: b.seedA },
              { id: b.b!, seed: b.seedB },
              ...(b.c ? [{ id: b.c, seed: b.seedC }] : []),
            ];
            return (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                <span className="w-6 shrink-0 text-sm font-semibold text-bone-dim">{i + 1}</span>
                <span className="min-w-0 flex-1 text-[0.9375rem] leading-snug text-bone">
                  {sides.map((s, k) => (
                    <span key={s.id}>
                      {k > 0 && <span className="text-bone-dim"> vs </span>}
                      <span className="text-sm font-semibold text-haze">#{s.seed}</span> {name(s.id)}
                    </span>
                  ))}
                  {b.c && <span className="ml-1.5 text-sm text-bone-dim">· three-way</span>}
                </span>
                {st && <Pill tone={st.tone}>{st.text}</Pill>}
              </li>
            );
          })}
          {through.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
              <span className="w-6 shrink-0 text-sm text-bone-dim">–</span>
              <span className="min-w-0 flex-1 text-[0.9375rem] text-bone">
                <span className="text-sm font-semibold text-haze">#{b.seedA}</span> {name(b.a)}
              </span>
              <Pill tone="acid">Straight through</Pill>
            </li>
          ))}
          {!played.length && !through.length && <li className="px-3 py-3 text-[0.9375rem] text-bone-dim">No battles on this night.</li>}
        </ol>
      </Panel>

      <KnockoutChangesPanel open board={{ eventId: pick.id }} />
    </AdminPage>
  );
}
