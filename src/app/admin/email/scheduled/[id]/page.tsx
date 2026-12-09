import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { ownerOnly } from "@/app/admin/OwnerOnly";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  challengerReminderPlan,
  lastNightPlan,
  weekFinalHoursPlan,
  weekResultsPlan,
  weekVotingOpenPlan,
  type ChallengerReminderPayload,
  type LastNightPayload,
  type WeekFinalHoursPayload,
  type WeekResultsPayload,
  type WeekVotingOpenPayload,
} from "@/lib/outbox";
import { campaignHtml } from "@/lib/email";
import { recipientsForAudience } from "@/lib/campaign-send";
import {
  CAMPAIGN_JOB_KIND,
  parseCampaignPayload,
  sendsAround,
  splitParagraphs,
} from "@/lib/scheduled-campaign";
import { parseBody } from "@/lib/email-blocks";
import { LETTER_TOKENS, type LetterTemplate } from "@/lib/results-email";
import { AdminPage, Panel } from "@/app/admin/Chrome";
import { PillSubmit } from "@/app/admin/SubmitButton";
import {
  cancelScheduledJob,
  editScheduledCampaign,
  saveScheduledLetter,
} from "@/app/admin/email/scheduled-actions";
import { ActButton } from "@/app/admin/ActButton";
import { ConfirmForm } from "@/app/admin/ConfirmForm";
import { AUTO_ALREADY, MAIN_LABEL, autoGroupOf } from "@/app/admin/email/ui";
import { requestNow } from "@/lib/request-now";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scheduled send", robots: { index: false } };
export const maxDuration = 60;

/**
 * What a scheduled job will actually send, before it sends it.
 *
 * A row in a list saying "Week One results, 12:05am" asks to be trusted. This
 * page is the answer to "trusted to send what, to whom, saying what" — the
 * standings as they stand this second, every recipient, and both letters in
 * full, rendered by the same function the job itself calls.
 *
 * Read live on every visit, deliberately. The letters are written from the
 * standings at fire time, so a preview pinned to when the job was armed would
 * be a picture of a different email. Open it at 11pm and again at 11:59 and
 * you should see it change if the board changed — that is the feature.
 */
