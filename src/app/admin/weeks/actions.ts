"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { toDenverISO } from "@/lib/dates";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Staff control of a week.
 *
 * Both things this edits were previously decided in code: the voting window
 * came out of a rule nobody could see, and the bonus was a constant with the
 * amount and the eligible night written into it. Neither is a developer's
 * decision. A week is the venue's to run, so the window and the bonus are
 * fields, and changing one does not need a deploy.
 *
 * Saving a window pushes it onto the competitors in that week, because a row
 * that says one thing while the board runs another is worse than no control at
 * all. Everything is written to the audit log: moving a deadline changes who
 * wins, and that should never be an untraceable edit.
 */
export async function saveWeek(form: FormData): Promise<void> {
  const admin = await getSuperadminUser();
  if (!admin) return;

  const weekOf = String(form.get("week_of") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekOf)) return;

  const opensLocal = String(form.get("voting_opens_at") ?? "").trim();
  const closesLocal = String(form.get("voting_closes_at") ?? "").trim();
  if (!opensLocal || !closesLocal) return;

  // Typed as venue time, stored as UTC. Without this every deadline staff set
  // would land six hours out, which is the whole reason `toDenverISO` exists.
  const opens = toDenverISO(opensLocal);
  const closes = toDenverISO(closesLocal);

  if (new Date(closes).getTime() <= new Date(opens).getTime()) {
    throw new Error("Voting has to close after it opens.");
  }

  const enabled = form.get("bonus_enabled") === "on";
  const amount = Math.max(0, Math.round(Number(form.get("bonus_amount") ?? 0) || 0));
  const label = String(form.get("bonus_label") ?? "").trim() || null;

  const supabase = createSupabaseAdminClient();

  const { data: before } = await supabase
    .from("competition_weeks")
    .select("voting_opens_at, voting_closes_at, bonus_enabled, bonus_amount_cents")
    .eq("week_of", weekOf)
    .maybeSingle();

  const { error } = await supabase
    .from("competition_weeks")
    .update({
      voting_opens_at: opens,
      voting_closes_at: closes,
      bonus_enabled: enabled,
      bonus_amount_cents: amount * 100,
      bonus_label: label,
      updated_at: new Date().toISOString(),
    })
    .eq("week_of", weekOf);

  if (error) throw new Error(`Couldn't save that week: ${error.message}`);

  // Push the clock onto the field. Only matters when it actually moved, and
  // the function is scoped to this week so it cannot reach into another.
  let moved = 0;
  if (before?.voting_opens_at !== opens || before?.voting_closes_at !== closes) {
    const { data } = await supabase.rpc("apply_week_window", { target: weekOf });
    moved = Number(data ?? 0);
  }

  await recordAudit(
    "week.edit",
    {
      week_of: weekOf,
      opens,
      closes,
      window_changed:
        before?.voting_opens_at !== opens || before?.voting_closes_at !== closes,
      competitors_moved: moved,
      bonus_enabled: enabled,
      bonus_amount: amount,
      was_bonus_enabled: before?.bonus_enabled ?? null,
    },
    admin,
  );

  revalidatePath("/admin/weeks");
  revalidatePath("/");
  revalidatePath("/djs");
}
