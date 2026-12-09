import Link from "next/link";

import { Act } from "./Act";
import { setAutoSwitch } from "./auto-actions";
import { autoEmailName, groupWho } from "./email-data";
import { BODY, CARD, SOFT } from "./ui";
import { denverFriendly } from "@/lib/scheduled-campaign";
import type { AutoSettings, UpNextGroup } from "@/lib/voting-mail";

/**
 * The automatic emails in one sentence: on or paused, and what goes next.
 * The top of the Email hub and of the Automatic emails screen.
 *
 * "Last checked" is the hourly check's heartbeat. Over two hours old it turns
 * gold and says so, because a stopped check means no voting emails go.
 */
export function AutoStatus({
  settings,
  next,
  ok,
  now,
  canEdit,
  link = false,
}: {
  settings: AutoSettings;
  next: UpNextGroup | undefined;
  /** False when the automatic-email log can't be read. */
  ok: boolean;
  now: number;
  canEdit: boolean;
  /** On the Email hub: a glowing way in to the full list. */
  link?: boolean;
}) {
  const N = settings.finalHoursBefore;
  const nextLine = next
    ? `Next: “${autoEmailName(next.kind, next.seq, N)}” goes to ${groupWho(next)} ${
        next.state === "due" ? "within the hour" : denverFriendly(next.at, now)
      }.`
    : "Nothing is waiting to go. When DJs are drawn, their emails go by themselves.";

  return (
    <section aria-label="Automatic emails" className={`${CARD} flex flex-col gap-3 p-4 sm:p-5`}>
      {!ok ? (
        <p className="text-base leading-relaxed text-gold">
          Automatic emails to DJs can&apos;t go out right now: the list that keeps track of them isn&apos;t set up.
          Tell whoever looks after the site.
        </p>
      ) : settings.paused ? (
        <>
          <p className="text-base font-semibold leading-relaxed text-gold">
            Automatic emails are paused. Nothing goes to drawn DJs or voters until{" "}
            {canEdit ? "you turn" : "the owner turns"} them back on.
          </p>
          <p className={SOFT}>
            Sign-up receipts and voting codes still go, because people are waiting on them. Anything that came due
            while paused and is more than 3 hours old won&apos;t be sent.
          </p>
        </>
      ) : (
        <p className={BODY}>
          <span className="font-semibold">Automatic emails are on.</span> {nextLine}
        </p>
      )}

      <LastCheck at={settings.lastCheck} now={now} />

      {link && (
        <Link
          href="/admin/email/automatic"
          className="auto-tile-glow inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-acid/70 bg-acid/[0.08] px-5 text-base font-semibold text-acid hover:bg-acid/[0.14] sm:self-start"
        >
          See every automatic email
          <span aria-hidden>→</span>
        </Link>
      )}

      {canEdit &&
        ok &&
        (settings.paused ? (
          <Act
            action={setAutoSwitch}
            fields={{ which: "all", on: "yes" }}
            label="Turn back on"
            pendingLabel="Turning on…"
            tone="primary"
            full
          />
        ) : (
          <Act
            action={setAutoSwitch}
            fields={{ which: "all", on: "no" }}
            label="Pause automatic emails"
            pendingLabel="Pausing…"
            confirm="Pause every automatic email to drawn DJs and voters? Nothing goes to them until you turn it back on."
            full
          />
        ))}
    </section>
  );
}

function LastCheck({ at, now }: { at: string | null; now: number }) {
  if (!at) {
    return <p className={SOFT}>The site sends whatever is due once an hour, so nothing needs doing by hand.</p>;
  }
  const ms = Date.parse(at);
  const hours = (now - ms) / 3_600_000;
  const time = new Date(ms)
    .toLocaleString("en-US", {
      timeZone: "America/Denver",
      ...(hours > 20 ? { weekday: "short", month: "short", day: "numeric" } : {}),
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(/ /g, " ");
  if (hours > 2) {
    return (
      <p className="text-[0.9375rem] font-semibold leading-relaxed text-gold">
        The site last looked for emails to send at {time}, {Math.floor(hours)} hours ago. It should look once an
        hour, so automatic emails may not be going. Tell whoever looks after the site.
      </p>
    );
  }
  return <p className={SOFT}>The site last looked for emails to send at {time}. It looks once an hour.</p>;
}
