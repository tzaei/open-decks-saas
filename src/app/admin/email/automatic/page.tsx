import Link from "next/link";
import { Fragment } from "react";

import { Act } from "../Act";
import { AutoStatus } from "../AutoStatus";
import { AutoSwitch } from "../AutoSwitch";
import { AutomaticEditor, type EditableField } from "../AutomaticEditor";
import { FinalHoursForm } from "../FinalHoursForm";
import { sendAutoTest, setFinalHoursBefore, skipAutoEmail, undoSkipAutoEmail } from "../auto-actions";
import { autoEmailName, emailUser, groupWho, loadAutomatic } from "../email-data";
import { BODY, BTN_PLAIN, CARD, Chevron, EmailFrame, H2, ROW_SUMMARY, SOFT } from "../ui";
import { requestNow } from "@/lib/request-now";
import { seasonStart } from "@/lib/audiences";
import { configuredWindow, daysAt, denverDayAndTime, sampleAutoEmail, type AutoRowKey } from "@/lib/auto-email-samples";
import { listAutomaticEmails } from "@/lib/campaigns";
import { COPY_FIELDS, getCopy } from "@/lib/copy";
import { denverShort } from "@/lib/email-s2";
import { plainSendError } from "@/lib/campaign-send";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  daySentence,
  loadVoterReminderAdmin,
  REMINDER_NAME,
  type VoterReminderAdmin,
} from "@/lib/voter-reminders";
import {
  FINAL_HOURS_MAX,
  FINAL_HOURS_MIN,
  votingStages,
  type AutoKind,
  type PlannedState,
  type UpNextGroup,
} from "@/lib/voting-mail";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automatic emails", robots: { index: false } };

/**
 * Admin → Email → Automatic emails: what the site sends by itself.
 *
 * Read top to bottom like a note from whoever set it up: are they on, what
 * goes and when (one sentence per email, with its switch), what is about to
 * go, and what already went. Tap a sentence for its preview and a test; tap
 * something coming up to skip it for one DJ.
 *
 * The voter reminder is on the same page: it goes to voters who ticked the
 * consent box, never to a DJ. Only counts are shown for it, never an address.
 *
 * Every admin can read this. Only the owner account changes anything.
 */

const DAY_MS = 86_400_000;
/** "What happened" rows shown before "Show more". */
const LOG_SHOWN = 8;
const LOG_MAX = 50;
/** "Coming up" rows shown before "Show more". */
const NEXT_SHOWN = 6;

type LogRow = {
  id: string;
  kind: string;
  seq: number;
  status: string;
  detail: string | null;
  created_at: string;
  updated_at: string | null;
  djs: { stage_name: string } | { stage_name: string }[] | null;
  /** An entry still in the hat ("Still in the hat" goes to sign-ups, not DJs). */
  signups?: { stage_name: string } | { stage_name: string }[] | null;
};

/** What happens to one DJ's copy of something coming up, in words. */
const DJ_STATE: Record<PlannedState, string> = {
  scheduled: "Will get it",
  due: "Going within the hour",
  skipped: "Skipped",
  off: "Won't get it: this email is switched off",
  paused: "Won't get it while automatic emails are paused",
};

