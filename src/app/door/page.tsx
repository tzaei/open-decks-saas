import type { Metadata } from "next";
import Link from "next/link";

import { billingLockedNow } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import {
  getDoorDevice,
  knockoutTonight,
  normalizeCode,
} from "@/lib/door-device";
import { loadDoorBattles } from "@/lib/door-tickets";
import { loadArrivals } from "@/lib/knockout-checkin";
import { requestNow } from "@/lib/request-now";

import { KnockoutCheckIn } from "../admin/door/KnockoutCheckIn";
import { KnockoutDoorSheet } from "../admin/door/KnockoutDoorSheet";
import { HowItWorks } from "../admin/HowItWorks";
import { addDoorTickets, checkInAtDoor } from "./actions";
import { CodeForm } from "./CodeForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Door tickets",
  robots: { index: false, follow: false },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
  });

function Shell({
  label,
  children,
}: {
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-5 bg-basement px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold text-bone">Door tickets</h1>
        {label && <p className="text-sm text-bone-dim">This device: {label}</p>}
      </header>
      {children}
    </main>
  );
}

/**
 * A door device's (iPad or phone) only page. Without a pass: type the setup code. With one:
 * tonight's Knockout door sheet, and nothing else (no other nights, no admin).
 */
export default async function DoorDevicePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; view?: string }>;
}) {
  if (!isSupabaseConfigured()) return <Shell>Not available.</Shell>;
  const device = await getDoorDevice();
  const sp = await searchParams;
  const linkCode = normalizeCode(sp.code ?? "");

  if (!device) {
    return (
      <Shell>
        <section className="flex max-w-xl flex-col gap-4 rounded-2xl border border-haze/35 bg-haze/[0.05] p-5">
          <h2 className="text-xl font-bold text-bone">
            Set up this iPad or phone for door tickets
          </h2>
          <p className="text-base leading-snug text-bone-dim">
            {linkCode.length === 8 ? (
              <>
                The code from your link is filled in. Tap{" "}
                <strong className="text-bone">Set up</strong>.
              </>
            ) : (
              <>
                Easiest: scan the manager&apos;s QR code with this phone&apos;s camera (admin:{" "}
                <strong className="text-bone">Door tickets → Get a QR code</strong>). Or type the code
                under it here.
              </>
            )}{" "}
            After that, this device can count door tickets and check DJs in
            for tonight, with no sign-in needed.
          </p>
          <CodeForm
            initial={
              linkCode.length === 8
                ? `${linkCode.slice(0, 4)}-${linkCode.slice(4)}`
                : ""
            }
          />
        </section>
      </Shell>
    );
  }

  if (await billingLockedNow()) {
    return (
      <Shell label={device.label}>
        <p className="rounded-xl border border-gold/50 bg-gold/[0.08] px-4 py-3 text-lg text-gold">
          Door tickets are paused right now. Ask the manager.
        </p>
      </Shell>
    );
  }

  const { tonight, next } = await knockoutTonight(await requestNow());
  if (!tonight) {
    return (
      <Shell label={device.label}>
        <div className="rounded-xl border border-bone/15 px-4 py-5">
          <p className="text-xl font-bold text-bone">
            No Knockout night tonight.
          </p>
          <p className="mt-1 text-base text-bone-dim">
            {next
              ? `The door sheet opens here on ${when(next.startsAt)}. Leave this page open or come back then.`
              : "There are no more Knockout nights this season."}
          </p>
        </div>
      </Shell>
    );
  }

  const checkIn = sp.view === "checkin";
  const [loaded, arrivals] = await Promise.all([
    loadDoorBattles(tonight.id),
    checkIn ? loadArrivals(tonight.id) : null,
  ]);
  const tab = (on: boolean) =>
    `flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 px-3 text-lg font-bold ${
      on ? "border-haze bg-haze text-basement" : "border-bone/25 text-bone"
    }`;
  return (
    <Shell label={device.label}>
      <p className="text-base text-bone-dim">
        {tonight.label}, {when(tonight.startsAt)}
      </p>
      <nav aria-label="Door" className="flex gap-2">
        <Link
          href="/door"
          aria-current={!checkIn ? "page" : undefined}
          className={tab(!checkIn)}
        >
          Door tickets
        </Link>
        <Link
          href="/door?view=checkin"
          aria-current={checkIn ? "page" : undefined}
          className={tab(checkIn)}
        >
          DJ check-in
        </Link>
      </nav>
      {checkIn ? (
        !loaded.ok ? (
          <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-base text-gold">
            {loaded.error}
          </p>
        ) : (
          <>
            <p className="text-base text-bone">
              When a DJ arrives, tap <strong>Check in</strong> on their name.
              Wrong one? Tap <strong>Undo</strong>.
            </p>
            <KnockoutCheckIn
              eventId={tonight.id}
              battles={loaded.battles}
              arrivals={arrivals ?? {}}
              save={checkInAtDoor}
            />
          </>
        )
      ) : (
        <>
          <HowItWorks
            steps={[
              <>Someone at the door gives the name of a DJ battling tonight.</>,
              <>
                Tap that DJ&apos;s big <strong>+1 ticket</strong> button. A
                group for the same DJ? Type how many and tap{" "}
                <strong>Add</strong>.
              </>,
              <>
                Tapped the wrong DJ? Tap <strong>−1</strong> under them, then
                tap the right one.
              </>,
            ]}
            note="Each ticket = 2 points for that DJ in tonight's battle."
          />
          {tonight.published && (
            <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-base text-gold">
              Tonight&apos;s results are published, so tickets can&apos;t change
              any more.
            </p>
          )}
          {!loaded.ok ? (
            <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-base text-gold">
              {loaded.error}
            </p>
          ) : loaded.battles.length === 0 ? (
            <p className="rounded-xl border border-bone/15 px-4 py-5 text-base text-bone-dim">
              No battles on tonight yet.
            </p>
          ) : (
            <KnockoutDoorSheet
              eventId={tonight.id}
              battles={loaded.battles}
              locked={tonight.published}
              save={addDoorTickets}
            />
          )}
        </>
      )}
    </Shell>
  );
}
