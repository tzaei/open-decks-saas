"use client";

import Link from "next/link";
import {
  startTransition,
  useActionState,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  draftEmail,
  saveDraftAction,
  saveTemplateAction,
  scheduleCampaign,
  sendCampaign,
  type DraftResult,
  type ScheduleResult,
  type SendResult,
} from "./actions";
import { DiscardDraft } from "./DiscardDraft";
import {
  AutoNote,
  BODY,
  BTN_PLAIN,
  BTN_PRIMARY,
  CARD,
  CARD_BASE,
  Chevron,
  H2,
  MAIN_LABEL,
  ROW_SUMMARY,
  SOFT,
  autoGroupOf,
  people,
} from "./ui";
import type { AudienceGroup, AudienceSendState, Contact, QueryAudience } from "@/lib/audiences";
import { parseBody } from "@/lib/email-blocks";
import { campaignHtmlS2 } from "@/lib/email-s2";
import { denverDateAndTime, denverLocalToUtc, sendsAround, splitParagraphs } from "@/lib/scheduled-campaign";

export type Step = 1 | 2 | 3 | 4;

const FIELD =
  "w-full rounded-xl border border-bone/20 bg-basement px-4 py-3 text-base text-bone outline-none placeholder:text-bone-dim/70 focus:border-bone";
const LABEL = "text-base font-semibold text-bone";

/**
 * The few groups almost every email goes to, as big choices with a line
 * each. Everything else waits under "More groups".
 */
const MAIN: { key: string; line: string }[] = [
  { key: "waiting", line: "People who entered and aren't on the board yet." },
  { key: "djs_active", line: "Every DJ on the board who is still in." },
  { key: "voter_reminders", line: "Voters who ticked “Yes, email me” for reminders and news." },
];

/** The order "More groups" lists things in. Last season's come last. */
const SHELF_ORDER: AudienceGroup[] = ["hat", "drawn", "results", "door", "voters", "season1"];

const UNSUBSCRIBE_SAMPLE = "https://opendecks.taverndenver.com/unsubscribe?t=preview";

const STEP_TITLE: Record<Step, string> = {
  1: "Who should get it?",
  2: "Write it",
  3: "Check it",
  4: "Send it",
};

/**
 * Write an email, one step at a time: who, what, check, send.
 *
 * Only one step is on screen, with Back and Next, so a phone shows one
 * question and one bright button. Everything typed lives in this component
 * and rides along in hidden fields, so the send gets all of it whichever step
 * it's pressed from. Drafts save themselves a beat after typing stops.
 *
 * Nothing goes until the last step, and that step says the exact number of
 * people and asks once more. The server refuses the send if the group has
 * changed since, so nobody is mailed under a number nobody saw.
 */
