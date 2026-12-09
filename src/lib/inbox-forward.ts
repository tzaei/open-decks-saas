import type { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Where a copy of each new contact-form message goes, besides the Inbox.
 *
 * Kept in site_copy under one key, so it needs no table of its own. Set on the
 * Inbox page by an owner account.
 *
 * One address only: a message forwarded to two people gets answered twice,
 * and the person who wrote in gets two different replies.
 */
export const INBOX_FORWARD_KEY = "inbox.forward_to";
export const FORWARD_MAX = 1;

const EMAIL = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;

/** "a@x.com, b@y.com" (commas, semicolons, spaces or new lines) → clean list. */
export function parseForwardList(raw: string): { emails: string[]; bad: string[] } {
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const emails: string[] = [];
  const bad: string[] = [];
  for (const p of parts) {
    if (!EMAIL.test(p)) bad.push(p);
    else if (!emails.includes(p)) emails.push(p);
  }
  return { emails, bad };
}

type Supabase = ReturnType<typeof createSupabaseAdminClient>;

/** The saved address as a one-item list, or [] when off or it can't be read. */
export async function readForwardList(supabase: Supabase): Promise<string[]> {
  try {
    const { data } = await supabase
      .from("site_copy")
      .select("value")
      .eq("key", INBOX_FORWARD_KEY)
      .maybeSingle();
    return parseForwardList(String(data?.value ?? "")).emails.slice(0, FORWARD_MAX);
  } catch {
    return [];
  }
}
