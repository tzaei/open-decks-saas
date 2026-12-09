import { OwnerOnly } from "../../OwnerOnly";
import Link from "next/link";

import { Act } from "../Act";
import { ConfirmForm } from "../../ConfirmForm";
import { PillSubmit } from "../../SubmitButton";
import { cancelScheduledJob, editScheduledCampaign, runOutboxNow } from "../scheduled-actions";
import {
  autoEmailName,
  emailUser,
  groupWho,
  isSeasonOneJob,
  jobHref,
  jobLabel,
  loadAutomatic,
  loadJobs,
  type Job,
} from "../email-data";
import {
  AUTO_ALREADY,
  BODY,
  BTN_PLAIN,
  BTN_PRIMARY,
  BTN_WARN,
  CARD,
  CARD_BASE,
  EmailFrame,
  H2,
  MAIN_LABEL,
  SOFT,
  autoGroupOf,
  people,
} from "../ui";
import { denverShort } from "@/lib/email-s2";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { loadVoterReminderAdmin, REMINDER_NAME, type VoterReminderAdmin } from "@/lib/voter-reminders";
import { requestNow } from "@/lib/request-now";
import { allAudienceCounts, allAudiences, audienceByKey } from "@/lib/audiences";
import { CAMPAIGN_JOB_KIND, parseCampaignPayload, sendsAround } from "@/lib/scheduled-campaign";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scheduled emails", robots: { index: false } };
/** "Send what's due now" sends right here, so it gets a send's time. */
export const maxDuration = 300;

/**
 * Admin → Email → Scheduled: every email that is going to go, in one place.
 * First the ones someone wrote and set for later (with Open, Change and
 * Cancel), then every automatic email coming up (drawn-DJ and voting-week
 * emails, voter reminders), soonest first, nothing hidden. Owner only.
 */
