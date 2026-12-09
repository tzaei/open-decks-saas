import { redirect } from "next/navigation";

import { ownerOnly } from "../OwnerOnly";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AdminPage, Panel } from "../Chrome";
import { WeekForm, type Week } from "./WeekForm";
import { requestNow } from "@/lib/request-now";

export const dynamic = "force-dynamic";
export const metadata = { title: "Weeks", robots: { index: false } };

/**
 * The week, as a thing staff run.
 *
 * Two decisions used to live in code and now live here. The voting window was
 * a rule computed at draw time, so moving a deadline meant editing rows by
 * hand; the bonus was a constant with $250 and a date written into it, so
 * "no bonus this week" was a deploy. Neither is a developer's call.
 *
 * Week one is not listed. It is finished, published and paid, and the only
 * thing an edit box could do to it is damage.
 */
export default async function AdminWeeksPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/weeks", "Weeks");
  if (blocked) return blocked;

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("competition_weeks")
    .select("*")
    .order("week_of");

  const weeks = (data ?? []) as Week[];
  const now = await requestNow();

  return (
    <AdminPage
      title="Weeks"
      width="max-w-4xl"
      intro="Each week runs its nights on one board. Set when voting opens and closes, and whether the week carries a bonus. Saving a changed window moves everyone competing that week onto it."
    >
      {error && (
        <Panel>
          <p className="text-sm text-bone-dim">
            The weeks table isn&rsquo;t there yet. Run migration 0020 and this
            page fills in.
          </p>
        </Panel>
      )}

      {weeks.length === 0 && !error && (
        <Panel>
          <p className="text-sm text-bone-dim">No weeks set up yet.</p>
        </Panel>
      )}

      <div className="flex flex-col gap-4">
        {weeks.map((week) => (
          <WeekForm key={week.week_of} week={week} now={now} />
        ))}
      </div>
    </AdminPage>
  );
}
