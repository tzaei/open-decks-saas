"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * A way to reach a human, on every page.
 *
 * Contact was a link in the footer, which is fine for someone browsing and no
 * use at all to the person who needs it: a DJ whose photo is wrong, an entrant
 * who can't tell whether their sign-up landed, somebody who thinks a vote
 * didn't count. Those people are mid-page and mid-worry, and asking them to
 * scroll to the bottom of a long page to find out how to ask is how a small
 * problem becomes an Instagram DM at 1am.
 *
 * Deliberately quiet: outlined rather than filled, and it never covers the
 * vote button, which is the one control the whole site exists to serve.
 */
export function ContactFab() {
  const pathname = usePathname();

  // Never on the page it points at, and never over the sign-up form — someone
  // filling that in has already found us.
  if (pathname === "/contact" || pathname === "/signup") return null;

  return (
    <Link
      href="/contact"
      // `print:hidden` because a poster printed from the browser shouldn't
      // carry a button. `pb-safe` spacing keeps it off the home indicator on
      // an iPhone, where the bottom inch is a system gesture area.
      className="fixed bottom-4 right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full border border-bone/25 bg-basement/90 px-4 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-bone-dim shadow-[0_6px_24px_-8px_rgba(0,0,0,0.9)] backdrop-blur transition-colors hover:border-gold hover:text-gold sm:bottom-6 sm:right-6 sm:px-5 print:hidden"
      style={{ marginBottom: "env(safe-area-inset-bottom)" }}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.3-.6L3 21l1.9-5.3A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z" />
      </svg>
      Contact us
    </Link>
  );
}
