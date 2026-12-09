import { OwnerOnly } from "../../OwnerOnly";
import Link from "next/link";

import { emailUser, isSeasonOneJob, jobHref, jobLabel, loadJobs, shortWhen, type Job } from "../email-data";
import { BODY, BTN_PLAIN, CARD, Chevron, EmailFrame, MAIN_LABEL, ROW_SUMMARY, SOFT, people } from "../ui";
import { allAudiences, audienceByKey, seasonStart } from "@/lib/audiences";
import { listCampaigns, type Campaign } from "@/lib/campaigns";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { SeasonSwitch, pickSeason } from "../../SeasonSwitch";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sent emails", robots: { index: false } };

/** Rows shown before "Show older". */
const SHOWN = 15;

/**
 * Admin → Email → Sent: what went out, newest first, one sentence each. Tap
 * one to read exactly what was mailed and to send it again. One season at a
 * time, by the shared Season switch; last season's sends stay on record under
 * its button. Owner only.
 */
export default async function SentPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { owner } = await emailUser();
  if (!owner) return <OwnerOnly area="Email" />;

  const [params, log, { done }, since, audiences] = await Promise.all([
    searchParams,
    listCampaigns(),
    loadJobs({ done: true }),
    seasonStart(),
    allAudiences(),
  ]);

  // This season starts at its first entry (seasonStart). An announcement sent
  // before anyone had entered ("Season 2 entries are open") is still this
  // season's, though, so anything after Season 1's last outbox send counts as
  // this season too.
  const sinceMs = since ? Date.parse(since) : Number.NaN;
  const lastSeasonOneMs = Math.max(
    Number.NEGATIVE_INFINITY,
    ...done.filter((j) => isSeasonOneJob(j.kind)).map((j) => Date.parse(j.run_at)).filter(Number.isFinite),
  );
  const thisSeason = (iso: string | null) => {
    if (!Number.isFinite(sinceMs)) return true;
    if (iso === null) return false;
    const at = Date.parse(iso);
    return at >= sinceMs || (Number.isFinite(lastSeasonOneMs) && at > lastSeasonOneMs);
  };
  const labelFor = (key: string) =>
    key === "custom"
      ? "people you picked"
      : (MAIN_LABEL[key] ??
        audiences.find((a) => a.key === key)?.label ??
        audienceByKey(key)?.label ??
        "a group from before");

  // One season at a time, by the shared switch. An old "?s1=1" link still
  // opens Season 1.
  const season = params.s1 === "1" ? CURRENT_SEASON - 1 : pickSeason(params);
  const showSeasonOne = season !== CURRENT_SEASON;
  const all = [
    ...done.map((job) => ({ at: job.run_at, job, campaign: null, s1: isSeasonOneJob(job.kind) || !thisSeason(job.run_at) })),
    ...log.sent.map((c) => ({ at: c.sent_at, job: null, campaign: c, s1: !thisSeason(c.sent_at) })),
  ].sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""));
  const seasonOneCount = all.filter((r) => r.s1).length;
  // Sends carry no season; a send is Season 1's when it is one of Season 1's
  // outbox kinds or went out before this season's first entry (seasonStart).
  const list = all.filter((r) => r.s1 === showSeasonOne);

  const row = (r: (typeof all)[number]) =>
    r.job ? (
      <JobRow key={r.job.id} job={r.job} />
    ) : (
      <SentRow key={r.campaign!.id} campaign={r.campaign!} label={labelFor(r.campaign!.audience)} />
    );

  return (
    <EmailFrame title="Sent emails" intro="Everything you've sent, newest first. Tap one to read it or send it again.">
      <SeasonSwitch
        path="/admin/email/sent"
        season={season}
        counts={{ [CURRENT_SEASON]: all.length - seasonOneCount, [CURRENT_SEASON - 1]: seasonOneCount }}
        noun="sent"
      />
      {list.length === 0 ? (
        showSeasonOne ? (
          <p className={BODY}>Nothing was sent in Season {season}.</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className={BODY}>Nothing sent this season yet.</p>
            <Link href="/admin/email/write" className={`${BTN_PLAIN} self-start`}>
              Write an email
            </Link>
          </div>
        )
      ) : (
        <div className={`${CARD} overflow-hidden`}>
          <ul className="divide-y divide-bone/10">{list.slice(0, SHOWN).map(row)}</ul>
          {list.length > SHOWN && (
            <details className="group/older border-t border-bone/10">
              <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 text-base text-bone-dim hover:text-bone sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className="group-open/older:hidden">Show {list.length - SHOWN} older</span>
                <span className="hidden group-open/older:inline">Show fewer</span>
              </summary>
              <ul className="divide-y divide-bone/10 border-t border-bone/10">{list.slice(SHOWN).map(row)}</ul>
            </details>
          )}
        </div>
      )}
    </EmailFrame>
  );
}

/** One send: a sentence, opening to exactly what was mailed and "Send this again". */
function SentRow({ campaign: c, label }: { campaign: Campaign; label: string }) {
  return (
    <li>
      <details className="group">
        <summary className={ROW_SUMMARY}>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-base leading-snug text-bone">
              “{c.subject}” went to {people(c.sent_count ?? 0)} ({label})
            </span>
            <span className={`block ${SOFT}`}>
              {shortWhen(c.sent_at)}
              {c.failed_count ? <span className="text-gold">. {c.failed_count} didn&apos;t go</span> : null}
            </span>
          </span>
          <Chevron turns />
        </summary>
        <div className="flex flex-col gap-3 border-t border-bone/10 bg-basement/30 px-4 py-4 sm:px-5">
          {c.preheader && <p className={SOFT}>{c.preheader}</p>}
          <p className="whitespace-pre-wrap break-words text-base leading-relaxed text-bone">{c.body}</p>
          {c.cta_label && c.cta_url && (
            <p className={`break-all ${SOFT}`}>
              Button: “{c.cta_label}”, going to {c.cta_url}
            </p>
          )}
          {c.recipients && c.recipients.length > 0 && (
            <p className={`break-all ${SOFT}`}>Went to: {c.recipients.join(", ")}</p>
          )}
          {c.sent_by && <p className={SOFT}>Sent by {c.sent_by}.</p>}
          {/* A fresh email with this text in it. The sent record stays as it is. */}
          <Link href={`/admin/email/write?again=${c.id}`} className={`${BTN_PLAIN} self-start`}>
            Send this again
          </Link>
        </div>
      </details>
    </li>
  );
}

/** A finished outbox send (almost all Season 1's), as a sentence. */
function JobRow({ job }: { job: Job }) {
  const r = (job.result ?? {}) as { sent?: number; failed?: string[]; winner?: string | null; tie_for_first?: boolean };
  const href = jobHref(job.kind, job.id);
  return (
    <li className="flex flex-col gap-1 px-4 py-3.5 sm:px-5">
      <span className="text-base leading-snug text-bone">{jobLabel(job.kind, job.payload)}</span>
      <span className={SOFT}>
        {shortWhen(job.run_at)}. Went to {people(r.sent ?? 0)}
        {r.winner ? `, with the winner's letter to ${r.winner}` : ""}
        {r.tie_for_first ? ", no winner's letter (tied for first)" : ""}.
        {href && (
          <>
            {" "}
            <Link href={href} className="text-bone underline decoration-bone/40 underline-offset-4">
              Read it
            </Link>
          </>
        )}
      </span>
      {r.failed?.length ? (
        <span className="break-all text-[0.9375rem] leading-relaxed text-gold">
          {r.failed.length} didn&apos;t go: {r.failed.join(", ")}
        </span>
      ) : null}
    </li>
  );
}