export default async function ScheduledPage() {
  const { owner } = await emailUser();
  if (!owner) return <OwnerOnly area="Email" />;
  const now = await requestNow();

  const noReminders: VoterReminderAdmin = { asked: 0, upcoming: [], handledToday: 0, days: [], ok: false };
  const [{ live }, counts, audiences, auto, voters] = await Promise.all([
    loadJobs({ live: true }),
    allAudienceCounts(),
    allAudiences(),
    loadAutomatic(now),
    loadVoterReminderAdmin(createSupabaseAdminClient(), now).catch(() => noReminders),
  ]);
  const { settings } = auto;
  const reminderOn = !settings.paused && settings.voterReminder;
  type AutoLine = { at: number; key: string; when: string; text: string; off: string | null };
  const autoLines: AutoLine[] = [
    ...auto.groups.map((g) => {
      const going = g.state === "scheduled" || g.state === "due";
      return {
        at: g.state === "due" ? 0 : g.at,
        key: `g-${g.kind}-${g.seq}-${g.at}`,
        when: g.state === "due" ? "Within the hour" : denverShort(new Date(g.at)),
        text: `“${autoEmailName(g.kind, g.seq, settings.finalHoursBefore)}” to ${groupWho(g)}${
          g.skipped > 0 && going ? ` (${g.skipped} skipped)` : ""
        }`,
        off: going ? null : g.state === "off" ? "switched off" : g.state === "paused" ? "paused" : "skipped",
      };
    }),
    ...voters.upcoming.map((r) => {
      const n = r.due ? Math.max(0, voters.asked - voters.handledToday) : voters.asked;
      return {
        at: r.due ? 0 : r.at,
        key: `v-${r.day}`,
        when: r.due ? "Within the hour" : denverShort(new Date(r.at)),
        text: `“${REMINDER_NAME}” to voters who asked for it and have voted for this night (${n} asked)`,
        off: reminderOn ? null : settings.paused ? "paused" : "switched off",
      };
    }),
  ].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
  const labelFor = (key: string, stored?: string) =>
    MAIN_LABEL[key] ?? audiences.find((a) => a.key === key)?.label ?? audienceByKey(key)?.label ?? stored ?? key;
  // What "Send what's due now" would send, named in its confirm.
  const dueNow = live.filter((j) => j.status === "scheduled" && Date.parse(j.run_at) <= now);
  const dueNames = dueNow.map((j) => {
    const c = j.kind === CAMPAIGN_JOB_KIND ? parseCampaignPayload(j.payload) : null;
    return c ? `“${c.subject}” to ${labelFor(c.audience, c.audience_label)}` : jobLabel(j.kind, j.payload);
  });

  return (
    <EmailFrame
      title="Scheduled"
      intro="Every email that's going to go out, soonest first. They go once an hour, at about five past."
    >
      <section aria-labelledby="yours" className="flex flex-col gap-2">
        <h2 id="yours" className={H2}>
          Written by someone and set for later
        </h2>
        {live.length === 0 ? (
          <div className="flex flex-col gap-3">
            <p className={BODY}>None right now. To send something later, write an email and choose “Send later”.</p>
            <Link href="/admin/email/write" className={`${BTN_PLAIN} self-start`}>
              Write an email
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {live.map((job) => (
              <ScheduledRow key={job.id} job={job} now={now} labelFor={labelFor} counts={counts} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="auto" className="flex flex-col gap-2">
        <h2 id="auto" className={H2}>
          Automatic, sent by the site itself
        </h2>
        {!auto.ok ? (
          <p className="text-base leading-relaxed text-gold">
            The automatic-email list can&apos;t be read right now. Tell whoever looks after the site.
          </p>
        ) : autoLines.length === 0 ? (
          <p className={BODY}>Nothing coming up. When DJs are drawn, their voting-week emails show here.</p>
        ) : (
          <>
            {settings.paused && (
              <p className="text-base font-semibold leading-relaxed text-gold">
                Automatic emails are paused, so none of these go until they&apos;re turned back on.
              </p>
            )}
            <ul className={`${CARD} divide-y divide-bone/10 overflow-hidden`}>
              {autoLines.map((l) => (
                <li key={l.key} className="px-4 py-3 sm:px-5">
                  <p className={`text-base leading-snug ${l.off ? "text-bone-dim" : "text-bone"}`}>
                    <span className="font-semibold text-acid">{l.when}</span>
                    <span className="text-bone-dim"> · </span>
                    {l.text}
                    {l.off && <span className="text-gold"> (won&apos;t go: {l.off})</span>}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className={SOFT}>
          These go by themselves: never send them by hand. To switch one off, skip it for one DJ, or see what it
          looks like, go to{" "}
          <Link href="/admin/email/automatic" className="text-bone underline decoration-bone/30 underline-offset-4">
            Automatic emails
          </Link>
          , where “What happened” lists the ones that already went. Emails you wrote that already went are in{" "}
          <Link href="/admin/email/sent" className="text-bone underline decoration-bone/30 underline-offset-4">
            Sent
          </Link>
          .
        </p>
      </section>

      {dueNow.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className={BODY}>
            {dueNow.length === 1 ? "One email is" : `${dueNow.length} emails are`} late: {dueNames.join("; ")}. It goes
            by itself at the next hourly check, or you can send it right now.
          </p>
          <ConfirmForm
            action={runOutboxNow}
            className="self-stretch sm:self-start"
            message={`Send ${dueNow.length === 1 ? "this" : `these ${dueNow.length}`} now?\n\n${dueNames
              .map((n) => `• ${n}`)
              .join("\n")}\n\nOnce it goes it can't be taken back.`}
          >
            <PillSubmit className={`${BTN_PRIMARY} w-full sm:w-auto`}>
              {dueNow.length === 1 ? "Send the late email now" : `Send the ${dueNow.length} late emails now`}
            </PillSubmit>
          </ConfirmForm>
        </div>
      )}
    </EmailFrame>
  );
}

function ScheduledRow({
  job,
  now,
  labelFor,
  counts,
}: {
  job: Job;
  now: number;
  labelFor: (key: string, stored?: string) => string;
  counts: Record<string, number>;
}) {
  const campaign = job.kind === CAMPAIGN_JOB_KIND ? parseCampaignPayload(job.payload) : null;
  const href = jobHref(job.kind, job.id);
  const error = (job.result as { error?: string } | null)?.error;
  const due = Date.parse(job.run_at) <= now;
  const failed = job.status === "failed";

  const what = campaign ? `“${campaign.subject}”` : jobLabel(job.kind, job.payload);
  const who = campaign
    ? campaign.audience === "custom"
      ? ` goes to ${people(campaign.recipients?.length ?? 0)} you picked`
      : ` goes to ${people(counts[campaign.audience] ?? 0)} (${labelFor(campaign.audience, campaign.audience_label)})`
    : "";
  const around = sendsAround(job.run_at);
  const timing =
    job.status === "running"
      ? "It's sending now."
      : failed
        ? `It didn't send${error ? `: ${error}` : "."}`
        : due
          ? `Late: should have gone ${around.day}, ${around.time}. It goes at the next hourly check, or use the button at the bottom to send it now.`
          : null;
  const at = around.text;
  const autoGroup = campaign && campaign.audience !== "custom" ? autoGroupOf(campaign.audience) : null;
  // "“Voting is open” goes to 3 people (Voters who asked for reminders) on Fri, Nov 6, around 12:05 PM."
  const first = campaign ? `${what}${who}${timing ? "" : ` on ${at}`}.` : `${what}.`;
  const second = timing ?? (campaign ? null : `Goes ${at}.`);

  return (
    <li className={`${CARD_BASE} flex flex-col gap-3 p-4 sm:p-5 ${failed ? "border-gold/40" : "border-bone/12"}`}>
      <p className={BODY}>{first}</p>
      {second && (
        <p className={`text-base leading-relaxed ${failed || (due && job.status === "scheduled") ? "text-gold" : "text-bone"}`}>
          {second}
        </p>
      )}
      {autoGroup && (
        <p className={SOFT}>
          {AUTO_ALREADY[autoGroup]}{" "}
          <Link href="/admin/email/automatic" className="text-bone underline decoration-bone/30 underline-offset-4">
            See the automatic emails
          </Link>
          .
        </p>
      )}
      {isSeasonOneJob(job.kind) && (
        <p className="text-base leading-relaxed text-gold">This is a Season 1 email. It won&apos;t go out this season.</p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {href && (
          <Link href={href} className={BTN_PLAIN}>
            Open
          </Link>
        )}
        {campaign && job.status === "scheduled" && (
          <Act
            action={editScheduledCampaign}
            fields={{ id: job.id }}
            label="Take off schedule & edit"
            pendingLabel="Opening…"
            confirm="This takes it off the schedule and opens it to edit, with the same time filled in. It won't go until you schedule it again. Go ahead?"
          />
        )}
        {job.status === "scheduled" && (
          <ConfirmForm
            action={cancelScheduledJob}
            message={
              campaign
                ? `Cancel “${campaign.subject}”? It won't go, and the words go back to your drafts.`
                : "Cancel this email? It won't go."
            }
          >
            <input type="hidden" name="id" value={job.id} />
            <PillSubmit className={BTN_WARN}>Cancel</PillSubmit>
          </ConfirmForm>
        )}
      </div>
    </li>
  );
}
