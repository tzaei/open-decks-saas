"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type Tab = {
  href: string;
  label: string;
  /** Match the path exactly (Home), not as a prefix. */
  exact?: boolean;
  /** Only the owner account can open this page, so only they see the tab. */
  superOnly?: boolean;
};
type Group = {
  label: string;
  tabs: Tab[];
  superOnly?: boolean;
  tone: string;
};

/**
 * The menu, laid out around a Season 2 week in the words a manager uses.
 *
 * "Tonight" is what gets touched during a show, in the order it happens.
 * "This season" is the week around it: who is on the board, their profiles,
 * voting, the calendar and the rules. Messages and the site sit after, and
 * Season 1 is one folded entry at the very end: its pages are the record of
 * how that season was decided, kept rather than deleted, but none of them is
 * part of running a Season 2 night.
 *
 * Every Season 2 page is in a live group, so the phone menu reaches all of
 * them. Superadmin gating is unchanged: whole groups (Messages, Website &
 * settings) and the
 * individual pages that refuse anyone else.
 */
const GROUPS: Group[] = [
  {
    label: "Tonight",
    tone: "text-acid",
    tabs: [
      { href: "/admin/signups", label: "Check-in & draw" },
      { href: "/admin/tonight", label: "Run the night" },
    ],
  },
  {
    label: "This season",
    tone: "text-haze",
    tabs: [
      { href: "/admin/board", label: "On the board" },
      { href: "/admin/djs", label: "DJs" },
      { href: "/admin/photos", label: "Photos", superOnly: true },
      { href: "/admin/voting", label: "Voting" },
      { href: "/admin/events", label: "Calendar" },
      { href: "/admin/season", label: "Season setup" },
      { href: "/admin/posts", label: "Social posts", superOnly: true },
    ],
  },
  {
    // One season at a time, like every list here: each opens on this season
    // with a Season switch to look at the last one.
    label: "Vote safety",
    tone: "text-reflection",
    tabs: [
      { href: "/admin/votes", label: "Votes" },
      { href: "/admin/voters", label: "Voters" },
      { href: "/admin/flagged", label: "Flagged", superOnly: true },
    ],
  },
  {
    label: "Messages",
    tone: "text-gold",
    superOnly: true,
    tabs: [
      { href: "/admin/email", label: "Email" },
      { href: "/admin/inbox", label: "Inbox" },
    ],
  },
  {
    label: "Website & settings",
    tone: "text-bone",
    superOnly: true,
    tabs: [
      { href: "/admin/content", label: "Content" },
      { href: "/admin/settings", label: "Settings" },
      { href: "/admin/activity", label: "Activity" },
      { href: "/admin/billing", label: "Membership & billing" },
    ],
  },
];

/**
 * Season 1, folded into one entry. Read-mostly: nothing in here is part of a
 * Season 2 night. Season 1's draw door (guests to votes) is no longer here:
 * the Door page, under Tonight, is the Knockout door sheet on a Knockout
 * night and shows Season 1's sheet any other day.
 */
const ARCHIVE: Tab[] = [
  { href: "/admin/scores", label: "Scores" },
  { href: "/admin/challenger", label: "Challenger letters (S1)", superOnly: true },
  { href: "/admin/knockouts", label: "Knockouts (S1)" },
  { href: "/admin/weeks", label: "Weeks", superOnly: true },
  { href: "/admin/preview/weeks", label: "Week previews", superOnly: true },
  { href: "/admin/checkin?season=1", label: "Who's here (S1)" },
];

const pathOf = (href: string) => href.split("?")[0]!;

/**
 * Admin navigation, two shapes for two rooms.
 *
 * Desktop: a left sidebar, grouped and labeled.
 *
 * Phone: a compact bar that scrolls away with the page — the current page's
 * name and a Menu button. The full list opens under it on a tap. The old
 * phone nav was a sticky grid of thirteen buttons that covered 40% of the
 * screen on every page, including Run the night, where the screen is needed.
 *
 * Real routes rather than client-side tab state: each section deep-links, the
 * back button works.
 */
/**
 * The Tonight links follow the next night on the calendar (tonight's, or the
 * next one coming): an Open Decks night is check-in and the draw; a Knockout
 * night is its battles and the door tickets; a Quarter Final, Semi Final or
 * the Final Remix is run from Run the night.
 */