export default async function AutomaticEmailsPage() {
  const { owner } = await emailUser();
  const now = await requestNow();
  const supabase = createSupabaseAdminClient();

  const noReminders: VoterReminderAdmin = { asked: 0, upcoming: [], handledToday: 0, days: [], ok: false };
  const [auto, t, ledger, since, voters] = await Promise.all([
    loadAutomatic(now),
    getCopy(),
    listAutomaticEmails(),
    seasonStart(),
    loadVoterReminderAdmin(supabase, now).catch(() => noReminders),
  ]);
  const { settings, groups } = auto;
  const N = settings.finalHoursBefore;

  /* This season's sign-up receipts, from the email ledger. */
  const sinceMs = since ? Date.parse(since) : Number.NaN;
  const receipts = ledger.filter(
    (a) =>
      a.kind === "signup_confirmation" &&
      (!Number.isFinite(sinceMs) || (a.sent_at !== null && Date.parse(a.sent_at) >= sinceMs)),
  );

  let log: LogRow[] = [];
  let sentRows: { kind: string; updated_at: string | null; created_at: string }[] = [];
  try {
    const [logRes, sentRes] = await Promise.all([
      supabase
        .from("auto_emails")
        .select("id, kind, seq, status, detail, created_at, updated_at, djs(stage_name), signups(stage_name)")
        .order("updated_at", { ascending: false })
        .limit(LOG_MAX)
        .then(async (r) =>
          // Before migration 0043 the log has no sign-up column to join.
          r.error
            ? await supabase
                .from("auto_emails")
                .select("id, kind, seq, status, detail, created_at, updated_at, djs(stage_name)")
                .order("updated_at", { ascending: false })
                .limit(LOG_MAX)
            : r,
        ),
      supabase
        .from("auto_emails")
        .select("kind, updated_at, created_at")
        .eq("status", "sent")
        .order("updated_at", { ascending: false })
        .limit(1000),
    ]);
    log = (logRes.data ?? []) as unknown as LogRow[];
    sentRows = sentRes.data ?? [];
  } catch {
    // The status card already says the log can't be read.
  }

  /* The receipt's subject is the one line of it that can be changed here. */
  let wording: EditableField[] = [];
  if (owner) {
    const { data: copyRows } = await supabase.from("site_copy").select("key, value").in("key", ["email.signup_subject"]);
    const override = new Map((copyRows ?? []).map((r) => [r.key as string, (r.value as string) ?? ""]));
    wording = COPY_FIELDS.filter((f) => f.key === "email.signup_subject").map((f) => {
      const changed = override.get(f.key)?.trim();
      return {
        key: f.key,
        label: "Subject line",
        value: f.value,
        current: changed || f.value,
        edited: Boolean(changed),
        multiline: f.multiline,
        hint: f.hint,
      };
    });
  }

  // The voting window anyone drawn now gets, to say "when" in real days.
  const window = configuredWindow(t);
  const stages = votingStages(Date.parse(window.opensAt), Date.parse(window.closesAt), N);
  const at = (kind: string) => daysAt(stages.filter((s) => s.kind === kind).map((s) => s.at));
  const closeDay = denverDayAndTime(Date.parse(window.closesAt));

  const lastSent = (times: (string | null)[]) => {
    const ms = times.map((x) => Date.parse(x ?? "")).filter(Number.isFinite);
    if (!ms.length) return "It hasn't gone to anyone yet.";
    const week = ms.filter((x) => x > now - 7 * DAY_MS).length;
    return `Last sent ${denverShort(new Date(Math.max(...ms)))}. ${week} sent in the last 7 days.`;
  };
  const autoStats = (kind: AutoKind) =>
    lastSent(sentRows.filter((r) => r.kind === kind).map((r) => r.updated_at ?? r.created_at));

  const hoursWord = `${N} hour${N === 1 ? "" : "s"}`;

  /* The voter reminder: how many asked, when it last went, and how many. */
  const reminderStats = (() => {
    if (!voters.ok) return "Its log isn't set up yet (migration 0042), so it can't send. Tell whoever looks after the site.";
    const asked = `${voters.asked} ${voters.asked === 1 ? "voter has" : "voters have"} asked for it.`;
    const sentDays = voters.days.filter((d) => d.sent > 0);
    if (!sentDays.length) return `${asked} It hasn't gone to anyone yet.`;
    const weekAgo = new Date(now - 7 * DAY_MS).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
    const week = voters.days.filter((d) => d.day > weekAgo).reduce((n, d) => n + d.sent, 0);
    return `${asked} Last sent ${denverShort(new Date(sentDays[0]!.lastAt))}. ${week} sent in the last 7 days.`;
  })();
  const rows: { key: AutoRowKey; name: string; sentence: string; stats: string; extra?: React.ReactNode }[] = [
    {
      key: "receipt",
      name: "Sign-up receipt",
      sentence: "When someone signs up, they get a receipt straight away.",
      stats: lastSent(receipts.map((r) => r.sent_at)),
      extra:
        owner && wording.length > 0 ? (
          <details className="group/w rounded-xl border border-bone/12">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 text-base text-bone [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="text-bone-dim transition-transform group-open/w:rotate-90">
                ›
              </span>
              Change the subject line
            </summary>
            <div className="border-t border-bone/10 p-3">
              <AutomaticEditor fields={wording} />
            </div>
          </details>
        ) : null,
    },
    {
      key: "code",
      name: "Voting code",
      sentence: "When someone votes for the first time, they get a code that makes their vote count.",
      stats: "One for each new voter.",
    },
    {
      key: "drawn",
      name: "You've been drawn",
      sentence: "At 8 AM the morning after an Open Decks night, each DJ still drawn gets “You've been drawn”. Not at the draw itself, so anyone put back in the hat that night never gets it.",
      stats: autoStats("drawn"),
    },
    {
      key: "voting_open",
      name: "Voting is open",
      sentence: `When their voting opens (${at("voting_open")}), each drawn DJ gets “Voting is open”.`,
      stats: autoStats("voting_open"),
    },
    {
      key: "daily",
      name: "Daily reminder",
      sentence: `Every day while voting runs (${at("daily") || "once a day"}), each drawn DJ gets a reminder with their place.`,
      stats: autoStats("daily"),
    },
    {
      key: "final_hours",
      name: `Last ${hoursWord}`,
      sentence: `${hoursWord.replace(/^./, (c) => c.toUpperCase())} before voting closes (${at("final_hours")}), each drawn DJ gets a last call.`,
      stats: autoStats("final_hours"),
      extra: owner ? (
        <FinalHoursForm action={setFinalHoursBefore} hours={N} min={FINAL_HOURS_MIN} max={FINAL_HOURS_MAX} />
      ) : null,
    },
    {
      key: "closed",
      name: "Voting closed",
      sentence: `When voting closes (${at("closed")}), each drawn DJ gets “Voting closed” with their final place.`,
      stats: autoStats("closed"),
    },
    {
      key: "hat_tonight",
      name: "In the hat tonight",
      sentence:
        "At 10 AM on each Open Decks night after the first, everyone in the hat gets an email about tonight's draw. People who've been around since an earlier night get “Still in the hat”: check in tonight for another chance to be drawn. People who signed up since the last night get “You're in the hat”: welcome, how check-in works, what to bring. The last one says it's the last chance.",
      stats: autoStats("hat_tonight"),
    },
    {
      key: "no_need_tonight",
      name: "You don't need to come tonight",
      sentence:
        "The same morning, every DJ already drawn gets “You don't need to come tonight”: they're through to the Knockouts. Stops once the Knockout night schedule is confirmed.",
      stats: autoStats("no_need_tonight"),
    },
    {
      key: "challenger_battle",
      name: "Your Knockout battle",
      sentence:
        "When you confirm the Knockout night schedule, each DJ gets “Your Knockout battle” within the hour: the day, when to arrive, their opponent and both seeds. The three in the three-way battle are each told both opponents and that only one of them goes through.",
      stats: autoStats("challenger_battle"),
    },
    {
      key: "challenger_moved",
      name: "Your battle moved",
      sentence:
        "Changes to the battles email nobody until a manager taps Publish changes (DJ check-in or Knockout nights). An hour later, each DJ whose battle changed gets one email saying where they stand now: their new night and opponent (“Your battle moved”, replacing the earlier email), straight through to the Quarter Finals, on the waiting list for a new night, or out because they didn't show.",
      stats: autoStats("challenger_moved"),
    },
    {
      key: "challenger_reminder",
      name: "Knockout night reminder",
      sentence: "At 10 AM on the day of their battle, every DJ in it gets a Knockout night reminder.",
      stats: autoStats("challenger_reminder"),
    },
    {
      key: "challenger_result",
      name: "Knockout result",
      sentence:
        "An hour after a Knockout night's results are published, everyone who played gets their result: winners hear about the Quarter Finals, everyone else gets a thank-you.",
      stats: autoStats("challenger_result"),
    },
    {
      key: "voter_reminder",
      name: "Voter reminders",
      sentence:
        "Each morning voting is open (10 AM), everyone who ticked the box and has already voted for this night, but not yet that day, gets one reminder.",
      stats: reminderStats,
    },
  ];

  /* One log: the voting-week emails and this season's sign-up receipts. */
  const entries = [
    ...log.map((r) => {
      const dj = (Array.isArray(r.djs) ? r.djs[0] : r.djs) ?? (Array.isArray(r.signups) ? r.signups[0] : r.signups);
      return {
        id: `a-${r.id}`,
        name: autoEmailName(r.kind, r.seq, N),
        to: dj?.stage_name ?? "a DJ no longer on the board",
        at: r.updated_at ?? r.created_at,
        status: r.status,
        detail: r.detail,
        line: null as string | null,
      };
    }),
    ...receipts.map((r) => ({
      id: `r-${r.id}`,
      name: "Sign-up receipt",
      to: r.email,
      at: r.sent_at ?? "",
      status: "sent",
      detail: null as string | null,
      line: null as string | null,
    })),
    // One sentence per day for the voter reminder. Counts only, no addresses.
    ...voters.days.map((d) => {
      const words = daySentence(d);
      return {
        id: `v-${d.day}`,
        name: REMINDER_NAME,
        to: "",
        at: d.lastAt,
        status: d.sent === 0 && d.failed > 0 ? "failed" : "sent",
        detail: words.detail,
        line: words.line as string | null,
      };
    }),
  ]
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
    .slice(0, LOG_MAX);

  const entryRow = (e: (typeof entries)[number]) => {
    const detail = entryDetail(e);
    const verb =
      e.status === "sent"
        ? "Sent"
        : e.status === "sending"
          ? "Sending"
          : e.status === "failed"
            ? "Couldn't send"
            : "Didn't send";
    return (
      <li key={e.id} className="px-4 py-3.5 sm:px-5">
        <p className={`text-base leading-snug ${e.status === "failed" ? "text-gold" : "text-bone"}`}>
          {e.line ?? (
            <>
              {verb} “{e.name}” to <span className="break-words">{e.to}</span>
            </>
          )}
          {e.at ? <span className="text-bone-dim"> — {denverShort(new Date(e.at))}</span> : null}
        </p>
        {detail && <p className={`mt-1 break-words ${SOFT}`}>{detail}</p>}
      </li>
    );
  };

  const groupRow = (g: UpNextGroup) => {
    const name = autoEmailName(g.kind, g.seq, N);
    const going = g.state === "scheduled" || g.state === "due";
    return (
      <li key={`${g.kind}-${g.seq}-${g.at}`}>
        <details className="group">
          <summary className={ROW_SUMMARY}>
            <span className="min-w-0 flex-1 text-base leading-snug text-bone">
              <span className="text-bone-dim">{g.state === "due" ? "Within the hour" : denverShort(new Date(g.at))} — </span>
              “{name}” to {groupWho(g)}
              {g.skipped > 0 && going && <span className="text-bone-dim"> ({g.skipped} skipped)</span>}
              {!going && (
                <span className="text-bone-dim">
                  {" "}
                  (won&apos;t go: {g.state === "off" ? "switched off" : g.state === "paused" ? "paused" : "skipped"})
                </span>
              )}
            </span>
            <Chevron turns />
          </summary>
          <ul className="divide-y divide-bone/[0.07] border-t border-bone/10 bg-basement/30">
            {g.djs.map((d) => {
              const fields = { dj: d.djId, kind: g.kind, seq: String(g.seq) };
              return (
                <li key={d.djId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5">
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block text-base text-bone">{d.stageName}</span>
                    <span className={`block ${SOFT}`}>
                      {DJ_STATE[d.state]}
                      {d.signup && (d.fresh ? " · New sign-up: gets “You're in the hat”" : " · Gets “Still in the hat”")}
                    </span>
                  </span>
                  {owner && d.state === "skipped" && (
                    <Act action={undoSkipAutoEmail} fields={fields} label="Put it back" pendingLabel="Putting back…" />
                  )}
                  {owner && (d.state === "scheduled" || d.state === "off" || d.state === "paused") && (
                    <Act
                      action={skipAutoEmail}
                      fields={fields}
                      label="Skip"
                      pendingLabel="Skipping…"
                      confirm={`Don't send “${name}” to ${d.stageName}?`}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      </li>
    );
  };

  /* Coming up: the DJ emails and the voter reminder's days, soonest first. */
  type ReminderNext = VoterReminderAdmin["upcoming"][number];
  const reminderState: PlannedState = settings.paused ? "paused" : !settings.voterReminder ? "off" : "scheduled";
  const reminderRow = (r: ReminderNext) => {
    // Today's count leaves out whoever has already been handled today.
    const n = r.due ? Math.max(0, voters.asked - voters.handledToday) : voters.asked;
    const going = reminderState === "scheduled";
    return (
      <li key={`voters-${r.day}`} className="px-4 py-3.5 sm:px-5">
        <p className="text-base leading-snug text-bone">
          <span className="text-bone-dim">{r.due ? "Within the hour" : denverShort(new Date(r.at))} — </span>
          “{REMINDER_NAME}” to {n} {n === 1 ? "person" : "people"}
          {!going && (
            <span className="text-bone-dim"> (won&apos;t go: {reminderState === "off" ? "switched off" : "paused"})</span>
          )}
        </p>
      </li>
    );
  };
  const nextItems = [
    ...groups.map((g) => ({ at: g.state === "due" ? 0 : g.at, key: `g-${g.kind}-${g.seq}-${g.at}`, row: () => groupRow(g) })),
    ...voters.upcoming.map((r) => ({ at: r.due ? 0 : r.at, key: `v-${r.day}`, row: () => reminderRow(r) })),
  ]
    .sort((a, b) => a.at - b.at || a.key.localeCompare(b.key))
    .map((item) => <Fragment key={item.key}>{item.row()}</Fragment>);

  return (
    <EmailFrame
      title="Automatic emails"
      intro={
        owner
          ? "The site sends these by itself within the hour they're due. Each DJ gets each one once; each voter who asked gets one reminder a day."
          : "The site sends these by itself within the hour they're due. Only the owner account can change them."
      }
    >
      <AutoStatus {...auto} now={now} canEdit={owner} />

      {/* ------------------------------------------------ what goes out */}
      <section aria-labelledby="what" className="flex flex-col gap-2">
        <h2 id="what" className={H2}>
          What goes out by itself
        </h2>
        <ul className={`${CARD} divide-y divide-bone/10 overflow-hidden`}>
          {rows.map((row) => {
            const switchable = row.key !== "receipt" && row.key !== "code";
            const on = !switchable
              ? true
              : row.key === "voter_reminder"
                ? settings.voterReminder
                : settings.on[row.key as AutoKind];
            const message = sampleAutoEmail(row.key, t, { finalHoursBefore: N });
            return (
              <li key={row.key} className="flex items-start gap-2 pr-3 sm:pr-4">
                <details className="group min-w-0 flex-1">
                  <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 py-3 pl-4 pr-1 transition-colors hover:bg-bone/[0.03] sm:pl-5 [&::-webkit-details-marker]:hidden">
                    <span className={`min-w-0 flex-1 text-base leading-snug ${on ? "text-bone" : "text-bone-dim"}`}>
                      {row.sentence}
                      {!on && " It's switched off."}
                    </span>
                    <span className="pt-0.5">
                      <Chevron turns />
                    </span>
                  </summary>
                  <div className="flex flex-col gap-3 px-4 pb-4 sm:px-5">
                    <p className={SOFT}>
                      Subject: <span className="text-bone">“{message.subject}”</span>
                    </p>
                    <p className={SOFT}>{row.stats}</p>
                    {row.extra}
                    <div className="flex flex-wrap items-start gap-2">
                      <Link href={`/admin/email/preview#auto-${row.key}`} className={BTN_PLAIN}>
                        See what it looks like
                      </Link>
                      {owner && (
                        <Act action={sendAutoTest} fields={{ key: row.key }} label="Send me a test" pendingLabel="Sending…" />
                      )}
                    </div>
                  </div>
                </details>
                <div className="pt-1">
                  {switchable && owner ? (
                    <AutoSwitch
                      which={row.key}
                      name={row.name}
                      on={on}
                      who={row.key === "voter_reminder" ? "voter" : "DJ"}
                    />
                  ) : (
                    <span className={`inline-flex min-h-12 items-center ${SOFT}`}>
                      {switchable ? (on ? "On" : "Off") : "Always on"}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className={SOFT}>Tap a sentence (›) to see the email{owner ? " or send yourself a test" : ""}.</p>
      </section>

      {/* ------------------------------------------------ coming up */}
      <section aria-labelledby="next" className="flex flex-col gap-2">
        <h2 id="next" className={H2}>
          Coming up
        </h2>
        {nextItems.length === 0 ? (
          <p className={BODY}>Nothing yet. When DJs are drawn, their voting-week emails show here; Open Decks mornings and Knockout night emails show here too once they&apos;re on the way.</p>
        ) : (
          <>
            {settings.paused && <p className={SOFT}>Nothing goes while paused. This is what would.</p>}
            <div className={`${CARD} overflow-hidden`}>
              <ul className="divide-y divide-bone/10">{nextItems.slice(0, NEXT_SHOWN)}</ul>
              {nextItems.length > NEXT_SHOWN && (
                <details className="group/more border-t border-bone/10">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 text-base text-bone-dim hover:text-bone sm:px-5 [&::-webkit-details-marker]:hidden">
                    <span className="group-open/more:hidden">Show {nextItems.length - NEXT_SHOWN} more</span>
                    <span className="hidden group-open/more:inline">Show fewer</span>
                  </summary>
                  <ul className="divide-y divide-bone/10 border-t border-bone/10">
                    {nextItems.slice(NEXT_SHOWN)}
                  </ul>
                </details>
              )}
            </div>
          </>
        )}
        <p className={SOFT}>
          {groups.length > 0
            ? owner
              ? "Tap a DJ email (›) to see who gets it or skip it for one DJ. "
              : "Tap a DJ email (›) to see who gets it. "
            : ""}
          Times follow the window in{" "}
          <Link href="/admin/voting" className="text-bone underline decoration-bone/40 underline-offset-4">
            Voting
          </Link>{" "}
          (closes {closeDay.day}, {closeDay.time}).
        </p>
      </section>

      {/* ------------------------------------------------ what happened */}
      <section aria-label="What happened" className={`${CARD} overflow-hidden`}>
        <details className="group">
          <summary className={ROW_SUMMARY}>
            <span className="min-w-0 flex-1">
              <span className={`block ${H2}`}>What happened</span>
              <span className={`block ${SOFT}`}>
                {entries.length === 0
                  ? "Nothing has gone out by itself this season yet."
                  : `${entries.length} this season, newest first.`}
              </span>
            </span>
            <Chevron turns />
          </summary>
          {entries.length > 0 && (
            <div className="border-t border-bone/10">
              <ul className="divide-y divide-bone/10">{entries.slice(0, LOG_SHOWN).map(entryRow)}</ul>
              {entries.length > LOG_SHOWN && (
                <details className="group/older border-t border-bone/10">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 text-base text-bone-dim hover:text-bone sm:px-5 [&::-webkit-details-marker]:hidden">
                    <span className="group-open/older:hidden">Show {entries.length - LOG_SHOWN} older</span>
                    <span className="hidden group-open/older:inline">Show fewer</span>
                  </summary>
                  <ul className="divide-y divide-bone/10 border-t border-bone/10">{entries.slice(LOG_SHOWN).map(entryRow)}</ul>
                </details>
              )}
            </div>
          )}
        </details>
      </section>
    </EmailFrame>
  );
}

/**
 * The second line of a "What happened" row, in plain words. The log keeps
 * the provider's own reason ("Didn't send: Resend: invalid `to` address");
 * the page says what it means. A sent row's detail is only its subject, which
 * the row already names, so it gets no second line.
 */
function entryDetail(e: { status: string; detail: string | null; line: string | null; id: string }): string | null {
  if (e.line) return e.detail;
  if (!e.detail || e.status === "sent" || e.status === "sending") return null;
  if (e.status === "failed") {
    const who = e.id.startsWith("r-") ? "Their email address" : "This DJ's email address";
    const plain = plainSendError(e.detail.replace(/^Didn't send:\s*/i, ""), who);
    return /doesn't work/.test(plain) ? plain : `${plain} The site tries once more within the hour.`;
  }
  const words = e.detail.replace(/^Not sent:\s*/i, "").trim();
  const sentence = words.charAt(0).toUpperCase() + words.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