export function WriteFlow({
  audiences,
  counts,
  sendStates,
  contacts,
  aiReady,
  me,
  headerUrl,
  initial,
  startAt = 1,
  templates,
  drafts = [],
  autoNotes = { djs: "", voters: "" },
}: {
  audiences: QueryAudience[];
  counts: Record<string, number>;
  /** Whether each group has already had an email from you, and which. */
  sendStates: Record<string, AudienceSendState>;
  contacts: Contact[];
  aiReady: boolean;
  /** The signed-in owner's address, where "Send me a test" goes. */
  me: string | null;
  /** The Season 2 header picture, from this server so the preview shows what is deployed. */
  headerUrl: string;
  initial?: {
    id: string | null;
    audience: string;
    subject: string;
    preheader: string;
    body: string;
    cta_label: string;
    cta_url: string;
    /** Typed addresses, for a reply or a hand-picked send. */
    recipientsText?: string;
    /** When a scheduled email being changed was set to go. */
    sendAt?: string;
  } | null;
  startAt?: Step;
  templates: { id: string; subject: string }[];
  /** Unfinished emails to offer on a fresh start, newest first. */
  drafts?: { id: string; subject: string; to: string; changed: string }[];
  /** What the site already sent the automatic-email groups, and what goes next. */
  autoNotes?: { djs: string; voters: string };
}) {
  const [step, setStep] = useState<Step | "done">(startAt);
  const [audience, setAudience] = useState<string>(initial?.audience ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState(initial?.recipientsText ?? "");
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState(initial?.subject ?? "");
  const [preheader, setPreheader] = useState(initial?.preheader ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [ctaLabel, setCtaLabel] = useState(initial?.cta_label ?? "");
  const [ctaUrl, setCtaUrl] = useState(initial?.cta_url ?? "");
  const [testTo, setTestTo] = useState(me ?? "");
  const [instruction, setInstruction] = useState("");
  const [moreOptions, setMoreOptions] = useState(Boolean(initial?.preheader || initial?.cta_label || initial?.cta_url));

  /* Now or later. A scheduled email being changed comes back with its time. */
  const reopenedAt = initial?.sendAt ? denverDateAndTime(initial.sendAt) : null;
  const [when, setWhen] = useState<"now" | "later">(reopenedAt ? "later" : "now");
  const [sendDate, setSendDate] = useState(reopenedAt?.[0] ?? "");
  const [sendTime, setSendTime] = useState(reopenedAt?.[1] ?? "");
  const [confirming, setConfirming] = useState(false);
  /** Which button started the send in flight: the test or the real one. */
  const [lastPress, setLastPress] = useState<"test" | "send">("send");
  const [done, setDone] = useState<{ kind: "sent" | "scheduled"; message: string } | null>(null);

  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [templateNote, setTemplateNote] = useState<"saved" | "failed" | null>(null);
  const [savingTemplate, startTemplate] = useTransition();

  /*
   * The id of the draft being edited: in state for the hidden field that ties
   * a send to its draft, mirrored in a ref that only the autosave reads.
   */
  const [draftId, setDraftId] = useState<string | null>(initial?.id ?? null);
  const draftIdRef = useRef<string | null>(initial?.id ?? null);
  const rememberDraftId = useCallback((id: string | null) => {
    draftIdRef.current = id;
    setDraftId(id);
  }, []);

  const [draft, runDraft, drafting] = useActionState<DraftResult | null, FormData>(draftEmail, null);
  const [sendState, runSend, sending] = useActionState<SendResult | null, FormData>(sendCampaign, null);
  const [scheduleState, runSchedule, scheduling] = useActionState<ScheduleResult | null, FormData>(
    scheduleCampaign,
    null,
  );

  /* The writer's draft goes into the fields when it arrives. */
  const [seenDraft, setSeenDraft] = useState(draft);
  if (draft !== seenDraft) {
    setSeenDraft(draft);
    if (draft?.ok) {
      setSubject(draft.subject);
      setPreheader(draft.preheader);
      setBody(draft.body);
      setCtaLabel(draft.ctaLabel);
      setCtaUrl(draft.ctaUrl);
      // The box turns into "say what to change", so it starts empty.
      setInstruction("");
    }
  }

  // A send is ~0.7s per person by design (the provider's rate limit), so a
  // real group takes the better part of a minute. A running clock stops the
  // page reading as frozen, which is what makes people press Send twice.
  const [elapsed, setElapsed] = useState(0);
  const [wasSending, setWasSending] = useState(sending);
  if (sending !== wasSending) {
    setWasSending(sending);
    setElapsed(0);
  }
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [sending]);

  const clearAll = () => {
    setSubject("");
    setPreheader("");
    setBody("");
    setCtaLabel("");
    setCtaUrl("");
    setTyped("");
    setPicked([]);
    setDraftId(null);
    setSavedAt(null);
    setSaveFailed(false);
    setWhen("now");
    setSendDate("");
    setSendTime("");
  };

  // After a real send everything empties: the email is in Sent now, and a
  // form still full of it is an invitation to send it twice. A test keeps
  // everything, because the real send comes right after.
  const [seenSend, setSeenSend] = useState(sendState);
  if (sendState !== seenSend) {
    setSeenSend(sendState);
    setConfirming(false);
    if (sendState?.ok && !sendState.test) {
      clearAll();
      setDone({ kind: "sent", message: sendState.message });
      setStep("done");
    }
  }
  // A scheduled email lives on its schedule now (the server removed its draft).
  const [seenSchedule, setSeenSchedule] = useState(scheduleState);
  if (scheduleState !== seenSchedule) {
    setSeenSchedule(scheduleState);
    setConfirming(false);
    if (scheduleState?.ok) {
      clearAll();
      setDone({ kind: "scheduled", message: scheduleState.message });
      setStep("done");
    }
  }

  // A cleared form means a cleared id: the next autosave must make a new
  // draft rather than overwrite the one that was just sent.
  useEffect(() => {
    if (draftId === null) draftIdRef.current = null;
  }, [draftId]);

  /* Autosave, a beat after typing stops. */
  useEffect(() => {
    if (!subject.trim() && !body.trim()) return;
    const timer = setTimeout(async () => {
      const id = await saveDraftAction(draftIdRef.current, {
        audience,
        subject,
        preheader,
        body,
        cta_label: ctaLabel,
        cta_url: ctaUrl,
      });
      if (id) {
        rememberDraftId(id);
        setSavedAt(new Date().toLocaleTimeString([], { timeStyle: "short" }));
        setSaveFailed(false);
      } else {
        setSaveFailed(true);
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [audience, subject, preheader, body, ctaLabel, ctaUrl, rememberDraftId]);

  /* Each step starts at the top of the screen. */
  const topRef = useRef<HTMLDivElement>(null);
  const go = (to: Step) => {
    setStep(to);
    setConfirming(false);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start" }));
  };

  // ------------------------------------------------------------ who
  const custom = audience === "custom";
  const chosen = audiences.find((a) => a.key === audience);
  /** A reopened draft whose group no longer exists (a past season's list). */
  const lostGroup = audience !== "" && !custom && !chosen;
  const sent = sendStates[audience];

  // Typed addresses are counted the same loose way the server splits them,
  // so the number on the button matches what actually goes out.
  const typedList = typed
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const recipientList = [...new Set([...picked, ...typedList])];
  const count = custom ? recipientList.length : (counts[audience] ?? 0);
  const labelOf = (a: QueryAudience) => MAIN_LABEL[a.key] ?? a.label;
  const groupName = custom ? "people you picked" : chosen ? labelOf(chosen) : "";
  /** Set when this group already gets emails from the site by itself. */
  const autoGroup = custom || lostGroup ? null : autoGroupOf(audience);
  const autoNote = autoGroup ? <AutoNote group={autoGroup} facts={autoNotes[autoGroup] || undefined} /> : null;

  const main = MAIN.map((m) => ({ ...m, a: audiences.find((a) => a.key === m.key) })).filter(
    (m): m is { key: string; line: string; a: QueryAudience } => Boolean(m.a),
  );
  const isMain = (key: string) => key === "custom" || MAIN.some((m) => m.key === key);
  const others = audiences
    .filter((a) => !isMain(a.key) && ((counts[a.key] ?? 0) > 0 || a.key === audience))
    .sort((x, y) => SHELF_ORDER.indexOf(x.group ?? "season1") - SHELF_ORDER.indexOf(y.group ?? "season1"));
  const [moreGroups, setMoreGroups] = useState(audience !== "" && !isMain(audience));

  const q = search.trim().toLowerCase();
  const shown = q
    ? contacts.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
    : contacts;
  const toggle = (email: string) =>
    setPicked((prev) => (prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]));

  // ------------------------------------------------------------ write
  const hasDraft = Boolean(subject.trim() && body.trim());

  function askWriter() {
    const fd = new FormData();
    fd.set("audience", audience);
    fd.set("recipients", custom ? recipientList.join(",") : "");
    fd.set("subject", subject);
    fd.set("body", body);
    fd.set("instruction", instruction);
    startTransition(() => runDraft(fd));
  }

  function keepAsTemplate() {
    startTemplate(async () => {
      const ok = await saveTemplateAction({
        audience,
        subject,
        preheader,
        body,
        cta_label: ctaLabel,
        cta_url: ctaUrl,
      });
      setTemplateNote(ok ? "saved" : "failed");
      setTimeout(() => setTemplateNote(null), 4000);
    });
  }

  // ------------------------------------------------------------ check
  /* The live preview: the same builder the send calls, on the same split. */
  const dSubject = useDeferredValue(subject);
  const dPreheader = useDeferredValue(preheader);
  const dBody = useDeferredValue(body);
  const marketing = !custom && Boolean(chosen?.marketing);
  const previewHtml = useMemo(
    () =>
      campaignHtmlS2({
        subject: dSubject.trim() || "Your subject line",
        preheader: dPreheader.trim() || undefined,
        blocks: parseBody(splitParagraphs(dBody.trim() ? dBody : "Your message shows here.").join("\n\n")),
        cta: ctaLabel.trim() && ctaUrl.trim() ? { label: ctaLabel.trim(), url: ctaUrl.trim() } : null,
        unsubscribeUrl: marketing ? UNSUBSCRIBE_SAMPLE : null,
        headerUrl,
      }),
    [dSubject, dPreheader, dBody, ctaLabel, ctaUrl, marketing, headerUrl],
  );

  // ------------------------------------------------------------ send
  const later = when === "later" && (sendDate || sendTime) ? denverLocalToUtc(sendDate, sendTime) : null;
  const around = later?.ok ? sendsAround(later.iso) : null;
  const busy = sending || scheduling || drafting;
  const sendFor = sendState ? (sendState.ok ? (sendState.test ? "test" : "send") : lastPress) : null;
  const canSend = hasDraft && count > 0 && !lostGroup && audience !== "" && (when === "now" || Boolean(later?.ok));

  // ------------------------------------------------------------ pieces
  const nav = (back: Step | null, next: { to: Step; label: string; ok: boolean; why?: string } | null) => (
    <div className="flex flex-col gap-2 border-t border-bone/10 pt-5">
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
        {back !== null && (
          <button type="button" onClick={() => go(back)} className={BTN_PLAIN}>
            Back
          </button>
        )}
        {next && (
          <button type="button" disabled={!next.ok} onClick={() => go(next.to)} className={`${BTN_PRIMARY} sm:ml-auto`}>
            {next.label}
          </button>
        )}
      </div>
      {next && !next.ok && next.why && <p className={`${SOFT} sm:text-right`}>{next.why}</p>}
    </div>
  );

  const choice = (key: string, label: string, line: string | null, n: number | null, big: boolean) => {
    const on = audience === key;
    const empty = n === 0;
    return (
      <label
        key={key}
        className={`flex items-start gap-3 rounded-2xl border transition-colors ${
          big ? "min-h-16 p-4" : "min-h-12 px-4 py-3"
        } ${
          on
            ? "cursor-pointer border-bone bg-bone/[0.07]"
            : empty
              ? "cursor-not-allowed border-bone/10 opacity-50"
              : "cursor-pointer border-bone/20 hover:border-bone/50"
        }`}
      >
        <input
          type="radio"
          name="pick_who"
          value={key}
          checked={on}
          disabled={empty}
          onChange={() => setAudience(key)}
          className="mt-1 h-5 w-5 shrink-0 accent-bone"
        />
        <span className="min-w-0 flex-1">
          <span className={`block ${big ? "text-lg" : "text-base"} font-semibold leading-snug text-bone`}>
            {label}
            {n !== null && <span className="font-normal text-bone-dim"> ({n})</span>}
          </span>
          {line && <span className={`mt-0.5 block ${SOFT}`}>{empty ? "Nobody right now." : line}</span>}
        </span>
      </label>
    );
  };

  return (
    <form
      action={runSend}
      // Enter in a one-line box must never press a send button.
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
      className="flex flex-col"
    >
      {/* Everything rides along whichever step the form is sent from. */}
      <input type="hidden" name="audience" value={audience} />
      <input type="hidden" name="recipients" value={custom ? recipientList.join(",") : ""} />
      {/* The number the confirmation showed. The server refuses the send if
          the group no longer matches it. */}
      <input type="hidden" name="expected_count" value={count} />
      <input type="hidden" name="draft_id" value={draftId ?? ""} />
      <input type="hidden" name="subject" value={subject} />
      <input type="hidden" name="preheader" value={preheader} />
      <input type="hidden" name="body" value={body} />
      <input type="hidden" name="cta_label" value={ctaLabel} />
      <input type="hidden" name="cta_url" value={ctaUrl} />
      <input type="hidden" name="send_date" value={when === "later" ? sendDate : ""} />
      <input type="hidden" name="send_time" value={when === "later" ? sendTime : ""} />

      <div ref={topRef} className="scroll-mt-4" />

      {step === "done" && done ? (
        <section className="flex flex-col gap-5">
          <h2 className={H2}>{done.kind === "sent" ? "Sent" : "Scheduled"}</h2>
          <p role="status" className={BODY}>
            {done.message}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href="/admin/email" className={BTN_PRIMARY}>
              Back to Email
            </Link>
            <Link href={done.kind === "sent" ? "/admin/email/sent" : "/admin/email/scheduled"} className={BTN_PLAIN}>
              {done.kind === "sent" ? "See sent emails" : "See scheduled emails"}
            </Link>
            <button
              type="button"
              onClick={() => {
                setAudience("");
                setDone(null);
                go(1);
              }}
              className={BTN_PLAIN}
            >
              Write another
            </button>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-5">
          <div>
            <p className={SOFT}>Step {step} of 4</p>
            <h2 className={`mt-1 ${H2}`}>{STEP_TITLE[step as Step]}</h2>
          </div>

          {/* ================================================= 1 who */}
          {step === 1 && (
            <>
              {/* Unfinished emails, offered until this one has words in it. */}
              {drafts.length > 0 && !draftId && !subject.trim() && !body.trim() && (
                <div className={`${CARD} overflow-hidden`}>
                  <Link
                    href={`/admin/email/write?draft=${drafts[0]!.id}`}
                    className="flex min-h-16 items-center gap-3 px-4 py-4 transition-colors hover:bg-bone/[0.03] sm:px-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg font-semibold text-bone">Continue your draft</span>
                      <span className={`block ${SOFT}`}>
                        “{drafts[0]!.subject || "No subject yet"}” to {drafts[0]!.to}, last changed {drafts[0]!.changed}
                      </span>
                    </span>
                    <Chevron />
                  </Link>
                  {drafts.length === 1 ? (
                    // One draft: throwing it away is one press (it asks first),
                    // not a fold that shows the same draft again.
                    <div className="border-t border-bone/10 px-2 py-1 sm:px-3">
                      <DiscardDraft id={drafts[0]!.id} subject={drafts[0]!.subject} label="Throw this draft away" />
                    </div>
                  ) : (
                  <details className="group border-t border-bone/10">
                    <summary className={ROW_SUMMARY}>
                      <span className="min-w-0 flex-1 text-base text-bone-dim">
                        All your drafts ({drafts.length})
                      </span>
                      <Chevron turns />
                    </summary>
                    <ul className="divide-y divide-bone/10 border-t border-bone/10">
                      {drafts.map((d) => (
                        <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-5">
                          <Link
                            href={`/admin/email/write?draft=${d.id}`}
                            className="min-h-11 min-w-0 flex-1 basis-48 py-1 text-base text-bone"
                          >
                            <span className="underline decoration-bone/30 underline-offset-4">
                              “{d.subject || "No subject yet"}”
                            </span>
                            <span className={`block ${SOFT}`}>
                              To {d.to}, last changed {d.changed}
                            </span>
                          </Link>
                          <DiscardDraft id={d.id} subject={d.subject} />
                        </li>
                      ))}
                    </ul>
                  </details>
                  )}
                </div>
              )}
              {lostGroup && (
                <p className="text-base leading-relaxed text-gold">
                  This was written for a group that doesn&apos;t exist any more. Choose who should get it now.
                </p>
              )}
              <fieldset className="flex flex-col gap-3">
                <legend className="sr-only">Who should get it</legend>
                {main.map((m) => choice(m.key, labelOf(m.a), m.line, counts[m.key] ?? 0, true))}
                {choice("custom", "Specific people", "Pick names from a list, or type email addresses.", null, true)}

                {others.length > 0 && (
                  <>
                    <button
                      type="button"
                      aria-expanded={moreGroups}
                      onClick={() => setMoreGroups((v) => !v)}
                      className="inline-flex min-h-11 items-center gap-2 self-start text-base text-bone-dim underline decoration-bone/30 underline-offset-4 hover:text-bone"
                    >
                      {moreGroups ? "Fewer groups" : `More groups (${others.length})`}
                    </button>
                    {moreGroups && (
                      <div className="flex flex-col gap-2">
                        {others.map((a) => choice(a.key, a.label, null, counts[a.key] ?? 0, false))}
                      </div>
                    )}
                  </>
                )}
              </fieldset>

              {custom && (
                <div className="flex flex-col gap-3">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name or email"
                    aria-label="Search by name or email"
                    className={FIELD}
                  />
                  <ul className="flex max-h-72 flex-col overflow-y-auto rounded-xl border border-bone/12">
                    {shown.length === 0 ? (
                      <li className={`p-4 ${SOFT}`}>
                        {contacts.length === 0 ? "No addresses on file yet." : `Nobody matches “${search}”.`}
                      </li>
                    ) : (
                      shown.map((c) => (
                        <li key={c.email} className="border-b border-bone/10 last:border-0">
                          <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-bone/[0.04]">
                            <input
                              type="checkbox"
                              checked={picked.includes(c.email)}
                              onChange={() => toggle(c.email)}
                              className="h-5 w-5 shrink-0 accent-bone"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-base text-bone">{c.name}</span>
                              <span className={`block truncate ${SOFT}`}>{c.email}</span>
                            </span>
                          </label>
                        </li>
                      ))
                    )}
                  </ul>
                  <label className="flex flex-col gap-1.5">
                    <span className={LABEL}>Or type email addresses</span>
                    <textarea
                      rows={2}
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                      placeholder="someone@example.com, another@example.com"
                      className={`${FIELD} resize-y`}
                    />
                  </label>
                  {picked.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPicked([])}
                      className="inline-flex min-h-11 items-center self-start text-base text-bone-dim underline decoration-bone/30 underline-offset-4 hover:text-bone"
                    >
                      Untick all {picked.length}
                    </button>
                  )}
                </div>
              )}

              {/* Who it is really going to, and whether they've heard from you. */}
              {audience !== "" && !lostGroup && (
                <div className={`${CARD} flex flex-col gap-1 px-4 py-3.5 sm:px-5`}>
                  <p className="text-lg font-semibold text-bone">This goes to {people(count)}.</p>
                  {!custom && chosen && !isMain(chosen.key) && <p className={SOFT}>{chosen.hint}</p>}
                  {!custom && sent && sent.total > 0 && (
                    <p className={`text-[0.9375rem] leading-relaxed ${sent.mailed === sent.total ? "text-gold" : "text-bone-dim"}`}>
                      {sent.mailed === 0
                        ? "None of them has had an email you wrote yet."
                        : `${sent.mailed === sent.total ? "All of them have" : `${sent.mailed} of ${sent.total} have`} had an email you wrote${
                            sent.lastSubject ? `, most recently “${sent.lastSubject}”` : ""
                          }${
                            sent.lastAt
                              ? ` on ${new Date(sent.lastAt).toLocaleDateString("en-US", {
                                  timeZone: "America/Denver",
                                  month: "short",
                                  day: "numeric",
                                })}`
                              : ""
                          }.`}
                    </p>
                  )}
                </div>
              )}
              {autoNote}

              {nav(null, {
                to: 2,
                label: "Next: write it",
                ok: audience !== "" && !lostGroup && count > 0,
                why: audience === "" || lostGroup ? "Choose who should get it." : "Pick at least one person.",
              })}
            </>
          )}

          {/* ================================================= 2 write */}
          {step === 2 && (
            <>
              <p className={SOFT}>
                To {groupName ? `${groupName}, ` : ""}
                {people(count)}.
              </p>
              {autoNote}
              {/* The writer, first: say what it's about, it writes the whole email. */}
              {aiReady && (
                <div className="flex flex-col gap-3 rounded-2xl border border-acid/40 bg-acid/[0.05] p-4 sm:p-5">
                  <p className="text-lg font-bold text-acid">
                    {hasDraft ? "Want it changed? Say how" : "Tell it what the email is about"}
                  </p>
                  <p className={SOFT}>
                    {hasDraft
                      ? "e.g. “shorter”, “add that doors are at 8”, “make it sound more fun”. It rewrites the email below."
                      : "Just type the details, messy is fine. It writes the subject, headline and message, laid out properly. It already knows the nights, the DJs, the prize and the rules."}
                  </p>
                  <textarea
                    rows={4}
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    placeholder={
                      hasDraft
                        ? "What should change?"
                        : "e.g. holiday party wed dec 16, ugly sweater contest, $100 bar tab for best sweater, doors 8"
                    }
                    className={`${FIELD} resize-y`}
                  />
                  <button
                    type="button"
                    onClick={askWriter}
                    disabled={drafting || !instruction.trim()}
                    className={`${BTN_PRIMARY} w-full sm:w-auto sm:self-start`}
                  >
                    {drafting ? "Writing… (takes about 20 seconds)" : hasDraft ? "Rewrite it" : "Write it for me"}
                  </button>
                  {draft && !draft.ok && <p className="break-words text-base leading-relaxed text-gold">{draft.message}</p>}
                  {draft?.ok && !drafting && (
                    <p className="text-base text-acid">Done. Read it over below. You can change any word.</p>
                  )}
                </div>
              )}
              {aiReady && (
                <p className={`${SOFT} -mb-2`}>{hasDraft ? "The email:" : "Or write it yourself:"}</p>
              )}
              <label className="flex flex-col gap-1.5">
                <span className={LABEL}>Subject</span>
                <span className={SOFT}>What people see in their inbox.</span>
                <input value={subject} onChange={(e) => setSubject(e.target.value)} className={FIELD} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={LABEL}>Message</span>
                <textarea
                  rows={10}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write it the way you'd say it. Leave an empty line between paragraphs."
                  className={`${FIELD} resize-y leading-relaxed`}
                />
              </label>
              <p className="text-[0.9375rem] leading-relaxed">
                {saveFailed ? (
                  <span className="text-gold">Your draft isn&apos;t saving. Copy the words somewhere safe before leaving.</span>
                ) : savedAt ? (
                  <span className="text-bone-dim">Draft saved at {savedAt}.</span>
                ) : (
                  <span className="text-bone-dim">Your draft saves itself as you type.</span>
                )}
              </p>

              <button
                type="button"
                aria-expanded={moreOptions}
                onClick={() => setMoreOptions((v) => !v)}
                className="inline-flex min-h-11 items-center self-start text-base text-bone-dim underline decoration-bone/30 underline-offset-4 hover:text-bone"
              >
                {moreOptions ? "Fewer options" : "More options"}
              </button>

              {moreOptions && (
                <div className={`${CARD} flex flex-col gap-6 p-4 sm:p-5`}>
                  <div className="flex flex-col gap-4">
                    <label className="flex flex-col gap-1.5">
                      <span className={LABEL}>Inbox preview line</span>
                      <span className={SOFT}>The grey line some inboxes show after the subject. Optional.</span>
                      <input value={preheader} onChange={(e) => setPreheader(e.target.value)} className={FIELD} />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className={LABEL}>A button: its words</span>
                      <input
                        value={ctaLabel}
                        onChange={(e) => setCtaLabel(e.target.value)}
                        placeholder="Optional, e.g. Vote now"
                        className={FIELD}
                      />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className={LABEL}>A button: where it goes</span>
                      <input
                        value={ctaUrl}
                        onChange={(e) => setCtaUrl(e.target.value)}
                        placeholder="https://opendecks.taverndenver.com/…"
                        inputMode="url"
                        className={FIELD}
                      />
                    </label>
                  </div>

                  <div className="flex flex-col gap-2">
                    <p className={LABEL}>Make it look nicer</p>
                    <p className={SOFT}>Start a line with one of these. An email without any still looks fine.</p>
                    <dl className="flex flex-col gap-2 rounded-xl border border-bone/10 bg-basement px-4 py-3">
                      {[
                        ["# Last draw night", "a big headline"],
                        ["## Wednesday", "a small label above what follows"],
                        ["- Doors: 8 PM", "a row in a facts box"],
                        ["---", "a dividing line"],
                        ["**two votes**", "bold words"],
                      ].map(([syntax, means]) => (
                        <div key={syntax} className="flex flex-wrap items-baseline gap-x-3">
                          <dt className="font-mono text-[0.9375rem] text-bone">{syntax}</dt>
                          <dd className={SOFT}>{means}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <div className="flex flex-col gap-2">
                    <p className={LABEL}>Templates</p>
                    {templates.length > 0 ? (
                      <ul className="flex flex-col">
                        {templates.map((t) => (
                          <li key={t.id}>
                            <Link
                              href={`/admin/email/write?template=${t.id}`}
                              className="inline-flex min-h-11 items-center text-base text-bone underline decoration-bone/30 underline-offset-4"
                            >
                              Start from “{t.subject || "No subject"}”
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={SOFT}>No templates yet. Keep an email as one to use it again later.</p>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={keepAsTemplate}
                        disabled={savingTemplate || !hasDraft}
                        className={BTN_PLAIN}
                      >
                        {savingTemplate ? "Keeping…" : "Keep this as a template"}
                      </button>
                      {templateNote === "saved" && <span className={SOFT}>Kept. It&apos;s in this list next time.</span>}
                      {templateNote === "failed" && (
                        <span className="text-[0.9375rem] text-gold">Not kept. Templates aren&apos;t set up on this site.</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {nav(1, {
                to: 3,
                label: "Next: check it",
                ok: hasDraft,
                why: "It needs a subject and a message.",
              })}
            </>
          )}

          {/* ================================================= 3 check */}
          {step === 3 && (
            <>
              <p className={SOFT}>This is how it looks in an inbox, drawn by the same code that sends it.</p>
              <iframe
                title="How the email looks"
                srcDoc={previewHtml}
                className="h-[540px] w-full rounded-2xl border border-bone/10 bg-black lg:h-[640px]"
              />
              <div className={`${CARD} flex flex-col gap-3 p-4 sm:p-5`}>
                <label className="flex flex-col gap-1.5">
                  <span className={LABEL}>Send a test to</span>
                  <span className={SOFT}>Only this address gets it. It isn&apos;t saved anywhere.</span>
                  {/* Text, not type=email: a half-typed address here must never
                      block the real send with the browser's own checking. */}
                  <input
                    type="text"
                    inputMode="email"
                    autoComplete="email"
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    placeholder="your@email.com"
                    className={FIELD}
                  />
                </label>
                <button
                  type="submit"
                  name="test_to"
                  value={testTo.trim()}
                  disabled={busy || !hasDraft || !testTo.trim() || audience === ""}
                  onClick={() => setLastPress("test")}
                  className={`${BTN_PLAIN} self-start`}
                >
                  {sending && lastPress === "test" ? "Sending the test…" : "Send me a test"}
                </button>
                {sendState && sendFor === "test" && (
                  <p role="status" className={`text-base ${sendState.ok ? "text-bone" : "text-gold"}`}>
                    {sendState.message}
                  </p>
                )}
              </div>
              {nav(2, { to: 4, label: "Next: send it", ok: hasDraft })}
            </>
          )}

          {/* ================================================= 4 send */}
          {step === 4 && (
            <>
              <p className={BODY}>
                “{subject.trim() || "No subject"}” to {groupName ? `${groupName}, ` : ""}
                {people(count)}.
              </p>

              <fieldset className="flex flex-col gap-3">
                <legend className="sr-only">When it goes</legend>
                {(
                  [
                    ["now", "Send now", "It goes as soon as you say yes."],
                    ["later", "Send later", "Pick a day and a time."],
                  ] as const
                ).map(([key, label, line]) => (
                  <label
                    key={key}
                    className={`flex min-h-16 cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${
                      when === key ? "border-bone bg-bone/[0.07]" : "border-bone/20 hover:border-bone/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="pick_when"
                      value={key}
                      checked={when === key}
                      onChange={() => {
                        setWhen(key);
                        setConfirming(false);
                      }}
                      className="mt-1 h-5 w-5 shrink-0 accent-bone"
                    />
                    <span>
                      <span className="block text-lg font-semibold text-bone">{label}</span>
                      <span className={`block ${SOFT}`}>{line}</span>
                    </span>
                  </label>
                ))}
              </fieldset>

              {when === "later" && (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className={LABEL}>Day</span>
                      <input
                        type="date"
                        value={sendDate}
                        onChange={(e) => {
                          setSendDate(e.target.value);
                          setConfirming(false);
                        }}
                        className={FIELD}
                      />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className={LABEL}>Time (Denver)</span>
                      <input
                        type="time"
                        value={sendTime}
                        onChange={(e) => {
                          setSendTime(e.target.value);
                          setConfirming(false);
                        }}
                        className={FIELD}
                      />
                    </label>
                  </div>
                  <p className={SOFT}>
                    {around ? (
                      <>
                        It goes out <span className="text-bone">{around.text}</span>. Emails set for later go once an
                        hour, at about five past, to whoever is in the group then.
                      </>
                    ) : later && !later.ok && sendDate && sendTime ? (
                      <span className="text-gold">{later.reason}</span>
                    ) : (
                      "Emails set for later go once an hour, at about five past."
                    )}
                  </p>
                  {later?.ok && later.ambiguous && (
                    <p className="text-[0.9375rem] text-gold">
                      That time happens twice that night (the clocks go back). The first one is used.
                    </p>
                  )}
                </div>
              )}

              {!confirming ? (
                <button
                  type="button"
                  disabled={busy || !canSend}
                  onClick={() => setConfirming(true)}
                  className={`${BTN_PRIMARY} w-full sm:w-auto sm:self-start`}
                >
                  {when === "now" ? `Send to ${people(count)}` : around ? `Schedule for ${people(count)}` : "Pick a day and time"}
                </button>
              ) : (
                <div role="alertdialog" aria-label="Are you sure?" className={`${CARD_BASE} flex flex-col gap-4 border-bone/40 p-4 sm:p-5`}>
                  <p className="text-lg font-semibold leading-snug text-bone">
                    {when === "now"
                      ? `This goes to ${people(count)}. Send it?`
                      : `This goes to ${people(count)} ${around?.text ?? ""}. Schedule it?`}
                  </p>
                  <p className={SOFT}>
                    {when === "now"
                      ? "It can't be taken back once it goes."
                      : custom
                        ? "These exact addresses. You can change or cancel it under Scheduled until then."
                        : "The group is counted again when it goes. You can change or cancel it under Scheduled until then."}
                  </p>
                  <div className="flex flex-col-reverse gap-3 sm:flex-row">
                    <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={BTN_PLAIN}>
                      Not yet
                    </button>
                    {when === "now" ? (
                      <button
                        type="submit"
                        disabled={busy || !canSend}
                        onClick={() => setLastPress("send")}
                        className={BTN_PRIMARY}
                      >
                        {sending ? "Sending…" : "Yes, send it"}
                      </button>
                    ) : (
                      <button type="submit" formAction={runSchedule} disabled={busy || !canSend} className={BTN_PRIMARY}>
                        {scheduling ? "Scheduling…" : "Yes, schedule it"}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {sending && lastPress === "send" && (
                <p role="status" className={BODY}>
                  Sending to {people(count)}. This takes about {Math.max(5, Math.ceil(count * 0.8))} seconds ({elapsed}{" "}
                  so far). Keep this page open.
                </p>
              )}
              {scheduleState && !scheduleState.ok && (
                <p role="status" className="text-base leading-relaxed text-gold">
                  {scheduleState.message}
                </p>
              )}
              {sendState && !sendState.ok && sendFor === "send" && (
                <p role="status" className="text-base leading-relaxed text-gold">
                  {sendState.message}
                </p>
              )}

              {nav(3, null)}
            </>
          )}
        </section>
      )}
    </form>
  );
}