function tonightTabs(kind: string | null): Tab[] {
  if (kind === "challenger") {
    return [
      // This week's night, its battles and every change, without Season setup.
      { href: "/admin/knockout-nights", label: "Knockout nights" },
      { href: "/admin/knockout-checkin", label: "DJ check-in" },
      { href: "/admin/tonight", label: "Run the battles" },
      { href: "/admin/door", label: "Door tickets" },
    ];
  }
  if (kind && kind !== "lottery") return [{ href: "/admin/tonight", label: "Run the night" }];
  return [
    { href: "/admin/signups", label: "Check-in & draw" },
    { href: "/admin/tonight", label: "Run the night" },
  ];
}

/**
 * This season's links, with Run the battles (the same page as under Tonight)
 * after Season setup, so scoring and publishing any night of the season is
 * one tap from the season's other pages too.
 */
function seasonTabs(tabs: Tab[], kind: string | null): Tab[] {
  const run: Tab = { href: "/admin/tonight", label: kind === "challenger" ? "Run the battles" : "Run the night" };
  const at = tabs.findIndex((t) => t.href === "/admin/season");
  return at < 0 ? [...tabs, run] : [...tabs.slice(0, at + 1), run, ...tabs.slice(at + 1)];
}

export function AdminTabs({
  isSuperadmin = false,
  unreadInbox = 0,
  todoCount = 0,
  nextNightKind = null,
  ownerTabs = [],
}: {
  /**
   * Tabs for the platform owner account alone, added under Website &
   * settings. Sent by the layout only when the viewer is that account, so
   * nobody else's page carries even their names.
   */
  ownerTabs?: { href: string; label: string }[];
  /** The kind of tonight's (or the next) night: sets the Tonight links. */
  nextNightKind?: string | null;
  isSuperadmin?: boolean;
  /** Contact messages still marked new, so the nav can say so. */
  unreadInbox?: number;
  /** Jobs on Home's to-do list, shown on the Home button. */
  todoCount?: number;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  // Close the phone menu whenever the page changes (a tap on a link, or back).
  const [seenPath, setSeenPath] = useState(pathname);
  if (pathname !== seenPath) {
    setSeenPath(pathname);
    setMenuOpen(false);
  }

  /** Unanswered messages ride the Inbox tab, as a plain count. */
  const badgeFor = (tab: Tab) =>
    tab.href === "/admin/inbox" && unreadInbox > 0 ? unreadInbox : 0;

  // The sign-in wall isn't part of the panel.
  if (pathname.startsWith("/admin/sign-in")) return null;

  const isActive = (tab: Tab) => {
    const path = pathOf(tab.href);
    return tab.exact ? pathname === path : pathname === path || pathname.startsWith(`${path}/`);
  };

  // Each tab follows its own or its group's superadmin rule; the owner's own
  // tabs (from the layout, only ever sent to that account) always show.
  const visible = (t: Tab, groupSuper = false) => !(t.superOnly || groupSuper) || isSuperadmin;
  const OWNER_GROUP = "Website & settings";
  const groups = GROUPS.map((g) => ({
    ...g,
    tabs: [
      ...(g.label === "Tonight" ? tonightTabs(nextNightKind) : g.label === "This season" ? seasonTabs(g.tabs, nextNightKind) : g.tabs).filter(
        (t) => visible(t, g.superOnly),
      ),
      ...(g.label === OWNER_GROUP ? ownerTabs : []),
    ],
  })).filter((g) => g.tabs.length > 0);
  const archive = ARCHIVE.filter((t) => visible(t));
  const inArchive = archive.some(isActive);

  // The phone bar's title. Sub-pages (email/scheduled) match their section.
  // Said out loud, not only to screen readers: on a phone it's the only place
  // that tells you which page you're on.
  const onHome = pathname === "/admin";
  const current = onHome ? "Home" : ([...groups.flatMap((g) => g.tabs), ...archive].find(isActive)?.label ?? null);

  /*
   * Home is the one place that says what needs doing, so it is a big button
   * of its own at the top of the menu, not a line in a list, with the number
   * of jobs waiting on it.
   */
  const homeButton = (size: "phone" | "desk") => (
    <Link
      href="/admin"
      aria-current={onHome ? "page" : undefined}
      onClick={() => setMenuOpen(false)}
      className={`flex items-center gap-2.5 rounded-xl border-2 px-3.5 font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-haze/50 ${
        size === "phone" ? "min-h-12 text-base" : "min-h-11 text-[0.9375rem]"
      } ${onHome ? "border-haze bg-haze text-basement" : "border-haze/70 bg-haze/[0.12] text-bone hover:bg-haze/[0.2]"}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v9.5h13V10" />
      </svg>
      Home
      {todoCount > 0 && (
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[0.75rem] leading-none ${onHome ? "bg-basement text-gold" : "bg-gold text-basement"}`}>
          {todoCount} to do
        </span>
      )}
    </Link>
  );

  // Calm and compact: muted links, the current page lit by a soft panel and a
  // thin pink edge, not a filled block. Focus stays visible but quiet.
  const linkClass = (tab: Tab, size: "phone" | "desk") => {
    const base =
      size === "phone"
        ? "flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-[0.9375rem] transition-colors"
        : "flex min-h-8 items-center gap-2 rounded-md px-3 py-1 text-sm transition-colors";
    const focus = "outline-none focus-visible:ring-2 focus-visible:ring-haze/50";
    return `${base} ${focus} ${
      isActive(tab)
        ? "bg-bone/[0.08] font-semibold text-white shadow-[inset_2px_0_0_var(--color-haze)]"
        : size === "phone"
          ? "bg-smoke/60 text-bone hover:bg-smoke-2"
          : "text-bone-dim hover:bg-bone/[0.05] hover:text-bone"
    }`;
  };

  const tabLink = (tab: Tab, size: "phone" | "desk") => (
    <Link
      href={tab.href}
      aria-current={isActive(tab) ? "page" : undefined}
      onClick={() => setMenuOpen(false)}
      className={linkClass(tab, size)}
    >
      {tab.label}
      {badgeFor(tab) > 0 && (
        <span
          className="ml-auto rounded-full bg-gold px-1.5 py-0.5 text-[0.75rem] font-bold leading-none text-basement"
        >
          {badgeFor(tab)}
          <span className="sr-only">
            {` unanswered message${badgeFor(tab) === 1 ? "" : "s"}`}
          </span>
        </span>
      )}
    </Link>
  );

  /*
   * One folding section per group. Each heading has its own colour and dot so
   * it stands out from the links; the section you're in (and Tonight) starts
   * open, the rest fold shut, so the menu stays short.
   */
  const groupBlock = (group: Group & { tabs: Tab[] }, size: "phone" | "desk") => {
    const count = group.tabs.reduce((n, t) => n + badgeFor(t), 0);
    const open = group.tabs.some(isActive) || group.label === "Tonight";
    return (
      <details key={`${group.label}-${pathname}`} open={open} className="group/g">
        <summary
          className={`flex cursor-pointer list-none items-center gap-2 rounded-md px-3 text-[0.78rem] font-bold uppercase tracking-[0.07em] outline-none transition-colors hover:bg-bone/[0.05] focus-visible:ring-2 focus-visible:ring-haze/50 [&::-webkit-details-marker]:hidden ${
            size === "phone" ? "min-h-11" : "min-h-8"
          } ${group.tone}`}
        >
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current shadow-[0_0_6px_currentColor]" />
          {group.label}
          {count > 0 && (
            <span className="rounded-full bg-gold px-1.5 py-0.5 text-[0.7rem] normal-case leading-none tracking-normal text-basement group-open/g:hidden">
              {count} new
            </span>
          )}
          <span aria-hidden="true" className="ml-auto text-base leading-none text-bone-dim transition-transform group-open/g:rotate-90">
            ›
          </span>
        </summary>
        <ul className={size === "phone" ? "mb-1 mt-1 grid grid-cols-2 gap-1.5" : "mb-1.5 mt-0.5 flex flex-col gap-px pl-2"}>
          {group.tabs.map((tab) => (
            <li key={tab.href}>{tabLink(tab, size)}</li>
          ))}
        </ul>
      </details>
    );
  };

  const archiveBlock = (size: "phone" | "desk") =>
    archive.length > 0 && (
      // Shut unless you're on one of its pages: it's finished, not today's work.
      <details key={`archive-${pathname}`} open={inArchive} className="group/arch">
        <summary
          className={`flex cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm text-bone-dim transition-colors hover:text-bone [&::-webkit-details-marker]:hidden ${
            size === "phone" ? "min-h-11 bg-smoke/60" : "min-h-9"
          }`}
        >
          <span aria-hidden="true" className="transition-transform group-open/arch:rotate-90">
            ›
          </span>
          Season 1 (finished)
        </summary>
        <ul className={`mt-1.5 grid gap-1.5 ${size === "phone" ? "grid-cols-2" : ""}`}>
          {archive.map((tab) => (
            <li key={tab.href}>{tabLink(tab, size)}</li>
          ))}
        </ul>
      </details>
    );

  return (
    <>
      {/* ------------------------------------------- phone: compact top bar */}
      <nav aria-label="Admin sections" className="border-b border-bone/10 bg-basement lg:hidden">
        <div className="flex min-h-14 items-center gap-3 px-4">
          {/* Two short lines rather than one long one, so "Check-in & draw"
              isn't cut off next to the Menu button. */}
          <p className="min-w-0 flex-1 leading-tight">
            <span className={`block truncate font-semibold text-gold ${current ? "text-sm" : "text-[0.9375rem]"}`}>
              Control room
              {current && <span className="sr-only"> · </span>}
            </span>
            {current && <span className="block truncate text-base font-semibold text-bone">{current}</span>}
          </p>
          {!onHome && (
            <Link
              href="/admin"
              aria-label={todoCount > 0 ? `Home, ${todoCount} to do` : "Home"}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border-2 border-haze/70 bg-haze/[0.12] px-3.5 text-[0.9375rem] font-bold text-bone"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 11.5 12 4l9 7.5" />
                <path d="M5.5 10v9.5h13V10" />
              </svg>
              Home
            </Link>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="admin-phone-menu"
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-5 text-[0.9375rem] font-semibold transition-colors ${
              menuOpen ? "border-haze bg-haze text-basement" : "border-bone/30 text-bone hover:border-bone"
            }`}
          >
            {menuOpen ? "Close" : "Menu"}
            {!menuOpen && unreadInbox > 0 && isSuperadmin && (
              // "3 new", not a bare number: it's the Inbox's unanswered messages.
              <span className="rounded-full bg-gold px-2 py-0.5 text-[0.8125rem] leading-none text-basement">
                {unreadInbox} new
                <span className="sr-only">{` message${unreadInbox === 1 ? "" : "s"} in the Inbox`}</span>
              </span>
            )}
          </button>
        </div>

        {menuOpen && (
          <div id="admin-phone-menu" className="flex flex-col gap-1 border-t border-bone/10 px-4 pb-4 pt-3">
            <div className="mb-1">{homeButton("phone")}</div>
            {groups.map((group) => groupBlock(group, "phone"))}

            {archiveBlock("phone")}

            <Link
              href="/"
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-bone/20 px-3 text-[0.9375rem] text-bone-dim transition-colors hover:border-gold hover:text-gold"
            >
              <span aria-hidden="true">←</span> Public site
            </Link>
          </div>
        )}
      </nav>

      {/* ------------------------------------------------- desktop: sidebar */}
      <nav
        aria-label="Admin sections"
        className="sticky top-0 hidden h-screen w-52 shrink-0 flex-col overflow-y-auto border-r border-bone/10 bg-basement/95 px-3 py-5 lg:flex"
      >
        <p className="px-3 text-[0.95rem] font-bold text-gold">Control room</p>

        <div className="mt-3 flex flex-1 flex-col gap-1">
          <div className="mb-2">{homeButton("desk")}</div>
          {groups.map((group) => groupBlock(group, "desk"))}

          <div className="mt-1">{archiveBlock("desk")}</div>
        </div>

        <Link
          href="/"
          className="mt-5 flex min-h-9 items-center justify-center gap-2 rounded-lg border border-bone/20 px-3 text-sm text-bone-dim transition-colors hover:border-gold hover:text-gold"
        >
          <span aria-hidden="true">←</span> Public site
        </Link>
      </nav>
    </>
  );
}
