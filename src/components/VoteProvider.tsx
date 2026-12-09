"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { AnimatePresence, motion } from "motion/react";

import { Turnstile } from "./Turnstile";
import { CONSENT_LEAD, CONSENT_REST, REMIND_BUTTON, REMIND_BUTTON_NOTE } from "@/lib/voter-consent";

type VoteState = {
  votingOpen: boolean;
  /** ISO start of the next window, when voting has not opened yet. */
  votingOpensAt: string | null;
  pendingDjId: string | null;
  votedDjId: string | null;
  votedToday: boolean;
  startVote: (djId: string, djName: string) => void;
};

const VoteContext = createContext<VoteState | null>(null);

export function useVote(): VoteState {
  const ctx = useContext(VoteContext);
  if (!ctx) throw new Error("useVote must be used inside <VoteProvider>");
  return ctx;
}

type Step = "idle" | "email" | "code" | "done" | "blocked";

/**
 * Holds the whole voting flow for the page: one dialog, shared by every vote
 * button in the grid and on profiles.
 *
 * Every error state says what happened and what to do next — the server sends
 * the sentence, the client just shows it, so the wording lives in one place.
 */
export function VoteProvider({
  votingOpen,
  votingOpensAt = null,
  turnstileSiteKey,
  children,
}: {
  votingOpen: boolean;
  /** When the next window starts, for the "not yet" state. */
  votingOpensAt?: string | null;
  turnstileSiteKey?: string;
  children: React.ReactNode;
}) {
  const [pendingDjId, setPendingDjId] = useState<string | null>(null);
  const [votedDjId, setVotedDjId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  // The vote landed but tripped the farm check — the confirmation has to say
  // so out loud, not bury it in body copy that reads like a thank-you.
  const [underReview, setUnderReview] = useState(false);
  const [busy, setBusy] = useState(false);
  // The one consent box, unticked by default: ticked on the email step, or
  // the "Remind me to vote tomorrow" button after a vote. Either one sets
  // voters.marketing_opt_in, which means exactly CONSENT_TEXT (lib/voter-consent.ts): a
  // reminder each day voting is open, plus OPEN DECKS and Warehouse news.
  const [remind, setRemind] = useState(false);
  const [remindSaved, setRemindSaved] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  // Bumped to demand a fresh challenge after a refusal. See Turnstile.
  const [captchaNonce, setCaptchaNonce] = useState(0);

  const close = useCallback(() => {
    setStep("idle");
    setMessage(null);
    setCode("");
    setTarget(null);
    // Turnstile tokens are single-use; a stale one would fail the next attempt.
    setCaptchaToken(null);
  }, []);

  /*
   * Ask the server what this browser has already done.
   *
   * Without this the whole page forgets a vote the moment it reloads — and on a
   * competition built around voting every day, reloading is the most common
   * thing anyone does. The state lived only in React, so the button reappeared,
   * the card looked untouched, and the click then failed against a server that
   * knew better. Everything downstream reads `votedDjId`, so hydrating it once
   * on mount fixes every surface at the same time.
   */
  useEffect(() => {
    let canceled = false;
    fetch("/api/vote/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!canceled && d?.votedDjId) setVotedDjId(d.votedDjId as string);
      })
      .catch(() => {
        // A failed status check should leave the page usable, not blank.
      });
    return () => {
      canceled = true;
    };
  }, []);

  // Escape closes the dialog, as any dialog should.
  useEffect(() => {
    if (step === "idle") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, close]);

  const post = useCallback(async (url: string, body: unknown) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: string;
      message?: string;
      djName?: string;
      underReview?: boolean;
    };
    return { res, data };
  }, []);

  const startVote = useCallback(
    async (djId: string, djName: string) => {
      setTarget({ id: djId, name: djName });
      setPendingDjId(djId);
      setMessage(null);
      setUnderReview(false);

      // Try first without an email: a returning voter is already verified and
      // this is the whole one-tap path.
      const { data } = await post("/api/vote", { djId });
      setPendingDjId(null);

      if (data.ok && data.status === "recorded") {
        setVotedDjId(djId);
        setUnderReview(Boolean(data.underReview));
        if (data.underReview && data.message) setMessage(data.message);
        setStep("done");
        return;
      }
      if (data.status === "needs_email") {
        setStep("email");
        return;
      }
      setMessage(data.message ?? "Something went wrong. Try again.");
      setStep("blocked");
    },
    [post],
  );

  const submitEmail = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!target) return;
      setBusy(true);
      setMessage(null);

      const { data } = await post("/api/vote", {
        djId: target.id,
        email,
        turnstileToken: captchaToken ?? undefined,
        marketingOptIn: remind,
      });
      setBusy(false);

      if (data.ok && data.status === "verification_sent") {
        setStep("code");
        return;
      }
      if (data.ok && data.status === "recorded") {
        // Recorded without a code means this device's sign-in proved who they
        // are, and the vote route saved the tick with it.
        if (remind) setRemindSaved(true);
        setVotedDjId(target.id);
        setUnderReview(Boolean(data.underReview));
        if (data.underReview && data.message) setMessage(data.message);
        setStep("done");
        return;
      }
      // Whatever went wrong, the challenge is spent. Ask for a new one so the
      // next attempt is actually a new attempt.
      setCaptchaToken(null);
      setCaptchaNonce((n) => n + 1);
      setMessage(data.message ?? "That didn't work. Try again.");
    },
    [email, post, target, captchaToken, remind],
  );

  const submitCode = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!target) return;
      setBusy(true);
      setMessage(null);

      const { data } = await post("/api/vote/verify", { email, code });
      setBusy(false);

      if (data.ok) {
        setVotedDjId(target.id);
        setUnderReview(Boolean(data.underReview));
        setStep("done");
        if (data.message) setMessage(data.message);
        // A new voter's tick was saved when they were added. Someone we
        // already knew is only proven now, by the code (which also signed
        // this device in), so their tick is saved now, the same way the
        // after-vote button saves it. Only shown as saved once it is.
        if (remind) {
          const res = await fetch("/api/vote/remind", { method: "POST" }).catch(() => null);
          if (res?.ok) setRemindSaved(true);
        }
        return;
      }
      setMessage(data.message ?? "That code didn't work. Try again.");
    },
    [code, email, post, target, remind],
  );

  const value = useMemo<VoteState>(
    () => ({
      votingOpen,
      votingOpensAt,
      pendingDjId,
      votedDjId,
      votedToday: votedDjId !== null,
      startVote,
    }),
    [votingOpen, votingOpensAt, pendingDjId, votedDjId, startVote],
  );

  return (
    <VoteContext.Provider value={value}>
      {children}

      <AnimatePresence>
        {step !== "idle" && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-basement/80 p-4 backdrop-blur-sm sm:items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="vote-dialog-title"
              className="w-full max-w-md rounded-2xl border border-smoke-2 bg-smoke p-6 sm:p-8"
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 16, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
            >
              {step === "email" && (
                <form onSubmit={submitEmail}>
                  <p className="label-mono text-gold">Voting for</p>
                  <h2
                    id="vote-dialog-title"
                    className="mt-1 text-[1.7rem] text-haze"
                  >
                    {target?.name}
                  </h2>
                  <p className="mt-4 text-sm leading-relaxed text-bone-dim">
                    Your email keeps the vote honest, one person, one vote a
                    day. We&apos;ll send a six-digit code once, and after that
                    you can vote daily in a single tap.
                  </p>

                  <label
                    htmlFor="vote-email"
                    className="label-mono mt-6 block text-bone-dim"
                  >
                    Email
                  </label>
                  <input
                    id="vote-email"
                    type="email"
                    required
                    autoFocus
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-smoke-2 bg-basement px-4 py-3 text-bone outline-none focus:border-haze"
                    placeholder="you@example.com"
                  />

                  {/* The one consent box. Unticked by default, and it says
                      everything it covers: the daily reminder and OPEN DECKS
                      & Warehouse news. Its wording is CONSENT_TEXT. */}
                  <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-haze/40 bg-haze/[0.07] p-3.5 text-left transition-colors has-[:checked]:border-haze has-[:checked]:bg-haze/[0.14]">
                    <input
                      type="checkbox"
                      checked={remind}
                      onChange={(e) => setRemind(e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-haze)]"
                    />
                    <span className="text-sm leading-snug text-bone">
                      <span className="font-bold">{CONSENT_LEAD}</span> {CONSENT_REST}
                    </span>
                  </label>

                  <Turnstile
                    resetKey={captchaNonce}
                    siteKey={turnstileSiteKey}
                    onToken={setCaptchaToken}
                  />

                  {message && <ErrorNote>{message}</ErrorNote>}

                  <div className="mt-6 flex gap-3">
                    <button
                      type="submit"
                      disabled={busy}
                      className="ring-haze flex-1 rounded-full bg-haze px-6 py-3.5 font-mono text-xs font-bold uppercase tracking-[0.2em] text-basement disabled:opacity-60"
                    >
                      {busy ? "Sending…" : "Send my code"}
                    </button>
                    <button
                      type="button"
                      onClick={close}
                      className="rounded-full border border-bone/25 px-5 py-3.5 font-mono text-xs uppercase tracking-[0.2em] text-bone-dim"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {step === "code" && (
                <form onSubmit={submitCode}>
                  <p className="label-mono text-gold">Check your email</p>
                  <h2
                    id="vote-dialog-title"
                    className="mt-1 text-[1.7rem] text-bone"
                  >
                    Enter your code
                  </h2>
                  <p className="mt-4 text-sm leading-relaxed text-bone-dim">
                    We sent six digits to {email}. It works for 20 minutes.
                  </p>

                  <label htmlFor="vote-code" className="sr-only">
                    Six-digit code
                  </label>
                  <input
                    id="vote-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus
                    value={code}
                    onChange={(e) =>
                      setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    className="mt-4 w-full rounded-lg border border-smoke-2 bg-basement px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] text-bone outline-none focus:border-haze"
                    placeholder="000000"
                  />

                  {message && <ErrorNote>{message}</ErrorNote>}

                  <button
                    type="submit"
                    disabled={busy || code.length !== 6}
                    className="ring-haze mt-6 w-full rounded-full bg-haze px-6 py-3.5 font-mono text-xs font-bold uppercase tracking-[0.2em] text-basement disabled:opacity-60"
                  >
                    {busy ? "Checking…" : "Lock in my vote"}
                  </button>
                </form>
              )}

              {step === "done" && (
                <div className="text-center">
                  <p className={`label-mono ${underReview ? "text-gold" : "text-acid"}`}>
                    {underReview ? "Vote recorded, under inspection" : "Vote counted"}
                  </p>
                  <h2
                    id="vote-dialog-title"
                    className="mt-2 text-[1.9rem] text-haze"
                  >
                    {target?.name}
                  </h2>
                  {underReview ? (
                    <p
                      role="alert"
                      className="mt-4 rounded-xl border border-gold/50 bg-gold/[0.08] px-4 py-3 text-left text-sm leading-relaxed text-gold"
                    >
                      ⚠ {message}
                    </p>
                  ) : (
                    <p className="mt-4 text-sm leading-relaxed text-bone-dim">
                      {message ??
                        "You're in. A vote cast at the show counts toward tomorrow, so your next one is the day after, one tap from here on."}
                    </p>
                  )}

                  {!underReview && (
                    remindSaved ? (
                      <p className="mt-5 text-sm font-semibold text-acid">
                        ✓ We&apos;ll remind you to vote.
                      </p>
                    ) : (
                      <div className="mt-5">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch("/api/vote/remind", { method: "POST" }).catch(() => null);
                            if (res?.ok) setRemindSaved(true);
                          }}
                          className="w-full rounded-full border border-haze/60 bg-haze/[0.08] px-6 py-3.5 font-mono text-xs font-bold uppercase tracking-[0.16em] text-[#ffd9ee] transition-colors hover:bg-haze/[0.16]"
                        >
                          {REMIND_BUTTON}
                        </button>
                        <p className="mt-2 text-xs leading-snug text-bone-dim">{REMIND_BUTTON_NOTE}</p>
                      </div>
                    )
                  )}

                  <ShareRow djName={target?.name ?? ""} />

                  <button
                    type="button"
                    onClick={close}
                    className="mt-6 w-full rounded-full border border-bone/25 px-6 py-3.5 font-mono text-xs uppercase tracking-[0.2em] text-bone"
                  >
                    Done
                  </button>
                </div>
              )}

              {step === "blocked" && (
                <div>
                  <p className="label-mono text-gold">Hold on</p>
                  <h2
                    id="vote-dialog-title"
                    className="mt-2 text-[1.6rem] text-bone"
                  >
                    {target?.name}
                  </h2>
                  <p className="mt-4 text-sm leading-relaxed text-bone-dim">
                    {message}
                  </p>
                  <button
                    type="button"
                    onClick={close}
                    className="mt-6 w-full rounded-full border border-bone/25 px-6 py-3.5 font-mono text-xs uppercase tracking-[0.2em] text-bone"
                  >
                    Got it
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </VoteContext.Provider>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="alert"
      className="mt-4 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm leading-relaxed text-bone"
    >
      {children}
    </p>
  );
}

/**
 * The share card.
 *
 * The point of a daily vote is that fans come back tomorrow, and that they
 * bring people — which is now literally scored at the door.
 *
 * Not a Twitter intent link. That forced a login on anyone not already signed
 * in on that device and then failed outright, which is the worst possible thing
 * to put in front of someone at the exact moment they wanted to tell their
 * friends. The native share sheet is what people actually use: it opens
 * Instagram, Messages, WhatsApp, Facebook and X together, it needs no account
 * anywhere, and on a phone — where this is being read — it is one tap.
 *
 * Desktop browsers mostly lack it, so the fallback is copying the link, which
 * always works and never sends anyone to a login wall.
 */
function ShareRow({ djName }: { djName: string }) {
  const [copied, setCopied] = useState(false);
  const text = `I'm voting ${djName} for Best DJ in Denver at OPEN DECKS. Vote daily:`;
  const url =
    typeof window === "undefined" ? "" : window.location.origin.toString();

  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  const share = async () => {
    try {
      if (canShare) {
        await navigator.share({ title: "OPEN DECKS", text, url });
        return;
      }
      await navigator.clipboard?.writeText(`${text} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Someone dismissing the share sheet is not an error worth showing.
    }
  };

  return (
    <div className="mt-6 flex flex-col gap-2">
      <button
        type="button"
        onClick={share}
        className="rounded-full border border-haze/50 px-6 py-3 font-mono text-xs uppercase tracking-[0.2em] text-haze transition-colors hover:bg-haze hover:text-basement"
      >
        {copied ? "Link copied" : canShare ? "Share the vote" : "Copy the link"}
      </button>
      <p className="font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim/70">
        Tell your people, who turns up for a DJ counts toward their score.
      </p>
    </div>
  );
}
