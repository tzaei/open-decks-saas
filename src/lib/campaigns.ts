import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";

/**
 * Drafts and the sent record.
 *
 * Every function here treats a missing table as "the feature is off" rather
 * than an error. Migration 0011 is applied by hand, so between deploying this
 * code and running that SQL there is a window where the table does not exist —
 * and in that window losing the ability to send email would be a far worse
 * outcome than losing the ability to save a draft of it. The composer keeps
 * working; it just stops remembering.
 */

export type Campaign = {
  id: string;
  status: "draft" | "sent" | "template";
  audience: string;
  subject: string;
  preheader: string;
  body: string;
  cta_label: string;
  cta_url: string;
  recipients: string[] | null;
  sent_count: number | null;
  failed_count: number | null;
  sent_at: string | null;
  sent_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CampaignFields = {
  audience: string;
  subject: string;
  preheader: string;
  body: string;
  cta_label: string;
  cta_url: string;
};

function missingTable(message: string | undefined): boolean {
  return /email_campaigns.*does not exist|schema cache/i.test(message ?? "");
}

/**
 * Creates or updates a draft, returning its id.
 *
 * Upsert on an id the caller already holds rather than insert-then-update, so
 * a composer that autosaves every few seconds produces one row that keeps
 * changing instead of a row per keystroke burst.
 */
export async function saveDraft(
  id: string | null,
  fields: CampaignFields,
): Promise<string | null> {
  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();

  try {
    if (id) {
      const { error } = await supabase
        .from("email_campaigns")
        .update({ ...fields, updated_at: now })
        .eq("id", id)
        .eq("status", "draft"); // never rewrite something already sent
      if (error) throw new Error(error.message);
      return id;
    }

    const { data, error } = await supabase
      .from("email_campaigns")
      .insert({ ...fields, status: "draft", updated_at: now })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return data?.id ?? null;
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (!missingTable(message)) console.error(`draft not saved: ${message}`);
    return null;
  }
}

/**
 * Marks a campaign sent, or records one that was never saved as a draft.
 *
 * Called after the last address is away, with the real counts — a row that
 * says "sent" is a row that actually went out.
 */
export async function recordSend(
  id: string | null,
  fields: CampaignFields,
  result: {
    sent: number;
    failed: number;
    by: string;
    recipients: string[] | null;
    /** Every address that actually received this send, whatever the mode. */
    mailed: string[];
  },
): Promise<void> {
  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const row = {
    ...fields,
    status: "sent" as const,
    sent_count: result.sent,
    failed_count: result.failed,
    sent_at: now,
    sent_by: result.by,
    recipients: result.recipients,
    updated_at: now,
  };

  let campaignId: string | null = id;

  try {
    if (id) {
      const { error } = await supabase.from("email_campaigns").update(row).eq("id", id);
      if (error) throw new Error(error.message);
    } else {
      const { data, error } = await supabase
        .from("email_campaigns")
        .insert(row)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      campaignId = data?.id ?? null;
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    // The email is already gone; failing here would tell staff the send broke
    // when it didn't. Log loudly instead.
    if (!missingTable(message)) {
      console.error(`send not recorded (email WAS sent): ${message}`);
    }
  }

  // One row per address that was actually mailed — the ledger "who have we
  // never emailed" is computed from. Kept separate from the campaign row so a
  // group send records the people it reached, not just the group's name.
  if (result.mailed.length) {
    try {
      const { error } = await supabase.from("email_recipients").insert(
        result.mailed.map((email) => ({
          campaign_id: campaignId,
          email: email.trim().toLowerCase(),
          kind: "campaign",
          subject: fields.subject,
        })),
      );
      if (error) throw new Error(error.message);
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (!/email_recipients.*does not exist|schema cache/i.test(message)) {
        console.error(`recipients not recorded (email WAS sent): ${message}`);
      }
    }
  }
}

/**
 * Every address this tool has ever successfully mailed, lowercased.
 * Empty when the ledger table hasn't been created yet — before migration 0012
 * the honest answer to "who have we emailed" is "we haven't been keeping
 * track", and treating everyone as un-mailed is the failure mode that at worst
 * repeats an email rather than silently skipping people.
 */
export async function mailedAddresses(): Promise<Set<string>> {
  const supabase = createSupabaseAdminClient();
  // Only composed campaigns count. The automatic receipts (sign-up
  // confirmation, drawn notice) would otherwise mark every new entrant as
  // "already emailed" the moment they signed up, hollowing out the audience
  // this set exists to serve.
  const { data, error } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("kind", "campaign")
    .limit(50000);
  if (error || !data) return new Set();
  return new Set(data.map((r) => (r.email as string).trim().toLowerCase()));
}

/** Keeps an email around to be reused — next week's version starts from it. */
export async function saveTemplate(fields: CampaignFields): Promise<boolean> {
  const supabase = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("email_campaigns")
    .insert({ ...fields, status: "template", updated_at: now });
  if (error) {
    console.error(`template not saved: ${error.message}`);
    return false;
  }
  return true;
}

export async function deleteTemplate(id: string): Promise<void> {
  const supabase = createSupabaseAdminClient();
  // Scoped like deleteDraft: this can only ever remove a template.
  await supabase.from("email_campaigns").delete().eq("id", id).eq("status", "template");
}

export async function listCampaigns(): Promise<{
  drafts: Campaign[];
  sent: Campaign[];
  templates: Campaign[];
  tableMissing: boolean;
}> {
  const supabase = createSupabaseAdminClient();

  const { data, error } = await supabase
    .from("email_campaigns")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) {
    return { drafts: [], sent: [], templates: [], tableMissing: missingTable(error.message) };
  }

  const all = (data ?? []) as Campaign[];
  return {
    drafts: all.filter((c) => c.status === "draft"),
    sent: all.filter((c) => c.status === "sent"),
    templates: all.filter((c) => c.status === "template"),
    tableMissing: false,
  };
}

export async function deleteDraft(id: string): Promise<void> {
  const supabase = createSupabaseAdminClient();
  // Scoped to drafts so this can never erase the record of a real send.
  await supabase.from("email_campaigns").delete().eq("id", id).eq("status", "draft");
}

/** One automatic email the system sent on its own — shown, never editable. */
export type AutomaticEmail = {
  id: string;
  email: string;
  kind: string;
  subject: string;
  sent_at: string;
};

/**
 * The system's own outbox: everything sent to a competitor without anyone
 * pressing a button. Voter verification codes are never logged, so they can
 * never appear here.
 */
export async function listAutomaticEmails(): Promise<AutomaticEmail[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("email_recipients")
    .select("id, email, kind, subject, sent_at")
    .neq("kind", "campaign")
    .order("sent_at", { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data as AutomaticEmail[];
}

/**
 * Records an email the system sent on its own. Fire-and-forget by design:
 * the email is already gone, so a logging failure must never surface as a
 * send failure — it just costs us the ledger row.
 */
export async function logAutomaticEmail(entry: {
  email: string;
  kind: "signup_confirmation" | "drawn_notice";
  subject: string;
}): Promise<void> {
  const supabase = createSupabaseAdminClient();
  try {
    await supabase.from("email_recipients").insert({
      email: entry.email.trim().toLowerCase(),
      kind: entry.kind,
      subject: entry.subject,
    });
  } catch {
    // Pre-migration, or transient — the send itself already succeeded.
  }
}

/**
 * Was this exact email just sent to this group?
 *
 * The guard against the double-blast: a send takes a minute, and a minute is
 * exactly how long it takes someone to decide the page is broken, refresh it,
 * and press the button again. Same audience + same subject within the window
 * is treated as the same send.
 */
/**
 * A send that would repeat itself, exactly.
 *
 * The guard exists for one failure: a refresh during the minute a send takes
 * makes the page look stuck, the next instinct is pressing Send again, and
 * everyone gets the email twice.
 *
 * It used to compare only the subject and the group, which caught that case
 * and also caught a legitimate one — fixing two competitors' addresses and
 * sending the same announcement to the corrected list. Nobody in that second
 * group had received anything, and the tool refused on the grounds that the
 * subject looked familiar.
 *
 * So it compares the people. If every address about to be mailed has already
 * had this exact subject in the window, it is a repeat and is refused. If even
 * one of them is new, it is a different send and goes.
 */
export async function recentDuplicateSend(
  audience: string,
  subject: string,
  emails: string[],
  windowMinutes = 10,
): Promise<string | null> {
  const supabase = createSupabaseAdminClient();
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();

  const { data, error } = await supabase
    .from("email_campaigns")
    .select("sent_at")
    .eq("status", "sent")
    .eq("audience", audience)
    .eq("subject", subject)
    .gte("sent_at", since)
    .limit(1);
  if (error || !data?.length) return null;

  // Who actually received it, from the per-recipient ledger.
  const { data: got } = await supabase
    .from("email_recipients")
    .select("email")
    .eq("subject", subject)
    .gte("sent_at", since);

  const already = new Set(
    (got ?? []).map((r) => (r.email as string).trim().toLowerCase()),
  );
  const anyNew = emails.some((e) => !already.has(e.trim().toLowerCase()));

  // Somebody new on the list makes this a different send, not a repeat.
  return anyNew ? null : (data[0].sent_at as string);
}
