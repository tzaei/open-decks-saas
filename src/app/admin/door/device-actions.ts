"use server";

import { revalidatePath } from "next/cache";

import { getAdminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { CODE_MINUTES, codeHash, makeCode } from "@/lib/door-device";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type DeviceResult =
  | { ok: true; code: string; label: string; expiresAt: string }
  | { ok: false; message: string }
  | null;

/**
 * "Set up a door iPad": a new door iPad and its setup code, good for 15
 * minutes and one use. Any staff member can make one. Only the code is
 * shown, once; the database keeps its hash.
 */
export async function createDoorDevice(_prev: DeviceResult, form: FormData): Promise<DeviceResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "You're signed out. Sign in again." };
  const label = String(form.get("label") ?? "").trim().replace(/\s+/g, " ") || "Door iPad";
  if (label.length > 60) return { ok: false, message: "Keep the name under 60 letters." };

  const code = makeCode();
  const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000).toISOString();
  const { data, error } = await createSupabaseAdminClient()
    .from("door_devices")
    .insert({
      label,
      code_hash: codeHash(code),
      code_expires_at: expiresAt,
      created_by: admin.id,
      created_by_email: admin.email ?? null,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: "That didn't work. Try again." };
  await recordAudit("door.device_create", { device_id: data.id, label }, admin);
  revalidatePath("/admin/door");
  return { ok: true, code, label, expiresAt };
}

/** "Turn off": the iPad's pass (or its unused code) stops working straight away. */
export async function revokeDoorDevice(form: FormData): Promise<void> {
  const admin = await getAdminUser();
  if (!admin) return;
  const id = String(form.get("id") ?? "");
  const { data } = await createSupabaseAdminClient()
    .from("door_devices")
    .update({ revoked_at: new Date().toISOString(), code_hash: null, secret_hash: null })
    .eq("id", id)
    .is("revoked_at", null)
    .select("label")
    .maybeSingle();
  if (data) await recordAudit("door.device_revoke", { device_id: id, label: data.label }, admin);
  revalidatePath("/admin/door");
}
