"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { billingLockedNow } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import {
  DOOR_COOKIE,
  PASS_SECONDS,
  codeHash,
  deviceActor,
  getDoorDevice,
  hashOf,
  knockoutTonight,
  makeSecret,
  normalizeCode,
  touchDoorDevice,
} from "@/lib/door-device";
import { readTicketForm, saveKnockoutTickets, type TicketResult } from "@/lib/door-tickets";
import { saveCheckIn, type CheckInResult } from "@/lib/knockout-checkin";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export type ClaimResult = { message: string } | null;

/**
 * The iPad types the setup code from the manager's screen. A right code
 * (unused, not run out, not cancelled) gives this browser its door pass and
 * is used up.
 */
export async function claimDoorCode(_prev: ClaimResult, form: FormData): Promise<ClaimResult> {
  const typed = normalizeCode(String(form.get("code") ?? ""));
  if (typed.length !== 8) return { message: "The code is 8 letters and numbers, like K7QM-4TZP." };

  const supabase = createSupabaseAdminClient();
  const { data: device } = await supabase
    .from("door_devices")
    .select("id, label")
    .eq("code_hash", codeHash(typed))
    .is("claimed_at", null)
    .is("revoked_at", null)
    .gt("code_expires_at", new Date().toISOString())
    .maybeSingle();
  if (!device) {
    return { message: "That code didn't work. Check it, or it may have run out (an hour): ask for a new one." };
  }

  const secret = makeSecret();
  const { data: claimed } = await supabase
    .from("door_devices")
    .update({ secret_hash: hashOf(secret), claimed_at: new Date().toISOString(), code_hash: null, code_expires_at: null })
    .eq("id", device.id)
    .is("claimed_at", null)
    .select("id")
    .maybeSingle();
  if (!claimed) return { message: "That code was just used. Ask for a new one." };

  (await cookies()).set(DOOR_COOKIE, secret, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/door",
    maxAge: PASS_SECONDS,
  });
  const me = { id: device.id as string, label: device.label as string };
  await recordAudit("door.device_claim", { device_id: me.id, label: me.label }, deviceActor(me));
  redirect("/door");
}

/** A tap on a door iPad or phone: tonight's Knockout night only. */
export async function addDoorTickets(form: FormData): Promise<TicketResult> {
  const { eventId, fail } = readTicketForm(form);
  const device = await getDoorDevice();
  if (!device) return fail("This device isn't set up for door tickets any more. Ask a manager for a new code.");
  if (await billingLockedNow()) return fail("Door tickets are paused right now. Ask the manager.");
  const { tonight } = await knockoutTonight(Date.now());
  if (!tonight || tonight.id !== eventId) return fail("That isn't tonight's Knockout night. Reload the page.");
  const r = await saveKnockoutTickets(form, deviceActor(device));
  if (r.ok) await touchDoorDevice(device.id);
  return r;
}

/** A check-in on a door iPad or phone: tonight's Knockout night only. */
export async function checkInAtDoor(form: FormData): Promise<CheckInResult> {
  const djId = String(form.get("dj_id") ?? "");
  const device = await getDoorDevice();
  if (!device) return { ok: false, djId, message: "This device isn't set up for the door any more. Ask a manager for a new code." };
  if (await billingLockedNow()) return { ok: false, djId, message: "The door is paused right now. Ask the manager." };
  const { tonight } = await knockoutTonight(Date.now());
  if (!tonight || tonight.id !== String(form.get("event_id") ?? "")) {
    return { ok: false, djId, message: "That isn't tonight's Knockout night. Reload the page." };
  }
  const r = await saveCheckIn(form, deviceActor(device));
  if (r.ok) await touchDoorDevice(device.id);
  return r;
}
