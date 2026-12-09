import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";

import { denverNightOf } from "./dates";
import { loadChallengerNights, type ChallengerNight } from "./s2-challengers-data";
import { CURRENT_SEASON } from "./signup-terms";
import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Door devices, an iPad or a phone (migration 0065): a device that can only count Knockout door
 * tickets on tonight's night. It holds a pass in a cookie, never a staff
 * login. The database keeps only hashes of the pass and the setup code.
 */

export const DOOR_COOKIE = "od_door";
/** How long a setup code works for. */
export const CODE_MINUTES = 60;
/** The pass lasts as long as a browser keeps a cookie (400 days), or until turned off. */
export const PASS_SECONDS = 400 * 24 * 3600;

// No 0/O, 1/I/L: easy to read off one screen and type on another.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const hashOf = (s: string) => createHash("sha256").update(s).digest("hex");

/** "K7QM-4TZP": 8 characters, shown with a dash. */
export function makeCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** What someone typed, ready to compare: capitals, no spaces or dashes. */
export function normalizeCode(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
}

/** The code as stored (hashed): the same normalizing, so "k7qm 4tzp" matches. */
export const codeHash = (code: string) => hashOf(`door-code:${normalizeCode(code)}`);

export const makeSecret = () => randomBytes(32).toString("base64url");

export type DoorDevice = { id: string; label: string };

/** This browser's door pass, if it has one that's still on. */
export async function getDoorDevice(): Promise<DoorDevice | null> {
  const secret = (await cookies()).get(DOOR_COOKIE)?.value;
  if (!secret || secret.length < 20) return null;
  const { data } = await createSupabaseAdminClient()
    .from("door_devices")
    .select("id, label")
    .eq("secret_hash", hashOf(secret))
    .is("revoked_at", null)
    .not("claimed_at", "is", null)
    .maybeSingle();
  return data ? { id: data.id as string, label: data.label as string } : null;
}

/** Marks the iPad as just used (for "Last used" in the admin). */
export async function touchDoorDevice(id: string): Promise<void> {
  await createSupabaseAdminClient().from("door_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", id);
}

/** Tonight's Knockout night (Denver time, running until 4 AM), and the next one after it. */
export async function knockoutTonight(nowMs: number): Promise<{ tonight: ChallengerNight | null; next: ChallengerNight | null }> {
  const nights = await loadChallengerNights(CURRENT_SEASON);
  const today = denverNightOf(new Date(nowMs));
  return {
    tonight: nights.find((n) => denverNightOf(n.startsAt) === today) ?? null,
    next: nights.find((n) => denverNightOf(n.startsAt) > today) ?? null,
  };
}

/** How the activity log names the iPad. */
export const deviceActor = (d: DoorDevice) => ({ email: `Door device: ${d.label}` });
