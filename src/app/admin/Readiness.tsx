import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { Panel } from "./Chrome";

/**
 * What isn't switched on yet.
 *
 * Several things in this app fail quietly by design — no captcha keys means no
 * captcha, an unapplied migration means a feature that saves nothing. Each is
 * reasonable on its own and invisible together, which is how a competition
 * opens with the vote emails switched off. This is the one place that says so
 * out loud, and it is checked live rather than remembered.
 */

type Check = {
  label: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
};

/** Does this table/column exist? A zero-row select is the cheapest probe. */
async function exists(
  table: string,
  column = "*",
): Promise<boolean> {
  try {
    const { error } = await createSupabaseAdminClient()
      .from(table)
      .select(column)
      .limit(1);
    return !error;
  } catch {
    return false;
  }
}

export async function Readiness() {
  const [audit, copy, agreement] = await Promise.all([
    exists("admin_audit", "id"),
    exists("site_copy", "key"),
    exists("djs", "signed_agreement"),
  ]);

  const checks: Check[] = [
    {
      label: "Email",
      ok: Boolean(process.env.RESEND_API_KEY),
      // RESEND_API_KEY is empty. Every email (vote codes included) goes
      // through it, so a first-time voter never gets their code.
      detail: process.env.RESEND_API_KEY
        ? `Sending as ${process.env.RESEND_FROM ?? "(no from address)"}`
        : "Email sending is switched off, so fans can't finish voting and no emails go. Tell whoever looks after the website.",
      blocking: true,
    },
    {
      label: "Bot check",
      ok: Boolean(
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY,
      ),
      detail:
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY
          ? "New voters are checked for bots."
          : "The bot check on voting is switched off, so votes aren't checked for bots. Tell whoever looks after the website.",
      blocking: false,
    },
    {
      label: "Activity log",
      ok: audit,
      detail: audit
        ? "Staff actions are being recorded."
        : "Staff changes aren't being recorded (a database update hasn't been applied). Tell whoever looks after the website.",
      blocking: false,
    },
    {
      label: "Editable copy",
      ok: copy,
      detail: copy
        ? "Content edits save to the database."
        : "Changes to the website's wording won't save (a database update hasn't been applied). Tell whoever looks after the website.",
      blocking: false,
    },
    {
      label: "Signed agreements",
      ok: agreement,
      detail: agreement
        ? "The agreement tick is being stored."
        : "DJs' agreement ticks aren't being saved (a database update hasn't been applied). Tell whoever looks after the website.",
      blocking: false,
    },
  ];

  const problems = checks.filter((c) => !c.ok);
  if (problems.length === 0) return null;

  return (
    <Panel
      title={`Switched off · ${problems.length}`}
      hint="Nothing else on the site warns about these, so they're listed here."
    >
      <ul className="flex flex-col gap-2.5">
        {problems.map((c) => (
          <li key={c.label} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-medium ${
                c.blocking ? "bg-gold text-basement" : "bg-bone/15 text-bone"
              }`}
            >
              {c.blocking ? "Urgent" : "Off"}
            </span>
            <span className="text-sm text-bone font-medium">
              {c.label}
            </span>
            <span className="w-full text-sm leading-relaxed text-bone-dim sm:w-auto sm:flex-1">
              {c.detail}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
