import type { Metadata } from "next";
import Link from "next/link";

import { EnterDrawButton } from "@/components/EnterDrawButton";

import { NeonLockup } from "@/components/NeonLockup";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { getNightTypeNames } from "@/lib/copy";
import { isSupabaseConfigured } from "@/lib/data";
import { denverToday, toDenverISO } from "@/lib/dates";
import { DEFAULT_ROOM, denverClock, nightTypePublicLabelFor, type NightTypeNames } from "@/lib/night-types";
import { requestNow } from "@/lib/request-now";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Calendar",
  description: "The OPEN DECKS Season 2 calendar. Wednesdays at The Warehouse, Denver.",
};

type Night = {
  id: string;
  kind: string;
  season?: number | null;
  label: string;
  starts_at: string;
  doors_at: string | null;
  room: string | null;
};

const TZ = "America/Denver";

/**
 * Nights from the start of today in Denver onward, minus anything hidden or
 * cancelled. Season 1 is all in the past, so it never reaches this page.
 *
 * `hidden` is filtered here as well as by the public read policy, because a
 * signed-in admin's session can see hidden rows.
 */
async function getCalendar(): Promise<Night[]> {
  if (!isSupabaseConfigured()) return [];
  // Request time, read once (the house rule for clocks in server renders).
  const nowMs = await requestNow();
  const startOfToday = toDenverISO(`${denverToday(new Date(nowMs))}T00:00`);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("events")
    .select("id, kind, label, starts_at, doors_at, room, season")
    .eq("hidden", false)
    .neq("status", "cancelled")
    .gte("starts_at", startOfToday)
    .order("starts_at", { ascending: true });
  return (data as Night[]) ?? [];
}

/** Group nights by Denver calendar month, in order. */
function byMonth(nights: Night[]): { month: string; nights: Night[] }[] {
  const groups: { month: string; nights: Night[] }[] = [];
  for (const night of nights) {
    const month = new Date(night.starts_at).toLocaleString("en-US", {
      timeZone: TZ,
      month: "long",
      year: "numeric",
    });
    const last = groups.at(-1);
    if (last?.month === month) last.nights.push(night);
    else groups.push({ month, nights: [night] });
  }
  return groups;
}

/**
 * The public calendar.
 *
 * Shows Season 2's nights once staff add them in the admin Calendar. Until the
 * first one exists, it says so plainly instead of showing last season's dates.
 */
export default async function ShowsPage() {
  const [nights, typeNames] = await Promise.all([getCalendar(), getNightTypeNames()]);

  return (
    <div className="s2 flex flex-1 flex-col">
      <SiteHeader />
      {nights.length === 0 ? <ComingSoon /> : <Calendar nights={nights} typeNames={typeNames} />}
      <SiteFooter />
    </div>
  );
}

function Calendar({ nights, typeNames }: { nights: Night[]; typeNames: NightTypeNames }) {
  return (
    <main id="main" className="flex flex-1 flex-col items-center px-4 py-14 sm:px-12">
      <NeonLockup season="Season 2" size="min(56vw, 13rem)" as="div" />
      <h1 className="neon-amber mt-9 text-center font-neon text-[clamp(2.4rem,8vw,3.75rem)] font-normal leading-[0.95] tracking-[0.02em]">
        The calendar
      </h1>
      <p className="mx-auto mt-4 max-w-md text-center leading-relaxed text-bone">
        Wednesdays at The Warehouse, Denver.
      </p>
      <EnterDrawButton closedClassName="mt-8" className="neon-button mt-8 inline-flex min-h-14 items-center justify-center rounded-full px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]" />

      <div className="mt-14 flex w-full max-w-2xl flex-col gap-12">
        {byMonth(nights).map((group) => (
          <section key={group.month} aria-labelledby={`m-${group.month.replace(" ", "-")}`}>
            <h2
              id={`m-${group.month.replace(" ", "-")}`}
              className="neon-pink text-center font-script text-[clamp(2rem,7vw,2.75rem)] font-normal normal-case leading-none"
            >
              {group.month}
            </h2>
            <ul className="mt-5 flex flex-col gap-3">
              {group.nights.map((night) => (
                <NightCard key={night.id} night={night} typeNames={typeNames} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}

function NightCard({ night, typeNames }: { night: Night; typeNames: NightTypeNames }) {
  const when = new Date(night.starts_at);
  const weekday = when.toLocaleString("en-US", { timeZone: TZ, weekday: "short" });
  const day = when.toLocaleString("en-US", { timeZone: TZ, day: "numeric" });
  const longDate = when.toLocaleString("en-US", {
    timeZone: TZ,
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <li className="flex items-center gap-4 rounded-2xl border border-bone/15 bg-black/30 p-4 sm:gap-6 sm:p-5">
      <time
        dateTime={night.starts_at}
        aria-label={longDate}
        className="flex w-14 shrink-0 flex-col items-center leading-none sm:w-16"
      >
        <span className="label-mono text-bone-dim">{weekday}</span>
        <span className="neon-amber mt-1.5 font-neon text-[2.1rem] sm:text-[2.4rem]">{day}</span>
      </time>
      <div className="min-w-0 flex-1">
        <p className="label-mono text-haze">{nightTypePublicLabelFor(night.kind, night.season, typeNames)}</p>
        <p className="mt-1 break-words text-[1.15rem] font-bold leading-snug text-white">
          {night.label}
        </p>
        <p className="mt-1 text-sm text-bone">
          Doors {denverClock(night.doors_at ?? night.starts_at)} · {night.room || DEFAULT_ROOM}
        </p>
      </div>
    </li>
  );
}

function ComingSoon() {
  return (
    <main id="main" className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center sm:px-12">
      <NeonLockup season="Season 2" size="min(70vw, 16rem)" as="div" />
      <h1 className="neon-amber mt-10 font-neon text-[clamp(2.4rem,8vw,3.75rem)] font-normal leading-[0.95] tracking-[0.02em]">
        Calendar coming soon
      </h1>
      <p className="mx-auto mt-4 max-w-md leading-relaxed text-bone">
        Season 2&apos;s nights are being set now. It&apos;s Wednesdays at The Warehouse, doors 8 PM.
      </p>
      <div className="mt-9 flex flex-col items-center gap-4 sm:flex-row">
        <EnterDrawButton className="neon-button inline-flex min-h-14 items-center justify-center rounded-full px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]" />
        <Link
          href="/rules"
          className="inline-flex min-h-14 items-center justify-center rounded-full border border-bone/30 px-9 text-[0.85rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-white hover:text-white"
        >
          How it works
        </Link>
      </div>
    </main>
  );
}
