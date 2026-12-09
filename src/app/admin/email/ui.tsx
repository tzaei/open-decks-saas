import Link from "next/link";

import { BTN_DANGER as SHARED_DANGER, BTN_PLAIN as SHARED_PLAIN, BTN_PRIMARY as SHARED_PRIMARY, H2 as SHARED_H2 } from "../ui";

/**
 * The look every Email screen shares.
 *
 * Written for a bar manager on a phone, not for whoever built it: one job per
 * screen, plain sentences instead of status badges, at most one bright button
 * on a screen, and nothing to read smaller than 15px. Colour is kept for two
 * things only: acid for the one button that does the job, gold for "this
 * needs you". Everything else is bone on panel.
 *
 * Every tap target is at least 44px tall.
 */

/** A section heading in sentence case (the site's h2 default is uppercase display type). */
export const H2 = SHARED_H2;

/** Body text: 16px. */
export const BODY = "text-base leading-relaxed text-bone";
/** Secondary text: 15px, dimmer. */
export const SOFT = "text-[0.9375rem] leading-snug text-bone-dim";
/** A raised card, with the border colour left to the caller. */
export const CARD_BASE = "rounded-xl border bg-panel";
/** A raised card. */
export const CARD = `${CARD_BASE} border-bone/12`;

/** The one button per screen that does the job. */
export const BTN_PRIMARY = SHARED_PRIMARY;
/** Any other button. */
export const BTN_PLAIN = SHARED_PLAIN;
/** A button that stops or removes something. */
export const BTN_WARN = SHARED_DANGER;
/** A link that reads as a link. */
export const TEXT_LINK =
  "inline-flex min-h-11 items-center text-[0.9375rem] text-bone underline decoration-bone/40 underline-offset-4 hover:decoration-bone";

/**
 * The page frame, the same shell as every admin page: a way back (sub-screens
 * only), a title, at most one line of what this screen is for.
 */
export function EmailFrame({
  title,
  intro,
  back = { href: "/admin/email", label: "Email" },
  children,
}: {
  title: string;
  intro?: React.ReactNode;
  /** null on a top-level screen: the menu is the way around. */
  back?: { href: string; label: string } | null;
  children: React.ReactNode;
}) {
  return (
    <main id="main" className={`mx-auto w-full max-w-4xl flex-1 px-4 pb-10 sm:px-5 ${back ? "pt-2 lg:pt-5" : "pt-5 lg:pt-8"}`}>
      {back ? (
        <Link
          href={back.href}
          className="-ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-[0.9375rem] text-bone-dim hover:text-bone"
        >
          <span aria-hidden="true">←</span> {back.label}
        </Link>
      ) : null}
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[clamp(1.75rem,6vw,2.4rem)] leading-none">{title}</h1>
        {intro && <p className={`max-w-prose ${SOFT}`}>{intro}</p>}
      </header>
      <div className="mt-4 flex flex-col gap-4 sm:mt-5 sm:gap-5">{children}</div>
    </main>
  );
}

/** A sentence that needs the reader: gold, and said once. */
export function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-xl border border-gold/40 bg-gold/[0.07] px-4 py-3 text-base leading-relaxed text-gold sm:px-5">
      {children}
    </p>
  );
}

/** The › on a row that opens or goes somewhere. Put `group` on a <details> for it to turn. */
export function Chevron({ turns = false }: { turns?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 text-xl leading-none text-bone-dim ${turns ? "transition-transform group-open:rotate-90" : ""}`}
    >
      ›
    </span>
  );
}

/** The summary line of a row that opens: the whole line is the target. */
export const ROW_SUMMARY =
  "flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-bone/[0.03] sm:px-5 [&::-webkit-details-marker]:hidden";

export const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;

// ------------------------------------------------------------------ automatic, so not by hand

/**
 * The groups the site already emails by itself. Writing to one of them by
 * hand is fine (news, a change of plan), but the drawn, voting and reminder
 * emails must never go twice, so the composer and the Scheduled list say so.
 */
export type AutoGroup = "djs" | "voters";

export function autoGroupOf(audience: string): AutoGroup | null {
  if (audience === "djs_active" || /^week\d+$/.test(audience)) return "djs";
  if (audience === "voter_reminders") return "voters";
  return null;
}

export const AUTO_ALREADY: Record<AutoGroup, string> = {
  djs: "Drawn DJs already get emails from the site by itself: “You've been drawn”, “Voting is open”, a daily reminder with their place, a last call before voting closes and “Voting closed”. Don't send any of those by hand.",
  voters:
    "These voters already get a reminder from the site by itself each morning voting is open. Don't send a voting reminder by hand.",
};

/** "They already get these automatically", with a way to see them. */
export function AutoNote({ group, facts }: { group: AutoGroup; facts?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-acid/40 bg-acid/[0.05] px-4 py-3 sm:px-5">
      <p className="text-base leading-relaxed text-bone">{AUTO_ALREADY[group]}</p>
      {facts && <p className={SOFT}>{facts}</p>}
      <Link href="/admin/email/automatic" className={`${TEXT_LINK} self-start`}>
        See the automatic emails
      </Link>
    </div>
  );
}

/** The one name each main group goes by, in the picker and everywhere after. */
export const MAIN_LABEL: Record<string, string> = { djs_active: "All drawn DJs" };
