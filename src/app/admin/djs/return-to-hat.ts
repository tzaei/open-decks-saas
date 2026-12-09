"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSuperadminUser } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { performReturnToHat } from "@/lib/return-to-hat";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * The button, wrapped around the database work.
 *
 * Auth, the reason, the audit row and the cache invalidation live here; what
 * actually happens to the rows lives in `@/lib/return-to-hat`, so a correction
 * run by hand from a script goes down the identical path. See that file for
 * why votes go and the agreement stays.
 */
export type ReturnResult = { ok: boolean; message: string };

export async function returnToHat(
  _prev: ReturnResult | null,
  form: FormData,
): Promise<ReturnResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };

  const djId = String(form.get("dj_id") ?? "").trim();
  const reason = String(form.get("reason") ?? "").trim();
  if (!djId) return { ok: false, message: "Which competitor?" };
  if (reason.length < 3) {
    return {
      ok: false,
      message: "Say why in a few words, it goes in the log next to the votes removed.",
    };
  }

  const outcome = await performReturnToHat(
    createSupabaseAdminClient(),
    djId,
    reason,
  );
  if (!outcome.ok) return { ok: false, message: outcome.message };

  await recordAudit("dj.status", outcome.detail, admin);

  revalidatePath("/admin/djs");
  revalidatePath("/admin/signups");
  revalidatePath("/djs");
  if (outcome.slug) revalidatePath(`/djs/${outcome.slug}`);
  revalidatePath("/");
  revalidatePath("/admin/board");
  revalidatePath("/admin");

  // From On the board the DJ's row goes away with them, and the result with
  // it; land back on the board with the result at the top instead.
  if (String(form.get("return_to") ?? "") === "/admin/board") {
    redirect(`/admin/board?returned=${encodeURIComponent(String(outcome.detail.returned_to_hat ?? ""))}`);
  }

  return { ok: true, message: outcome.message };
}

/**
 * Moving a drawn DJ to another Open Decks night (a guaranteed second shot).
 * The rows are handled in `@/lib/move-night`; this is auth, the reason, the
 * audit row and the pages to refresh.
 */
export async function moveToNight(_prev: ReturnResult | null, form: FormData): Promise<ReturnResult> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Not authorized." };
  const djId = String(form.get("dj_id") ?? "").trim();
  const eventId = String(form.get("event_id") ?? "").trim();
  const reason = String(form.get("reason") ?? "").trim();
  if (!djId || !eventId) return { ok: false, message: "Pick the night to move them to." };
  if (reason.length < 3) return { ok: false, message: "Say why in a few words, it goes in the log." };

  const { getCopy } = await import("@/lib/copy");
  const { DEFAULT_VOTE_HOURS } = await import("@/lib/draw-night");
  const { performMoveToNight } = await import("@/lib/move-night");
  const t = await getCopy();
  const outcome = await performMoveToNight(
    createSupabaseAdminClient(),
    djId,
    eventId,
    reason,
    Date.now(),
    Number(t("s2.vote_hours")) || DEFAULT_VOTE_HOURS,
  );
  if (!outcome.ok) return { ok: false, message: outcome.message };

  await recordAudit("dj.status", outcome.detail, admin);
  for (const path of ["/admin/djs", "/admin/signups", "/admin/board", "/admin", "/djs", "/"]) revalidatePath(path);
  if (outcome.slug) revalidatePath(`/djs/${outcome.slug}`);
  return { ok: true, message: outcome.message };
}

