import "server-only";

import type { Copy } from "./copy";
import { signupConfirmationS2 } from "./email";
import { denverShort, drawnS2, S2_SITE, verificationS2, type S2Email } from "./email-s2";
import { DEFAULT_VOTE_HOURS, drawNightWindow } from "./draw-night";
import { TERMS_VERSION } from "./signup-terms";
import { votingEmailFor, votingStages, type AutoKind, type VotingKind } from "./voting-mail";
import { denverToday } from "./dates";
import { reminderEmailFor } from "./voter-reminders";
import { battleEmailFor, battleResultFor } from "./s2-challenger-mail";
import { drawDayEmailFor } from "./s2-draw-day-mail";
import { denverLocalToISO } from "./denver-time";

/** A sample Knockout night (Wed Nov 25, doors 8 PM, battles 9 PM) and the night it "moved" to. */
const at = (local: string) => denverLocalToISO(local) ?? `${local}:00-07:00`;
const SAMPLE_BATTLE = {
  stageName: "MASTERMASH",
  seed: 2,
  opponent: { name: "KALEIDO", seed: 39 },
  startsAt: at("2026-11-25T21:00"),
  doorsAt: at("2026-11-25T20:00"),
  knockoutStartsAt: at("2026-12-09T21:00"),
};

/** The sample battle's published result: MASTERMASH won, with judges' totals and door tickets. */
const SAMPLE_SIDES = [
  { id: "m", name: "MASTERMASH", seed: 2, judges: 24, tickets: 3 },
  { id: "k", name: "KALEIDO", seed: 39, judges: 22, tickets: 1 },
];

/**
 * Every automatic email, filled with a made-up DJ.
 *
 * One place for the admin page's subject lines, the preview page and the
 * "Send me a test" button, so all three show exactly what the real send
 * builds. The voting window is the one set for the next draw (Admin →
 * Voting), so the times read the way the DJs will see them.
 */

export type AutoRowKey = "receipt" | "code" | AutoKind | "voter_reminder";

/** The sample voter reminder's unsubscribe link: goes nowhere real. */
export const SAMPLE_UNSUBSCRIBE = `${S2_SITE}/unsubscribe?t=sample`;

export const SAMPLE_STAGE = "MASTERMASH";
const SAMPLE_PLACE = { rank: 3, of: 11, tied: false, night: "Night 1" };
/** A sample draw night, for the dates in the samples. */
const SAMPLE_NIGHT = "2026-11-11";

/**
 * The window a draw night gets, as the draw gives it (the Friday noon after
 * the night, for the season's hours), shown on a sample night.
 */
export function configuredWindow(t: Copy): { opensAt: string; closesAt: string } {
  return drawNightWindow(SAMPLE_NIGHT, Number(t("s2.vote_hours")) || DEFAULT_VOTE_HOURS);
}

/** { day: "Saturday", time: "12 PM" }: a moment as Denver wall-clock words. */
export function denverDayAndTime(ms: number): { day: string; time: string } {
  const day = new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "long" });
  const time = denverShort(new Date(ms)).split(", ").at(-1) ?? "";
  return { day, time };
}

/** "Saturday and Sunday, 12 PM", or "Friday, 12 PM". */
export function daysAt(times: number[]): string {
  if (!times.length) return "";
  const days = times.map((t) => denverDayAndTime(t).day);
  const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : days[0];
  return `${list}, ${denverDayAndTime(times[0]!).time}`;
}

export function sampleAutoEmail(
  key: AutoRowKey,
  t: Copy,
  opts: {
    finalHoursBefore: number;
    origin?: string;
    headerUrl?: string;
    fresh?: boolean;
    /** challenger_result: the letter for a DJ who lost (KALEIDO), not the winner's. */
    out?: boolean;
  },
): S2Email {
  const window = configuredWindow(t);
  const link = `${S2_SITE}/kit/sample`;
  switch (key) {
    case "receipt":
      return signupConfirmationS2(SAMPLE_STAGE, TERMS_VERSION, t, null, opts.origin);
    case "code":
      return verificationS2({ code: "482913", djName: SAMPLE_STAGE, headerUrl: opts.headerUrl });
    case "drawn":
      return drawnS2({ stageName: SAMPLE_STAGE, ...window, link, headerUrl: opts.headerUrl });
    case "voter_reminder":
      // The second morning of the sample window (Saturday), as a voter sees it.
      return reminderEmailFor(
        {
          day: denverToday(new Date(Date.parse(window.opensAt) + 86_400_000)),
          window: { number: 1, label: "Night 1", ...window },
          link: `${S2_SITE}/#vote`,
        },
        SAMPLE_UNSUBSCRIBE,
        opts.headerUrl,
      );
    case "challenger_battle":
    case "challenger_reminder":
      return battleEmailFor({ kind: key }, { ...SAMPLE_BATTLE, headerUrl: opts.headerUrl });
    case "challenger_moved":
      return battleEmailFor(
        { kind: key },
        { ...SAMPLE_BATTLE, startsAt: at("2026-12-02T21:00"), doorsAt: at("2026-12-02T20:00"), headerUrl: opts.headerUrl },
      );
    case "challenger_result":
      return battleEmailFor(
        { kind: key },
        opts.out
          ? {
              ...SAMPLE_BATTLE,
              stageName: "KALEIDO",
              seed: 39,
              opponent: { name: "MASTERMASH", seed: 2 },
              result: battleResultFor(SAMPLE_SIDES, "m", "k"),
              headerUrl: opts.headerUrl,
            }
          : {
              ...SAMPLE_BATTLE,
              result: battleResultFor(SAMPLE_SIDES, "m", "m"),
              quarterFinal: { startsAt: at("2026-12-09T21:00"), doorsAt: at("2026-12-09T20:00") },
              headerUrl: opts.headerUrl,
            },
      );
    case "hat_tonight":
      return drawDayEmailFor(key, {
        stageName: "LOW ORBIT",
        startsAt: at("2026-11-11T21:00"),
        doorsAt: at("2026-11-11T20:00"),
        last: false,
        headerUrl: opts.headerUrl,
        fresh: opts.fresh,
      });
    case "no_need_tonight":
      return drawDayEmailFor(key, {
        stageName: SAMPLE_STAGE,
        startsAt: at("2026-11-11T21:00"),
        doorsAt: at("2026-11-11T20:00"),
        last: false,
        headerUrl: opts.headerUrl,
      });
    default: {
      const kind: VotingKind = key;
      const stage = votingStages(
        Date.parse(window.opensAt),
        Date.parse(window.closesAt),
        opts.finalHoursBefore,
      ).find((s) => s.kind === kind) ?? { kind, seq: kind === "daily" ? 1 : 0 };
      return votingEmailFor(stage, {
        stageName: SAMPLE_STAGE,
        ...window,
        link,
        place: SAMPLE_PLACE,
        finalHoursBefore: opts.finalHoursBefore,
        headerUrl: opts.headerUrl,
      });
    }
  }
}
