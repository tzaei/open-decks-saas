import Link from "next/link";
import { redirect } from "next/navigation";

import { requestNow } from "@/lib/request-now";
import { listCampaigns } from "@/lib/campaigns";
import { CAMPAIGN_JOB_KIND, parseCampaignPayload, sendsAround } from "@/lib/scheduled-campaign";
import { AutoStatus } from "./AutoStatus";
import { LegacyHash } from "./LegacyHash";
import { emailUser, isStuck, jobLabel, loadAutomatic, loadJobs, shortWhen } from "./email-data";
import { CARD, CARD_BASE, Chevron, EmailFrame, SOFT } from "./ui";
import { OwnerOnly } from "../OwnerOnly";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email", robots: { index: false } };

/**
 * Admin → Email: a calm hub.
 *
 * One sentence on the automatic emails (on or paused, and what goes next),
 * then one big button per job: write an email, see what's scheduled, look at
 * the automatic emails, look back at what was sent. Each of those is its own
 * screen. It replaced a single 3,400px page of numbered parts, badges and
 * folds that asked a bar manager on a phone to understand all of it at once.
 *
 * Everyone signed in sees the automatic emails; only the owner account
 * writes, schedules or changes anything.
 */

/** Where the old one-page links (`?box=…`, `?draft=…`, `?s1=1`) go now. */
const BOXES: Record<string, string> = {
  compose: "/admin/email/write",
  drafts: "/admin/email/write",
  templates: "/admin/email/write",
  scheduled: "/admin/email/scheduled",
  sent: "/admin/email/sent",
  automatic: "/admin/email/automatic",
};
const WRITE_PARAMS = ["draft", "template", "again", "to", "subject", "at"];

export default async function EmailHub({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const carry = new URLSearchParams();
  for (const key of WRITE_PARAMS) {
    const v = params[key];
    if (typeof v === "string") carry.set(key, v);
  }
  if (carry.size) redirect(`/admin/email/write?${carry.toString()}`);
  if (params.s1 === "1") redirect("/admin/email/sent?season=1");
  if (typeof params.box === "string" && BOXES[params.box]) redirect(BOXES[params.box]!);

  const { owner } = await emailUser();
  if (!owner) {
    // A manager: the owner-only page, nothing read. An old #automatic link
    // still goes on to the automatic emails, which every admin can read.
    return (
      <>
        <LegacyHash owner={false} />
        <OwnerOnly area="Email" />
      </>
    );
  }

  const now = await requestNow();
  const auto = await loadAutomatic(now);

  const [{ live }, log] = await Promise.all([loadJobs({ live: true }), listCampaigns()]);

  const draft = log.drafts[0];
  const stuck = live.filter((j) => isStuck(j, now)).length;
  const nextJob = live.find((j) => j.status === "scheduled" && Date.parse(j.run_at) > now);
  const nextTitle = nextJob
    ? nextJob.kind === CAMPAIGN_JOB_KIND
      ? `“${parseCampaignPayload(nextJob.payload)?.subject ?? "An email"}”`
      : jobLabel(nextJob.kind, nextJob.payload)
    : null;
  const lastSent = log.sent[0];

  return (
    <EmailFrame title="Email" back={null}>
      <LegacyHash owner />
      <AutoStatus {...auto} now={now} canEdit link />

      {draft && (
        <Link
          href={`/admin/email/write?draft=${draft.id}`}
          className={`${CARD_BASE} flex min-h-16 items-center gap-3 border-bone/25 px-4 py-4 transition-colors hover:border-bone/50 sm:px-5`}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold text-bone">Continue your draft</span>
            <span className={`block truncate ${SOFT}`}>
              “{draft.subject || "No subject yet"}”, last changed {shortWhen(draft.updated_at)}
            </span>
          </span>
          <Chevron />
        </Link>
      )}

      <nav aria-label="Email" className="grid gap-3 sm:grid-cols-2">
        <Tile
          href="/admin/email/automatic"
          title="Automatic emails"
          line="Drawn, voting and reminder emails go out by themselves. Look here before writing one, so nobody gets it twice."
          glow
        />
        <Tile href="/admin/email/write" title="Write an email" line="Choose who gets it, write it, check it, send it." />
        <Tile
          href="/admin/email/scheduled"
          title={live.length ? `Scheduled (${live.length})` : "Scheduled"}
          line={
            stuck > 0
              ? `${stuck === 1 ? "One email" : `${stuck} emails`} didn't go out on time. Open to see.`
              : nextJob
                ? `${nextTitle} goes ${sendsAround(nextJob.run_at).text}.`
                : "Nothing is waiting to go."
          }
          warn={stuck > 0}
        />
        <Tile
          href="/admin/email/sent"
          title="Sent emails"
          line={lastSent ? `Last: “${lastSent.subject}”, ${shortWhen(lastSent.sent_at)}.` : "Nothing sent yet."}
        />
      </nav>

      {log.tableMissing && (
        <p className={SOFT}>
          Drafts and the list of sent emails aren&apos;t being saved yet. Sending still works. Tell whoever looks after
          the site.
        </p>
      )}
    </EmailFrame>
  );
}

/** One big button to one screen: a title and one line of what's there. */
function Tile({
  href,
  title,
  line,
  warn = false,
  glow = false,
}: {
  href: string;
  title: string;
  line: string;
  warn?: boolean;
  /** Breathes a green glow: the one tile staff must look at before writing. */
  glow?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`${CARD} flex min-h-16 items-center gap-3 px-4 py-3 transition-colors sm:px-5 ${
        glow ? "auto-tile-glow border-acid/70 bg-acid/[0.06] hover:bg-acid/[0.1]" : "hover:border-bone/40"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className={`flex items-center gap-2 text-lg font-semibold ${glow ? "text-acid" : "text-bone"}`}>
          {glow && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-acid shadow-[0_0_8px_var(--color-acid)]" />}
          {title}
        </span>
        <span className={`mt-0.5 block text-[0.9375rem] leading-snug ${warn ? "text-gold" : "text-bone-dim"}`}>
          {line}
        </span>
      </span>
      <Chevron />
    </Link>
  );
}
