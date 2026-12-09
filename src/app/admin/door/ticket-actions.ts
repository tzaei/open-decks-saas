"use server";

import { getAdminUser } from "@/lib/admin";
import { readTicketForm, saveKnockoutTickets, type TicketResult } from "@/lib/door-tickets";

/**
 * Season 2 Knockout door tickets from the staff door sheet. Staff only
 * (re-checked on every tap). Saving itself is in lib/door-tickets.
 */
export async function addKnockoutTickets(form: FormData): Promise<TicketResult> {
  const admin = await getAdminUser();
  if (!admin) return readTicketForm(form).fail("You're signed out. Sign in again, then tap again.");
  return saveKnockoutTickets(form, admin);
}