export default async function ScheduledJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const blocked = await ownerOnly(`/admin/email/scheduled/${encodeURIComponent(id)}`, "Email");
  if (blocked) return blocked;
  if (!isSupabaseConfigured()) notFound();

  const supabase = createSupabaseAdminClient();

  const { data: job } = await supabase
    .from("scheduled_jobs")
    .select("id, kind, run_at, status, payload, result")
    .eq("id", id)
    .maybeSingle();

  if (
    !job ||
    ![
      "week_results",
      "week_voting_open",
      "week_final_hours",
      "last_night",
      "challenger_reminder",
      CAMPAIGN_JOB_KIND,
    ].includes(job.kind) &&
    job.kind !== "challenger_letters"
  ) {
    notFound();
  }

  // Banners are drawn by this server, so the preview has to fetch them from
  // it rather than from whatever is deployed to production.
  const head = await headers();
  const host = head.get("host") ?? "localhost:3000";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;

  if (job.kind === CAMPAIGN_JOB_KIND) {
    return (
      <CampaignJob
        job={job as { id: string; run_at: string; status: string; payload: unknown; result: unknown }}
        origin={origin}
      />
    );
  }

  if (job.kind === "week_voting_open") {
    return (
      <VotingOpenJob
        job={job as { id: string; run_at: string; status: string; payload: unknown }}
        origin={origin}
      />
    );
  }

  /* The challenger send has its own page, which shows all three letters and
     the full roster. Anyone landing here from an old link goes there. */
  if (job.kind === "challenger_letters") redirect("/admin/challenger");

  if (job.kind === "challenger_reminder") {
    return (
      <ChallengerReminderJob
        job={job as { id: string; run_at: string; status: string; payload: unknown }}
        origin={origin}
      />
    );
  }

  if (job.kind === "last_night") {
    return (
      <LastNightJob
        job={job as { id: string; run_at: string; status: string; payload: unknown }}
        origin={origin}
      />
    );
  }

  if (job.kind === "week_final_hours") {
    return (
      <FinalHoursJob
        job={job as { id: string; run_at: string; status: string; payload: unknown }}
        origin={origin}
      />
    );
  }

  const payload = job.payload as WeekResultsPayload;
  const plan = await weekResultsPlan(supabase, payload);

  const when = new Date(job.run_at).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const withEmail = plan.letters.filter((l) => l.to).length;
  const missing = plan.letters.filter((l) => !l.to).map((l) => l.stageName);

  return (
    <AdminPage
      eyebrow={`Scheduled · ${job.status}`}
      title={`${payload.week_label} results`}
      intro={`Fires ${when} MT. Everything below is rendered from the standings as they are right now, the job renders it again at send time, so if the board moves before then, so does this.`}
      action={
        job.status === "scheduled" ? (
          <form action={cancelScheduledJob}>
            <input type="hidden" name="id" value={job.id} />
            <PillSubmit className="rounded-full border border-bone/25 px-4 py-1.5 text-sm text-bone-dim hover:text-bone font-medium">
              Cancel this send
            </PillSubmit>
          </form>
        ) : undefined
      }
    >
      <Link
        href="/admin/email/scheduled"
        className="inline-flex min-h-11 items-center text-sm text-bone-dim hover:text-gold font-medium"
      >
        ← Back to scheduled
      </Link>

      <div className="mt-6 space-y-6">
        <Panel title="Who gets it">
          <div className="space-y-2 text-sm text-bone-dim">
            <p>
              <span className="text-bone">{withEmail}</span> of {plan.letters.length}{" "}
              competitors have an address on file
              {plan.winner ? (
                <>
                  , and the winner letter goes to{" "}
                  <span className="text-gold">{plan.winner}</span>.
                </>
              ) : (
                <>
                  . <span className="text-gold">First place is currently shared</span>,
                  so nobody gets the winner letter, everyone gets the standard one and
                  the job flags it for you.
                </>
              )}
            </p>
            {missing.length > 0 && (
              <p>
                No address, so no letter: {missing.join(", ")}.
              </p>
            )}
            {!plan.closed && (
              <p className="text-bone">
                Voting is still open. If this job somehow ran now it would refuse -
                it will only send once the windows have shut.
              </p>
            )}
          </div>

          <ol className="mt-4 divide-y divide-bone/10 border-t border-bone/10">
            {plan.ranked.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5"
              >
                <span className="w-8 font-mono text-sm text-bone-dim">
                  {row.rank}
                  {row.tied ? "=" : ""}
                </span>
                <span className="min-w-0 flex-1 text-sm text-bone">{row.stageName}</span>
                <span className="font-mono text-sm text-bone-dim">
                  {row.votes.toLocaleString()} votes
                  {row.doorVotes > 0 ? ` · ${row.doorVotes} at the door` : ""}
                </span>
                <span className="text-sm text-bone-dim font-medium">
                  {row.email ?? "no address"}
                </span>
              </li>
            ))}
          </ol>
        </Panel>

        {/* One of each, not fifteen near-identical ones. The letters differ
            only in the name, the number and the placing, so a full list is a
            scrolling exercise — what's worth reading is the winner's and a
            representative other. */}
        {(
          [
            { key: "winner" as const, letter: plan.letters.find((l) => l.winner) },
            { key: "standard" as const, letter: plan.letters.find((l) => !l.winner) },
          ] satisfies { key: "winner" | "standard"; letter: (typeof plan.letters)[number] | undefined }[]
        )
          .filter((entry) => entry.letter !== undefined)
          .map(({ key, letter }) => (
            <Panel
              key={key}
              title={key === "winner" ? "The winner letter" : "Everyone else's letter"}
              hint={`As it would go to ${letter!.stageName}${letter!.to ? ` · ${letter!.to}` : ""}${
                plan.edited[key] ? " · edited" : ""
              }`}
            >
              <p className="text-sm text-bone-dim font-medium">
                Subject
              </p>
              <p className="mt-1 text-sm text-bone">{letter!.subject}</p>

              <p className="mt-4 text-sm text-bone-dim font-medium">
                Preview line
              </p>
              <p className="mt-1 text-sm text-bone-dim">{letter!.preheader}</p>

              {/* The letter itself, not a description of it. Rendered by the
                  same function the job calls, in an iframe so the admin
                  panel's stylesheet cannot flatter it into looking better
                  than it will in an inbox. */}
              <iframe
                title={`${key} letter`}
                srcDoc={campaignHtml({
                  subject: letter!.subject,
                  preheader: letter!.preheader,
                  blocks: parseBody(letter!.paragraphs.join("\n\n")),
                  cta: letter!.cta,
                  banner: letter!.banner,
                  photo: letter!.photo,
                  origin,
                })}
                className="mt-5 h-[900px] w-full rounded-xl border border-bone/10 bg-black"
              />

              {job.status === "scheduled" && (
                <LetterEditor
                  jobId={job.id}
                  which={key}
                  template={plan.templates[key]}
                  edited={plan.edited[key]}
                />
              )}
            </Panel>
          ))}
      </div>
    </AdminPage>
  );
}

