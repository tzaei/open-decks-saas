import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { challengerPlan } from "@/lib/challenger-data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, Panel } from "../Chrome";
import { PillSubmit } from "../SubmitButton";
import { publishNight } from "./actions";
import { ScoreSheet } from "./ScoreSheet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Scores", robots: { index: false } };

/**
 * Judge and crowd scores, entered on the night.
 *
 * Open to any admin rather than superadmin only: this is the one page a
 * manager needs in their hand while the room is full, and locking it to the
 * person who owns the site means the numbers go on paper and get typed in
 * later, which is how a score gets disputed.
 *
 * Only the two challenger nights are listed, because they are the only nights
 * whose line-up is already decided. The knockout rounds get their DJs when the
 * bracket is drawn.
 */
export default async function ScoresPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin");

  const supabase = createSupabaseAdminClient();
  const [params, plan, { data: events }] = await Promise.all([
    searchParams,
    challengerPlan(),
    supabase
      .from("events")
      .select("id, label, starts_at")
      .in("label", ["Challenger Week 1", "Challenger Week 2"])
      .order("starts_at"),
  ]);

  const nights = events ?? [];
  const wanted = typeof params.night === "string" ? params.night : null;
  const night = nights.find((n) => n.id === wanted) ?? nights[0] ?? null;

  const { data: scores, error } = night
    ? await supabase
        .from("round_scores")
        .select("dj_id, judge_1, judge_2, judge_3, crowd, guests, notes, published_at, arrived_at, no_show")
        .eq("event_id", night.id)
    : { data: [], error: null };

  const byDj = new Map((scores ?? []).map((s) => [s.dj_id as string, s]));
  const group = night?.label === "Challenger Week 2" ? "night2" : "night1";
  const field = plan.assigned
    .filter((a) => a.group === group)
    .sort((a, b) => a.stageName.localeCompare(b.stageName));

  const entered = field.filter((f) => {
    const s = byDj.get(f.id);
    return s && [s.judge_1, s.judge_2, s.judge_3, s.crowd, s.guests].some((n) => n !== null);
  }).length;
  const published = (scores ?? []).some((s) => s.published_at);
  const arrived = (scores ?? []).filter((s) => s.arrived_at).length;
  const noShows = (scores ?? []).filter((s) => s.no_show).length;

  return (
    <AdminPage
      title="Judge and crowd scores"
      intro="Enter each competitor as they come off. Three judge scores and the number of guests they brought through the door. Every row saves on its own, so two people can work down the list at once, and nothing reaches a profile until the night is published."
    >
      {error && (
        <Panel>
          <p className="text-sm text-gold">
            The scores table isn&rsquo;t there yet. Run migration 0024 and this
            page fills in.
          </p>
        </Panel>
      )}

      {nights.length === 0 && !error && (
        <Panel>
          <p className="text-sm text-bone-dim">
            No judged nights on the calendar yet.
          </p>
        </Panel>
      )}

      {nights.length > 0 && (
        <Panel>
          <div className="flex flex-wrap gap-2">
            {nights.map((n) => (
              <a
                key={n.id}
                href={`/admin/scores?night=${n.id}`}
                className={`rounded-full border px-4 py-2 text-sm font-medium ${
                  n.id === night?.id
                    ? "border-haze bg-haze/10 text-haze"
                    : "border-bone/20 text-bone-dim hover:border-bone/40"
                }`}
              >
                {n.label}
              </a>
            ))}
          </div>
        </Panel>
      )}

      {night && (
        <Panel
          title={night.label}
          hint={`${arrived} of ${field.length} here · ${entered} scored${noShows ? ` · ${noShows} no-show${noShows === 1 ? "" : "s"}` : ""}${published ? " · published" : " · not published"}`}
        >
          <ScoreSheet
            eventId={night.id}
            rows={field.map((dj) => ({
              id: dj.id,
              stageName: dj.stageName,
              score: byDj.get(dj.id) ?? null,
              here: Boolean(byDj.get(dj.id)?.arrived_at),
              noShow: Boolean(byDj.get(dj.id)?.no_show),
            }))}
          />

          {/* Publishing is the whole night at once. Four of twenty on a public
              page reads as a result, and the four at the top of a half-entered
              list have not won anything. */}
          <form action={publishNight} className="mt-6 flex flex-wrap items-center gap-4">
            <input type="hidden" name="event_id" value={night.id} />
            <input type="hidden" name="publish" value={published ? "no" : "yes"} />
            <PillSubmit
              className={`rounded-full border px-5 py-2.5 text-sm font-medium ${
                published
                  ? "border-bone/25 text-bone-dim"
                  : "border-acid/45 text-acid"
              }`}
            >
              {published ? "Unpublish this night" : "Publish this night"}
            </PillSubmit>
            <span className="text-sm text-bone-dim">
              {published
                ? "These scores are on the competitors' profiles."
                : "Nothing is on a profile until you publish."}
            </span>
          </form>
        </Panel>
      )}
    </AdminPage>
  );
}
