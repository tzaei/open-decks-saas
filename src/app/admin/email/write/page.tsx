import { OwnerOnly } from "../../OwnerOnly";
import Link from "next/link";
import { headers } from "next/headers";

import { requestNow } from "@/lib/request-now";
import { allAudienceCounts, allAudiences, audienceByKey, audienceSendStates, listContacts } from "@/lib/audiences";
import { isAiConfigured } from "@/lib/campaign-ai";
import { listCampaigns } from "@/lib/campaigns";
import { WriteFlow, type Step } from "../WriteFlow";
import { emailUser, loadAutoNotes, shortWhen } from "../email-data";
import { EmailFrame, MAIN_LABEL, SOFT } from "../ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Write an email", robots: { index: false } };

/**
 * A send holds the request open until the last address is away, and the
 * provider's rate limit means that is roughly half a second per person. The
 * platform default would cut a send to a few dozen people off partway, so this
 * buys room for around five hundred — well past any audience this competition
 * will have. Past that, sending needs to move to a queue rather than a longer
 * timeout.
 */
export const maxDuration = 300;

/**
 * Admin → Email → Write an email: four steps, one at a time. Who gets it,
 * write it, check it, send it. Owner only.
 *
 * Arrives with something already in it from a few places: a draft to
 * continue (`?draft=`), a template (`?template=`), an email sent before
 * (`?again=`), a reply from the inbox (`?to=&subject=`), or a scheduled email
 * taken off the schedule to change (`?draft=&at=`).
 */
export default async function WritePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { user, owner } = await emailUser();
  if (!owner) return <OwnerOnly area="Email" />;
  const now = await requestNow();

  const [counts, sendStates, contacts, log, params, audiences, autoNotes] = await Promise.all([
    allAudienceCounts(),
    audienceSendStates(),
    listContacts(),
    listCampaigns(),
    searchParams,
    allAudiences(),
    loadAutoNotes(now).catch(() => ({ djs: "", voters: "" })),
  ]);

  // The live preview's header picture comes from this server, so it shows
  // the file about to be deployed.
  const head = await headers();
  const host = head.get("host") ?? "localhost:3000";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;

  const labelFor = (key: string) =>
    key === "custom"
      ? "people you picked"
      : (MAIN_LABEL[key] ??
        audiences.find((a) => a.key === key)?.label ??
        audienceByKey(key)?.label ??
        "a group from before");

  const str = (v: unknown) => (typeof v === "string" ? v : null);

  const wanted = str(params.draft);
  const reopened = wanted ? log.drafts.find((d) => d.id === wanted) : undefined;
  // Using a template hands its text over with no id, so the first keystroke
  // makes a fresh draft and the template itself is never touched.
  const tplWanted = str(params.template);
  const template = !reopened && tplWanted ? log.templates.find((t) => t.id === tplWanted) : undefined;
  // Sending something again: the text comes back as a new email with no id,
  // so the record of what went out is never edited. The group is counted
  // again: "everyone in the hat" means whoever is in it today.
  const againWanted = str(params.again);
  const again = !reopened && !template && againWanted ? log.sent.find((c) => c.id === againWanted) : undefined;
  // A reply from the inbox, or a scheduled send to picked people being changed.
  const replyTo = str(params.to);
  const replySubject = str(params.subject) ?? "";
  // A scheduled email being changed comes back with the time it was set for.
  const at = str(params.at);
  const sendAt = at && Number.isFinite(Date.parse(at)) && Date.parse(at) > now ? at : undefined;

  const initial = reopened
    ? { ...reopened, recipientsText: reopened.audience === "custom" && replyTo ? replyTo : "", sendAt }
    : template
      ? { ...template, id: null }
      : again
        ? { ...again, id: null, recipientsText: again.audience === "custom" ? (again.recipients ?? []).join(", ") : "" }
        : replyTo
          ? {
              id: null,
              audience: "custom",
              subject: replySubject,
              preheader: "",
              body: "",
              cta_label: "",
              cta_url: "",
              recipientsText: replyTo,
            }
          : null;
  // Keyed by what was asked for, not by what was found: once a draft is sent
  // or scheduled it is gone, and a key that changed then would wipe the
  // "Sent" screen the moment the page refreshed.
  const flowKey = wanted
    ? `draft-${wanted}`
    : tplWanted
      ? `tpl-${tplWanted}`
      : againWanted
        ? `again-${againWanted}`
        : replyTo
          ? `re-${replyTo}`
          : "new";

  const note = reopened
    ? at
      ? "You're changing a scheduled email. It won't go until you schedule it again."
      : `You're continuing your draft “${reopened.subject || "No subject yet"}”.`
    : template
      ? `You're starting from the template “${template.subject}”.`
      : again
        ? `You're sending “${again.subject}” again, as a new email.`
        : replyTo
          ? `You're replying to ${replyTo}.`
          : null;

  // A draft or a reply already knows who it's for: open on the writing.
  // Starting from a template or a past send, check who first.
  const startAt: Step = reopened || replyTo ? 2 : 1;

  // Unfinished drafts are offered only on a fresh start.
  const drafts =
    flowKey === "new"
      ? log.drafts.map((d) => ({
          id: d.id,
          subject: d.subject,
          to: labelFor(d.audience),
          changed: shortWhen(d.updated_at),
        }))
      : [];

  return (
    <EmailFrame title="Write an email">
      {log.tableMissing && (
        <p className={SOFT}>
          Drafts aren&apos;t being saved on this site yet, so finish and send in one go. Sending still works.
        </p>
      )}

      {note && (
        <p className="flex flex-wrap items-center gap-x-3 text-base leading-relaxed text-bone">
          {note}
          <Link
            href="/admin/email/write"
            className="inline-flex min-h-11 items-center text-bone-dim underline decoration-bone/40 underline-offset-4 hover:text-bone"
          >
            Start a new one instead
          </Link>
        </p>
      )}

      <WriteFlow
        key={flowKey}
        audiences={audiences}
        counts={counts}
        sendStates={sendStates}
        contacts={contacts}
        aiReady={isAiConfigured()}
        me={user.email ?? null}
        headerUrl={`${origin}/email/s2-header.jpg`}
        initial={initial}
        startAt={startAt}
        templates={log.templates.map((t) => ({ id: t.id, subject: t.subject }))}
        drafts={drafts}
        autoNotes={autoNotes}
      />
    </EmailFrame>
  );
}
