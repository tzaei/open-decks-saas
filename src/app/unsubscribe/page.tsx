import { readUnsubscribe } from "@/lib/crypto";
import { hashEmail } from "@/lib/crypto";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Unsubscribed", robots: { index: false } };

/**
 * Opting out, in one click, with nothing asked in return.
 *
 * No confirmation step and no "are you sure?" — Gmail and Apple Mail both fire
 * the List-Unsubscribe URL directly when someone uses their client's own
 * unsubscribe button, and a page that waits for a second click would report
 * success to the mail client while leaving the person subscribed.
 *
 * The address is carried in a signed token, so this works for someone who has
 * never had an account and is not signed in to anything.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const email = readUnsubscribe(t);

  let done = false;
  if (email && isSupabaseConfigured()) {
    const supabase = createSupabaseAdminClient();
    // Both tables can hold the same person: they entered the competition and
    // they also vote. Opting out means opting out of both.
    await Promise.all([
      supabase
        .from("voters")
        .update({ marketing_opt_in: false })
        .eq("email_hash", hashEmail(email)),
      supabase
        .from("signups")
        .update({ marketing_opt_in: false })
        .eq("email", email.toLowerCase()),
    ]);
    done = true;
  }

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="label-mono text-gold">OPEN DECKS</p>
      <h1 className="font-display text-[length:var(--text-title)] font-extrabold uppercase leading-[0.9] text-bone">
        {done ? "You're unsubscribed" : "That link didn't work"}
      </h1>
      <p className="max-w-prose leading-relaxed text-bone-dim">
        {done
          ? `We won't email ${email} about the competition again. Anything you need to be told about a vote you cast still comes through, because that isn't marketing.`
          : "The link may have been cut in half by your mail app. Reply to any of our emails and we'll take you off by hand."}
      </p>
    </main>
  );
}
