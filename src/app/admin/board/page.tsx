import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { denverNightOf } from "@/lib/dates";
import { loadSeasonNights } from "@/lib/nights-data";
import { requestNow } from "@/lib/request-now";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { SeasonSwitch, pickSeason } from "../SeasonSwitch";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, Panel, Pill } from "../Chrome";
import { BTN_QUIET } from "../ui";
import { BoardMore } from "./BoardMore";

export const dynamic = "force-dynamic";
export const metadata = { title: "On the board", robots: { index: false } };

/**
 * Everyone drawn this season, grouped by the night they were actually drawn.
 *
 * It used to group by shared voting window and call each group "Draw N",
 * which merged several draw nights into one ("Draw 1 · 11 DJs") whenever they
 * shared a window. The night comes from when the DJ was drawn (entered_at, in
 * Denver, with the 4 AM rollover), named after the draw night on the calendar
 * when there is one.
 */
export default async function BoardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin/sign-in");
  const isSuper = Boolean(await getSuperadminUser());
  const now = await requestNow();

  const params = await searchParams;
  const season = pickSeason(params);
  const isCurrent = season === CURRENT_SEASON;
  const otherSeason = isCurrent ? CURRENT_SEASON - 1 : CURRENT_SEASON;
  // Withdrawn means off the board: either they pulled out, or they were put
  // back in the hat (Back to the hat). Season 1's record keeps them.
  const boardStatuses = (s: number) =>
    s === CURRENT_SEASON ? ["active", "eliminated"] : ["active", "eliminated", "withdrawn"];
  const returned = typeof params.returned === "string" ? params.returned.slice(0, 80) : "";

  const supabase = createSupabaseAdminClient();
  const [{ data, error }, { data: drawNights }, { count: otherCount }] = await Promise.all([
    supabase
      .from("djs")
      .select("id, slug, stage_name, photo_url, status, entered_at, created_at, voting_opens_at, voting_closes_at")
      .eq("season", season)
      .in("status", boardStatuses(season))
      .order("entered_at", { ascending: true }),
    supabase.from("events").select("label, starts_at").eq("kind", "lottery"),
    supabase
      .from("djs")
      .select("id", { count: "exact", head: true })
      .eq("season", otherSeason)
      .in("status", boardStatuses(otherSeason)),
  ]);

  const djs = data ?? [];
  const { data: tallies } = djs.length
    ? await supabase.from("vote_tallies").select("dj_id, total_votes").in("dj_id", djs.map((d) => d.id))
    : { data: [] };
  const votesFor = new Map((tallies ?? []).map((t) => [t.dj_id as string, Number(t.total_votes ?? 0)]));

  // Draw nights on the calendar, by Denver night.
  const nightName = new Map(
    (drawNights ?? []).map((n) => [denverNightOf(n.starts_at as string), n.label as string]),
  );

  const groups = new Map<string, typeof djs>();
  for (const d of djs) {
    const drawnAt = (d.entered_at ?? d.created_at) as string | null;
    const key = drawnAt ? denverNightOf(drawnAt) : "";
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }

  /*
   * The front page's nights (its Night 1 / Night 2 tabs), read the same way
   * the front page reads them. A DJ's first night is the one they were drawn
   * on. Normally one draw night here is one night there; when they don't line
   * up (a draw with no night recorded, say) it says so, because that is who
   * gets ranked against whom.
   */
  const frontNights = isCurrent
    ? (await loadSeasonNights(season, now, { client: supabase, typeNames: null })).nights
    : [];
  const firstNightOf = new Map<string, (typeof frontNights)[number]>();
  for (const n of frontNights) for (const d of n.djs) if (!firstNightOf.has(d.id)) firstNightOf.set(d.id, n);
  const drawKeyOf = new Map(
    djs.map((d) => {
      const drawnAt = (d.entered_at ?? d.created_at) as string | null;
      return [d.id as string, drawnAt ? denverNightOf(drawnAt) : ""] as const;
    }),
  );
  const frontPageNote = (key: string, list: typeof djs): string | undefined => {
    if (!frontNights.length) return undefined;
    const mine = [...new Set(list.map((d) => firstNightOf.get(d.id as string)).filter((n) => n != null))];
    if (!mine.length) return undefined;
    if (mine.length > 1) {
      return `Split across ${mine.map((n) => n.label).join(" and ")} on the front page. Check Voting if they should be together.`;
    }
    const night = mine[0]!;
    const others = night.djs.filter((d) => firstNightOf.get(d.id) === night && drawKeyOf.get(d.id) !== key).length;
    const base = night.opensAt && night.closesAt
      ? `Voting ${when(Date.parse(night.opensAt))} to ${when(Date.parse(night.closesAt))}.`
      : "No voting times yet.";
    return others
      ? `${base} Ranked with ${others} DJ${others === 1 ? "" : "s"} drawn on another night.`
      : base;
  };

  return (
    <AdminPage
      title="On the board"
      intro={
        isCurrent
          ? "Everyone drawn, by draw night. Tap More to edit a DJ. Drawn by mistake? More can put them back in the hat until their voting opens."
          : `Everyone drawn in Season ${season}, with their votes. Kept as the record.`
      }
    >
      <SeasonSwitch
        path="/admin/board"
        season={season}
        counts={{ [season]: (data ?? []).length, [otherSeason]: otherCount ?? 0 }}
        noun="DJs"
      />

      {returned && isCurrent && (
        <p
          role="status"
          className="rounded-xl border border-acid/45 bg-acid/[0.08] px-4 py-3 text-[0.9375rem] leading-snug text-acid"
        >
          ✓ {returned} is back in the hat and off the board, their votes removed. To draw them again,
          check them in on{" "}
          <Link href="/admin/signups" className="underline underline-offset-4">
            Check-in &amp; draw
          </Link>
          .
        </p>
      )}

      {error && (
        <Panel>
          <p className="text-sm text-gold">{error.message}</p>
        </Panel>
      )}
      {djs.length === 0 && !error && (
        <Panel>
          {isCurrent ? (
            <p className="text-base text-bone-dim">
              Nobody drawn yet. Draw names from{" "}
              <Link href="/admin/signups" className="inline-flex min-h-11 items-center text-gold underline underline-offset-4">
                Check-in &amp; draw
              </Link>
              .
            </p>
          ) : (
            <p className="text-base text-bone-dim">Nobody was drawn in Season {season}.</p>
          )}
        </Panel>
      )}

      {[...groups.entries()].map(([key, list]) => {
        const title = key
          ? `${nightName.get(key) ?? "Drawn"} · ${nightDay(key)}`
          : "Draw night not recorded";
        return (
          <Panel
            key={key || "none"}
            title={title}
            aside={<Pill>{`${list.length} DJ${list.length === 1 ? "" : "s"}`}</Pill>}
            hint={frontPageNote(key, list)}
            padded={false}
          >
            <ul className="divide-y divide-bone/10">
              {list.map((d) => {
                const o = d.voting_opens_at ? Date.parse(d.voting_opens_at as string) : NaN;
                const c = d.voting_closes_at ? Date.parse(d.voting_closes_at as string) : NaN;
                const voting = !Number.isFinite(o)
                  ? "No voting times yet"
                  : now < o
                    ? `Voting opens ${when(o)}`
                    : now < c
                      ? `Voting live · closes ${when(c)}`
                      : `Voting closed ${when(c)}`;
                return (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5">
                    <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-bone/15 bg-basement">
                      {d.photo_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.photo_url} alt="" className="h-full w-full object-cover" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-bone">{d.stage_name}</span>
                      <span className="block text-sm leading-snug text-bone-dim">
                        {d.status === "active" ? "In" : d.status === "eliminated" ? "Out" : "Withdrawn"}
                        {" · "}
                        {voting}
                      </span>
                    </span>
                    {isCurrent ? (
                    <BoardMore
                      djId={d.id}
                      slug={d.slug}
                      stageName={d.stage_name}
                      voteCount={votesFor.get(d.id) ?? 0}
                      canReturn={d.status === "active"}
                      isSuper={isSuper}
                    />
                    ) : (
                      <>
                        <span className="text-sm text-bone-dim">
                          {(votesFor.get(d.id) ?? 0).toLocaleString()} votes
                        </span>
                        <Link href={`/djs/${d.slug}`} target="_blank" className={BTN_QUIET}>
                          Profile ↗
                        </Link>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
    </AdminPage>
  );
}

function when(ms: number): string {
  return new Date(ms)
    .toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    .replace(":00", "");
}

/** "Wed Oct 14" for a YYYY-MM-DD night key. */
function nightDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, 12))
    .toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
    .replace(",", "");
}
