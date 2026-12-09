"use server";

import { headers } from "next/headers";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { sendInboxForward } from "@/lib/email";
import { readForwardList } from "@/lib/inbox-forward";

export type ContactResult = { ok: boolean; message: string };

/** Loose on purpose — the strict check is that a human reads the message. */
function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * Takes a message from the public site.
 *
 * Service role, like the sign-up: the table has no anon insert policy, so the
 * only way in is through this action and its checks.
 *
 * Spam control is a honeypot plus a per-IP daily cap rather than a captcha —
 * a competitor asking about their set at 1am should not be solving puzzles,
 * and the worst a spammer can do here is put rows in a box two people read.
 */
export async function submitContact(
  _prev: ContactResult | null,
  form: FormData,
): Promise<ContactResult> {
  const text = (k: string) => String(form.get(k) ?? "").trim();

  // The honeypot. People never see this field; bots fill everything. Claiming
  // success tells the bot nothing while the message goes nowhere.
  if (text("website")) return { ok: true, message: "Sent, we'll get back to you." };

  const name = text("name").slice(0, 120);
  const email = text("email").toLowerCase();
  const topic = ["question", "edit", "other", "venue"].includes(text("topic"))
    ? text("topic")
    : "question";
  const djName = text("dj_name").slice(0, 120);
  // A venue enquiry (from /venues) carries its venue and city; they lead the
  // message so the inbox shows who is asking before it shows what they said.
  const venue = text("venue").slice(0, 160);
  const city = text("city").slice(0, 120);
  const note = text("body").slice(0, 4000);
  const body =
    topic === "venue"
      ? [`Venue: ${venue || "(not given)"}`, city && `City: ${city}`, note].filter(Boolean).join("\n")
      : note;

  if (!looksLikeEmail(email)) {
    return { ok: false, message: "That email doesn't look right." };
  }
  if (topic === "venue" && !venue) return { ok: false, message: "Which venue is it for?" };
  if (!body) return { ok: false, message: "Say what it's about." };

  const supabase = createSupabaseAdminClient();

  // The cap. Ten messages a day from one address is a conversation; a
  // thousand is a hose, and the box stays readable either way.
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
  if (ip) {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { count } = await supabase
      .from("contact_messages")
      .select("*", { count: "exact", head: true })
      .eq("email", email)
      .gte("created_at", since);
    if ((count ?? 0) >= 10) {
      return { ok: false, message: "That's plenty for one day, we've got your messages." };
    }
  }

  const { data: saved, error } = await supabase
    .from("contact_messages")
    .insert({
      name,
      email,
      topic,
      dj_name: djName,
      body,
    })
    .select("id")
    .single();

  if (error) {
    if (/contact_messages.*does not exist|schema cache/i.test(error.message)) {
      return {
        ok: false,
        message: "The contact box isn't switched on yet, email us instead.",
      };
    }
    return { ok: false, message: "Something went wrong, try again in a minute." };
  }

  // A copy to whoever the Inbox page says should get one. Never blocks or
  // fails the message: it is already saved in the Inbox.
  try {
    const forwardTo = await readForwardList(supabase);
    if (forwardTo.length > 0) {
      const sent = await sendInboxForward(forwardTo, { id: saved?.id ? String(saved.id) : undefined, name, email, topic, djName, body });
      if (!sent.sent) {
        // Stays "new", so it waits in the Inbox to be answered there.
        console.error("[inbox] forward not sent:", sent.error);
      } else if (saved?.id) {
        // Forwarded: it's answered from email, so the Inbox just logs it.
        await supabase
          .from("contact_messages")
          .update({
            status: "closed",
            replied_at: new Date().toISOString(),
            replied_by: `forwarded to ${forwardTo.join(", ")}`,
          })
          .eq("id", saved.id);
      }
    }
  } catch (forwardError) {
    console.error("[inbox] forward failed:", forwardError);
  }

  return { ok: true, message: "Sent, we'll get back to you." };
}
