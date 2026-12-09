"use server";

import { getAdminUser } from "@/lib/admin";
import { saveCheckIn, type CheckInResult } from "@/lib/knockout-checkin";

/** Knockout DJ check-in from the staff page. Staff only, checked on every tap. */
export async function checkInKnockoutDj(form: FormData): Promise<CheckInResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, djId: String(form.get("dj_id") ?? ""), message: "You're signed out. Sign in again, then tap again." };
  return saveCheckIn(form, admin);
}
