import { headers } from "next/headers";

import { createSupabaseAdminClient } from "@/lib/supabase/server";

import { DoorDeviceSetup, type DeviceRow } from "./DoorDeviceSetup";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * "Door iPad or phone" on the staff door page: set up a device that can only count
 * door tickets, see which are set up, and turn one off.
 */
export async function DoorDevicesPanel({ nowMs }: { nowMs: number }) {
  const { data, error } = await createSupabaseAdminClient()
    .from("door_devices")
    .select("id, label, created_at, claimed_at, last_seen_at, code_expires_at, revoked_at")
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (error) return null; // Before migration 0065 there's nothing to show.

  const rows: DeviceRow[] = (data ?? [])
    // A code nobody used and that has run out is just noise.
    .filter((d) => d.claimed_at || (d.code_expires_at && new Date(d.code_expires_at as string).getTime() > nowMs))
    .map((d) => ({
      id: d.id as string,
      label: d.label as string,
      status: d.claimed_at
        ? `Set up ${when(d.claimed_at as string)}${d.last_seen_at ? ` · last used ${when(d.last_seen_at as string)}` : ""}`
        : `Waiting to be set up (code works until ${when(d.code_expires_at as string)})`,
      claimed: Boolean(d.claimed_at),
    }));

  const host = (await headers()).get("host") ?? "opendecks.taverndenver.com";
  return <DoorDeviceSetup rows={rows} host={host} />;
}
