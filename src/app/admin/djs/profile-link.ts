"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * A new one-time profile link for a DJ who hasn't filled theirs in (a walk-in
 * whose link ran out or got lost). Any earlier link stops working.
 */
export async function newProfileLink(form: FormData): Promise<void> {
  const admin = await getAdminUser();
  if (!admin) return;
  const id = String(form.get("dj_id") ?? "");
  if (!UUID.test(id)) return;
  const { data } = await createSupabaseAdminClient()
    .from("djs")
    .update({
      profile_token: crypto.randomUUID(),
      profile_token_expires_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    })
    .eq("id", id)
    .select("stage_name")
    .maybeSingle();
  if (data) await recordAudit("dj.update", { dj_id: id, stage_name: data.stage_name, profile_link: "new" }, admin);
  revalidatePath("/admin/djs");
}
