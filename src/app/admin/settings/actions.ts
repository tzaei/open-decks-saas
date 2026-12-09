"use server";

import { revalidatePath } from "next/cache";

import { getSuperadminUser } from "@/lib/admin";
import { MAIN_ADMIN_KEY, TODO_REMINDER_KEY } from "@/lib/admin-reminder";
import { loadAdminTodos } from "@/lib/admin-todo";
import { recordAudit } from "@/lib/audit";
import { plainSendError } from "@/lib/campaign-send";
import { sendAutomaticS2 } from "@/lib/email";
import { adminTodoS2 } from "@/lib/email-s2";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

type Result = { ok: boolean; message: string } | null;

const EMAIL = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;

/** Who gets the to-do emails, and whether they go. Owner accounts only. */
export async function saveMainAdmin(_prev: Result, form: FormData): Promise<Result> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only an owner account can change this." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const on = form.get("reminders") === "on";
  if (email && !EMAIL.test(email)) return { ok: false, message: "That doesn't look like an email address." };

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("site_copy").upsert(
    [
      { key: MAIN_ADMIN_KEY, value: email },
      { key: TODO_REMINDER_KEY, value: on ? "on" : "off" },
    ],
    { onConflict: "venue_id,key" },
  );
  if (error) return { ok: false, message: `Couldn't save: ${error.message}` };
  await recordAudit("copy.update", { key: MAIN_ADMIN_KEY, reminders: on }, admin);
  revalidatePath("/admin", "layout");
  return {
    ok: true,
    message: !email
      ? "Saved. Nobody gets the to-do emails until you add an address."
      : on
        ? `Saved. ${email} gets an email when something needs doing.`
        : `Saved. ${email} is the main admin; to-do emails are off.`,
  };
}

/** Sends the current to-do list to the main admin now, as a test. */
export async function sendTodoTest(_prev: Result, form: FormData): Promise<Result> {
  const admin = await getSuperadminUser();
  if (!admin) return { ok: false, message: "Only an owner account can send this." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) return { ok: false, message: "Add an email address first." };
  const supabase = createSupabaseAdminClient();
  const todos = await loadAdminTodos(supabase, Date.now(), true);
  const list = todos.length
    ? todos.map((t) => ({ title: t.title, detail: t.detail, href: t.href, cta: t.cta, isNew: false }))
    : [{ title: "Nothing needs doing right now", detail: "This is a test. When something does, it shows up here.", href: "/admin", isNew: false }];
  const r = await sendAutomaticS2(email, adminTodoS2({ todos: list }));
  return r.sent ? { ok: true, message: `Sent to ${email}.` } : { ok: false, message: plainSendError(r.error) };
}

/**
 * Clears a staff member's two-step sign-in (a lost phone): their next sign-in
 * asks them to set up their authenticator app again. Only the Open Decks team
 * account can do this, never on itself, so a stolen staff session can't use
 * it to weaken another account.
 */
export async function resetTwoStep(_prev: Result, form: FormData): Promise<Result> {
  const { getAdminUser } = await import("@/lib/admin");
  const { isPlatformOwner } = await import("@/lib/membership");
  const me = await getAdminUser();
  if (!me || !isPlatformOwner(me)) return { ok: false, message: "Only the Open Decks team can reset two-step sign-in." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!email || email === (me.email ?? "").toLowerCase()) return { ok: false, message: "Pick someone else's account." };

  const supabase = createSupabaseAdminClient();
  const { data: users } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  const target = users?.users.find((u) => (u.email ?? "").toLowerCase() === email);
  if (!target) return { ok: false, message: "No account with that email." };
  const { data: factors, error } = await supabase.auth.admin.mfa.listFactors({ userId: target.id });
  if (error) return { ok: false, message: error.message };
  for (const f of factors?.factors ?? []) {
    await supabase.auth.admin.mfa.deleteFactor({ userId: target.id, id: f.id });
  }
  await recordAudit("dj.update", { security: "two-step sign-in reset", for: email }, me);
  revalidatePath("/admin/settings");
  return { ok: true, message: `Reset. ${email} sets up their app again at their next sign-in.` };
}