/**
 * The wording, open for rewriting.
 *
 * Closed by default. What matters on this page is what the email *says*, and
 * that is the rendered version above — the template with its placeholders
 * showing is the working copy, useful only at the moment you want to change
 * something.
 */
function LetterEditor({
  jobId,
  which,
  template,
  edited,
}: {
  jobId: string;
  which: "winner" | "standard";
  template: LetterTemplate;
  edited: boolean;
}) {
  const field =
    "mt-1 w-full rounded-lg border border-bone/20 bg-basement px-3 py-2 text-sm text-bone outline-none focus:border-gold";
  const label =
    "text-sm text-bone-dim font-medium";

  return (
    <details className="mt-6 border-t border-bone/10 pt-4">
      <summary className="cursor-pointer text-sm text-gold font-medium">
        Edit the wording{edited ? " · edited" : ""}
      </summary>

      <form action={saveScheduledLetter} className="mt-4 space-y-4">
        <input type="hidden" name="id" value={jobId} />
        <input type="hidden" name="which" value={which} />

        <div>
          <label className={label} htmlFor={`${which}-subject`}>
            Subject
          </label>
          <input
            id={`${which}-subject`}
            name="subject"
            defaultValue={template.subject}
            className={field}
          />
        </div>

        <div>
          <label className={label} htmlFor={`${which}-preheader`}>
            Preview line
          </label>
          <input
            id={`${which}-preheader`}
            name="preheader"
            defaultValue={template.preheader}
            className={field}
          />
        </div>

        <div>
          <label className={label} htmlFor={`${which}-body`}>
            Body, a blank line starts a new paragraph, **two asterisks** makes bold
          </label>
          <textarea
            id={`${which}-body`}
            name="body"
            rows={18}
            defaultValue={template.body}
            className={`${field} font-mono text-sm leading-relaxed`}
          />
        </div>

        {/* The numbers are not yours to type. Spelling one out by hand would
            be right for exactly one competitor and wrong for the other
            fourteen, so the editor gets placeholders and the job fills them
            per person when it runs. */}
        <div className="rounded-lg border border-bone/10 bg-basement/60 p-3">
          <p className={label}>Placeholders, filled per DJ when it sends</p>
          <ul className="mt-2 space-y-1">
            {LETTER_TOKENS.map((t) => (
              <li key={t.token} className="text-sm text-bone-dim">
                <code className="text-gold">{t.token}</code>, {t.means}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <PillSubmit className="rounded-full border border-acid/40 px-5 py-2 text-sm text-acid font-medium">
            Save wording
          </PillSubmit>
          <span className="text-sm text-bone-dim">
            Clear the body and save to put the original wording back.
          </span>
        </div>
      </form>
    </details>
  );
}


/**
 * The voting-is-open job, before it fires.
 *
 * Same principle as the results view: the cohort is read live, because the
 * field is not settled until the week's second night has finished, and a page
 * that showed the list captured when the job was armed would be a page about
 * a different send.
 */
async function VotingOpenJob({
  job,
  origin,
}: {
  job: { id: string; run_at: string; status: string; payload: unknown };
  origin: string;
}) {
  const supabase = createSupabaseAdminClient();
  const payload = job.payload as WeekVotingOpenPayload;
  const plan = await weekVotingOpenPlan(supabase, payload);

  const when = new Date(job.run_at).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const sample = plan.letters.find((l) => l.to && l.photo) ?? plan.letters[0];

  return (
    <AdminPage
      eyebrow={`Scheduled · ${job.status}`}
      title={plan.week ? `${plan.week.label}, voting is open` : "Voting is open"}
      intro={`Fires ${when} MT, to every active competitor in this week. Each letter carries that competitor's own name, their own photograph and a link to their own page, so nobody has to go and find themselves on the roster.`}
      action={
        job.status === "scheduled" ? (
          <form action={cancelScheduledJob}>
            <input type="hidden" name="id" value={job.id} />
            <PillSubmit className="rounded-full border border-bone/25 px-4 py-1.5 text-sm text-bone-dim hover:text-bone font-medium">
              Cancel this send
            </PillSubmit>
          </form>
        ) : undefined
      }
    >
      <Link
        href="/admin/email/scheduled"
        className="inline-flex min-h-11 items-center text-sm text-bone-dim hover:text-gold font-medium"
      >
        ← Back to scheduled
      </Link>

      <div className="mt-6 space-y-6">
        <Panel title="Who gets it">
          {!plan.week ? (
            <p className="text-sm text-gold">
              There is no week row for {payload.week_of}. This job would fail.
            </p>
          ) : (
            <div className="space-y-2 text-sm text-bone-dim">
              <p>
                <span className="text-bone">
                  {plan.letters.filter((l) => l.to).length}
                </span>{" "}
                of {plan.letters.length} competitors have an address on file.
              </p>
              {plan.missing.length > 0 && (
                <p className="text-gold">
                  No address, so no letter: {plan.missing.join(", ")}.
                </p>
              )}
              {!plan.open && (
                <p className="text-bone">
                  The window hasn&rsquo;t opened yet. If this job ran now it
                  would refuse, it only sends once voting is genuinely live.
                </p>
              )}
            </div>
          )}

          <ol className="mt-4 divide-y divide-bone/10 border-t border-bone/10">
            {plan.letters.map((letter) => (
              <li
                key={letter.slug}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5"
              >
                <span className="min-w-0 flex-1 text-sm text-bone">
                  {letter.stageName}
                </span>
                <span className="text-sm text-bone-dim font-medium">
                  {letter.photo ? "photo" : "no photo"}
                </span>
                <span className="text-sm text-bone-dim font-medium">
                  {letter.to ?? "no address"}
                </span>
              </li>
            ))}
          </ol>
        </Panel>

        {sample && (
          <Panel
            title="The letter"
            hint={`As it would go to ${sample.stageName}${sample.to ? ` · ${sample.to}` : ""}`}
          >
            <p className="text-sm text-bone-dim font-medium">
              Subject
            </p>
            <p className="mt-1 text-sm text-bone">{sample.subject}</p>

            <p className="mt-4 text-sm text-bone-dim font-medium">
              Preview line
            </p>
            <p className="mt-1 text-sm text-bone-dim">{sample.preheader}</p>

            <iframe
              title="Voting open letter"
              srcDoc={campaignHtml({
                subject: sample.subject,
                preheader: sample.preheader,
                blocks: parseBody(sample.paragraphs.join("\n\n")),
                cta: sample.cta,
                banner: sample.banner,
                photo: sample.photo,
                origin,
              })}
              className="mt-5 h-[900px] w-full rounded-xl border border-bone/10 bg-black"
            />
          </Panel>
        )}
      </div>
    </AdminPage>
  );
}

/**
 * The last-call job, before it fires.
 *
 * The standings are read now, so the order on this page is the order the
 * letters would state if the job ran this second. It will have moved by the
 * time it actually sends, and that is the point — every competitor is told
 * where they stand at the moment the email leaves, not where they stood when
 * somebody armed the job.
 */
async function FinalHoursJob({
  job,
  origin,
}: {
  job: { id: string; run_at: string; status: string; payload: unknown };
  origin: string;
}) {
  const supabase = createSupabaseAdminClient();
  const payload = job.payload as WeekFinalHoursPayload;
  const plan = await weekFinalHoursPlan(supabase, payload);

  const when = new Date(job.run_at).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  // The one in the middle of the field, because that is the letter most people
  // get. The leader's reads differently and is worth seeing too.
  const leader = plan.letters[0];
  const middle = plan.letters[Math.floor(plan.letters.length / 2)];
  const samples = [
    leader ? { key: "leader", label: "To whoever is leading", letter: leader } : null,
    middle && middle !== leader
      ? { key: "middle", label: "To everyone else", letter: middle }
      : null,
  ].filter(Boolean) as { key: string; label: string; letter: NonNullable<typeof leader> }[];

  return (
    <AdminPage
      eyebrow={`Scheduled · ${job.status}`}
      title={plan.week ? `${plan.week.label}, last call` : "Last call"}
      intro={`Fires ${when} MT. Each competitor is told the position they are in at the moment it sends, and no vote counts at all — those stay sealed until the window shuts.`}
      action={
        job.status === "scheduled" ? (
          <form action={cancelScheduledJob}>
            <input type="hidden" name="id" value={job.id} />
            <PillSubmit className="rounded-full border border-bone/25 px-4 py-1.5 text-sm text-bone-dim hover:text-bone font-medium">
              Cancel this send
            </PillSubmit>
          </form>
        ) : undefined
      }
    >
      <Link
        href="/admin/email/scheduled"
        className="inline-flex min-h-11 items-center text-sm text-bone-dim hover:text-gold font-medium"
      >
        ← Back to scheduled
      </Link>

      <div className="mt-6 space-y-6">
        <Panel title="Where they stand right now">
          {!plan.week ? (
            <p className="text-sm text-gold">
              There is no week row for {payload.week_of}. This job would fail.
            </p>
          ) : (
            <div className="space-y-2 text-sm text-bone-dim">
              <p>
                <span className="text-bone">
                  {plan.letters.filter((l) => l.to).length}
                </span>{" "}
                of {plan.letters.length} competitors have an address on file.{" "}
                {plan.over ? (
                  <span className="text-gold">
                    Voting has already closed, so this job would refuse to send.
                  </span>
                ) : (
                  <>
                    As of this moment there are{" "}
                    <span className="text-bone">{plan.hours} hours</span> left.
                  </>
                )}
              </p>
              {plan.missing.length > 0 && (
                <p className="text-gold">
                  No address, so no letter: {plan.missing.join(", ")}.
                </p>
              )}
            </div>
          )}

          {/* Counts deliberately absent here too. Staff can see the order on
              the standings page; putting numbers next to a preview of an email
              that withholds them invites pasting one into the other. */}
          <ol className="mt-4 divide-y divide-bone/10 border-t border-bone/10">
            {plan.letters.map((letter) => (
              <li
                key={letter.slug}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5"
              >
                <span className="w-24 shrink-0 font-mono text-sm text-gold">
                  {letter.place}
                </span>
                <span className="min-w-0 flex-1 text-sm text-bone">
                  {letter.stageName}
                </span>
                <span className="text-sm text-bone-dim font-medium">
                  {letter.to ?? "no address"}
                </span>
              </li>
            ))}
          </ol>
        </Panel>

        {samples.map(({ key, label, letter }) => (
          <Panel
            key={key}
            title={label}
            hint={`As it would go to ${letter.stageName}${letter.to ? ` · ${letter.to}` : ""}`}
          >
            <p className="text-sm text-bone-dim font-medium">
              Subject
            </p>
            <p className="mt-1 text-sm text-bone">{letter.subject}</p>

            <p className="mt-4 text-sm text-bone-dim font-medium">
              Preview line
            </p>
            <p className="mt-1 text-sm text-bone-dim">{letter.preheader}</p>

            <iframe
              title={`${key} last call`}
              srcDoc={campaignHtml({
                subject: letter.subject,
                preheader: letter.preheader,
                blocks: parseBody(letter.paragraphs.join("\n\n")),
                cta: letter.cta,
                banner: letter.banner,
                photo: letter.photo,
                origin,
              })}
              className="mt-5 h-[900px] w-full rounded-xl border border-bone/10 bg-black"
            />
          </Panel>
        ))}
      </div>
    </AdminPage>
  );
}


/**
 * The last-draw-night letter, and exactly who it reaches.
 *
 * The recipient list is the whole point of this page. Every other send here
 * goes to competitors on the board; this one goes to people who are not, and
 * getting that wrong means telling somebody who already played that Wednesday
 * is their last chance. The list is resolved live and shown in full.
 */
async function LastNightJob({
  job,
  origin,
}: {
  job: { id: string; run_at: string; status: string; payload: unknown };
  origin: string;
}) {
  const supabase = createSupabaseAdminClient();
  const payload = job.payload as LastNightPayload;
  const plan = await lastNightPlan(supabase, payload);

  const when = new Date(job.run_at).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const sample = plan.letters.find((l) => l.to && l.photo) ?? plan.letters[0];
  const sent = job.status === "done";

  return (
    <AdminPage
      eyebrow={`${sent ? "Sent" : "Scheduled"} · ${job.status}`}
      title="The last draw night"
      intro={`${sent ? "Went out" : "Fires"} ${when} MT, to everyone who entered and was never drawn. Competitors already on the board are excluded, published or not.`}
      action={
        job.status === "scheduled" ? (
          <form action={cancelScheduledJob}>
            <input type="hidden" name="id" value={job.id} />
            <PillSubmit className="rounded-full border border-bone/25 px-4 py-1.5 text-sm text-bone-dim hover:text-bone font-medium">
              Cancel this send
            </PillSubmit>
          </form>
        ) : undefined
      }
    >
      <Link
        href="/admin/email/sent?season=1"
        className="inline-flex min-h-11 items-center text-sm text-bone-dim hover:text-gold font-medium"
      >
        ← Back to the log
      </Link>

      <div className="mt-6 space-y-6">
        <Panel title="Who got it">
          <div className="space-y-2 text-sm text-bone-dim">
            <p>
              <span className="text-bone">{plan.letters.filter((l) => l.to).length}</span>{" "}
              entrants who are still in the hat.
              {plan.past && " The night has since passed."}
            </p>
            {plan.missing.length > 0 && (
              <p className="text-gold">
                No address, so no letter: {plan.missing.join(", ")}.
              </p>
            )}
          </div>

          <ol className="mt-4 grid gap-x-6 border-t border-bone/10 pt-3 sm:grid-cols-2">
            {plan.letters.map((letter) => (
              <li
                key={letter.to ?? letter.stageName}
                className="flex flex-wrap items-baseline gap-x-3 border-b border-bone/[0.06] py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-sm text-bone">
                  {letter.stageName}
                </span>
                <span className="text-sm text-bone-dim font-medium">
                  {letter.photo ? "photo" : "no photo"}
                </span>
              </li>
            ))}
          </ol>
        </Panel>

        {sample && (
          <Panel
            title="The letter"
            hint={`As it went to ${sample.stageName}${sample.to ? ` · ${sample.to}` : ""}`}
          >
            <p className="text-sm text-bone-dim font-medium">
              Subject
            </p>
            <p className="mt-1 text-sm text-bone">{sample.subject}</p>

            <iframe
              title="Last draw night letter"
              srcDoc={campaignHtml({
                subject: sample.subject,
                preheader: sample.preheader,
                blocks: parseBody(sample.paragraphs.join("\n\n")),
                cta: sample.cta,
                banner: sample.banner,
                photo: sample.photo,
                unsubscribeUrl: null,
                origin,
              })}
              className="mt-5 h-[1100px] w-full rounded-xl border border-bone/10 bg-black"
            />
          </Panel>
        )}
      </div>
    </AdminPage>
  );
}


/**
 * The bring-your-people letter, before it goes.
 *
 * Same shape as the others: who gets it, and the letter itself rendered by the
 * function the send calls. The roster matters here more than usual — it is
 * read from the standings at fire time, so a competitor who withdraws between
 * arming and noon drops off this list on their own.
 */
async function ChallengerReminderJob({
  job,
  origin,
}: {
  job: { id: string; run_at: string; status: string; payload: unknown };
  origin: string;
}) {
  const supabase = createSupabaseAdminClient();
  const payload = job.payload as ChallengerReminderPayload;
  const plan = await challengerReminderPlan(supabase, payload);

  const when = new Date(job.run_at).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const sample = plan.letters.find((l) => l.to && l.photo) ?? plan.letters[0];
  const sent = job.status === "done";

  return (
    <AdminPage
      eyebrow={`${sent ? "Sent" : "Scheduled"} · ${job.status}`}
      title={`${plan.label} · bring your people`}
      intro={`${sent ? "Went out" : "Fires"} ${when} MT, to the ${plan.letters.length} competitors playing that night. Every letter is the same except the name and the photograph.`}
      action={
        job.status === "scheduled" ? (
          <form action={cancelScheduledJob}>
            <input type="hidden" name="id" value={job.id} />
            <PillSubmit className="rounded-full border border-bone/25 px-4 py-1.5 text-sm text-bone-dim hover:text-bone font-medium">
              Cancel this send
            </PillSubmit>
          </form>
        ) : undefined
      }
    >
      <Link
        href="/admin/email/sent?season=1"
        className="inline-flex min-h-11 items-center text-sm text-bone-dim hover:text-gold font-medium"
      >
        ← Back to the log
      </Link>

      <div className="mt-6 space-y-6">
        <Panel title="Who gets it">
          <div className="space-y-2 text-sm text-bone-dim">
            <p>
              <span className="text-bone">
                {plan.letters.filter((l) => l.to).length}
              </span>{" "}
              of {plan.letters.length} competitors on that night have an address.
              {plan.past && " The night has already started, so this will refuse to send."}
            </p>
            {plan.missing.length > 0 && (
              <p className="text-gold">
                No address, so no letter: {plan.missing.join(", ")}.
              </p>
            )}
          </div>

          <ol className="mt-4 grid gap-x-6 border-t border-bone/10 pt-3 sm:grid-cols-2">
            {plan.letters.map((letter) => (
              <li
                key={letter.slug}
                className="flex flex-wrap items-baseline gap-x-3 border-b border-bone/[0.06] py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-sm text-bone">
                  {letter.stageName}
                </span>
                <span className="text-sm text-bone-dim font-medium">
                  {letter.to ? (letter.photo ? "photo" : "no photo") : "no address"}
                </span>
              </li>
            ))}
          </ol>
        </Panel>

        {sample && (
          <Panel
            title="The letter"
            hint={`As it ${sent ? "went" : "goes"} to ${sample.stageName}${sample.to ? ` · ${sample.to}` : ""}`}
          >
            <p className="text-sm text-bone-dim font-medium">
              Subject
            </p>
            <p className="mt-1 text-sm text-bone">{sample.subject}</p>
            <p className="mt-4 text-sm text-bone-dim font-medium">
              Preview line
            </p>
            <p className="mt-1 text-sm text-bone-dim">{sample.preheader}</p>

            <iframe
              title="Challenger reminder letter"
              srcDoc={campaignHtml({
                subject: sample.subject,
                preheader: sample.preheader,
                blocks: parseBody(sample.paragraphs.join("\n\n")),
                cta: sample.cta,
                banner: sample.banner,
                photo: sample.photo,
                unsubscribeUrl: null,
                origin,
              })}
              className="mt-5 h-[1250px] w-full rounded-xl border border-bone/10 bg-black"
            />
          </Panel>
        )}
      </div>
    </AdminPage>
  );
}

/**
 * A "send later" email, before it goes.
 *
 * When, to whom as the group stands right now, and the email itself rendered
 * by the function the send calls. The group is resolved again at send time,
 * so the count here can move, and the page says so.
 */
async function CampaignJob({
  job,
  origin,
}: {
  job: { id: string; run_at: string; status: string; payload: unknown; result: unknown };
  origin: string;
}) {
  const payload = parseCampaignPayload(job.payload);
  if (!payload) notFound();

  const pending = job.status === "scheduled";
  const { audience, recipients } = pending
    ? await recipientsForAudience(payload.audience, (payload.recipients ?? []).join(","))
    : { audience: null, recipients: [] };
  const around = sendsAround(job.run_at);
  const now = await requestNow();
  const late = pending && Date.parse(job.run_at) <= now;
  const result = (job.result ?? null) as { sent?: number; failed?: string[]; error?: string } | null;
  const audienceName = MAIN_LABEL[payload.audience] ?? audience?.label ?? payload.audience_label;
  const autoGroup = payload.audience === "custom" ? null : autoGroupOf(payload.audience);
  const STATUS_WORDS: Record<string, string> = {
    scheduled: late ? "late" : "waiting to go",
    running: "sending now",
    done: "sent",
    failed: "didn't send",
    canceled: "cancelled",
  };

  return (
    <AdminPage
      eyebrow={`Scheduled email · ${STATUS_WORDS[job.status] ?? job.status}`}
      title={payload.subject}
      intro={
        late
          ? `Late: should have gone ${around.day}, ${around.time}, Denver time, to ${audienceName}. It goes at the next hourly check, or send it now from Scheduled. Scheduled by ${payload.scheduled_by}.`
          : pending
            ? `Goes out ${around.text}, Denver time, to ${audienceName}. Emails set for later go once an hour, at about five past. Scheduled by ${payload.scheduled_by}.`
            : `Was set for ${around.text}, to ${audienceName}.`
      }
      action={
        pending ? (
          <div className="flex flex-wrap items-start gap-2">
            <ActButton
              action={editScheduledCampaign}
              fields={{ id: job.id }}
              label="Take off schedule & edit"
              pendingLabel="Opening…"
              confirm="This takes it off the schedule and opens it in Write an email, with the same time filled in. It won't go until you schedule it again. Go ahead?"
            />
            <ConfirmForm
              action={cancelScheduledJob}
              message={`Cancel "${payload.subject}"? It won't go, and the words go back to your drafts.`}
            >
              <input type="hidden" name="id" value={job.id} />
              <PillSubmit className="inline-flex min-h-11 items-center rounded-full border border-gold/40 px-5 text-sm font-semibold text-gold hover:bg-gold/10">
                Cancel this send
              </PillSubmit>
            </ConfirmForm>
          </div>
        ) : undefined
      }
    >
      <Link
        href="/admin/email/scheduled"
        className="inline-flex min-h-11 items-center text-sm text-bone-dim hover:text-gold font-medium"
      >
        ← Back to scheduled
      </Link>

      <div className="mt-6 space-y-6">
        <Panel title="Who gets it">
          <div className="space-y-2 text-sm text-bone-dim">
            {pending ? (
              <p>
                <span className="text-bone">{audienceName}</span>:{" "}
                <span className="text-bone">{recipients.length}</span>{" "}
                {recipients.length === 1 ? "person" : "people"} right now (
                {payload.count_at_schedule} when it was scheduled). The group is
                counted again at send time.
                {!audience && (
                  <span className="text-gold"> That group no longer exists, so this would send to nobody.</span>
                )}
              </p>
            ) : (
              <p>
                {result?.error
                  ? `Didn't send: ${result.error}`
                  : `Sent to ${result?.sent ?? 0}${
                      result?.failed?.length ? `, ${result.failed.length} failed` : ""
                    }.`}
              </p>
            )}
            <p>Cancelling puts the email back in Drafts.</p>
            {autoGroup && (
              <p className="text-bone">
                {AUTO_ALREADY[autoGroup]}{" "}
                <Link href="/admin/email/automatic" className="underline decoration-bone/30 underline-offset-4">
                  See the automatic emails
                </Link>
                .
              </p>
            )}
          </div>
        </Panel>

        <Panel title="The email">
          <p className="text-sm text-bone-dim font-medium">Subject</p>
          <p className="mt-1 text-sm text-bone">{payload.subject}</p>
          <iframe
            title="Scheduled email"
            srcDoc={campaignHtml({
              subject: payload.subject,
              preheader: payload.preheader || undefined,
              blocks: parseBody(splitParagraphs(payload.body).join("\n\n")),
              cta:
                payload.cta_label && payload.cta_url
                  ? { label: payload.cta_label, url: payload.cta_url }
                  : null,
              unsubscribeUrl: null,
              origin,
            })}
            className="mt-5 h-[1100px] w-full rounded-xl border border-bone/10 bg-black"
          />
        </Panel>
      </div>
    </AdminPage>
  );
}
