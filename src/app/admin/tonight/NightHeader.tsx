import Link from "next/link";
import { Pill } from "../Chrome";
import { JudgesStepper } from "./JudgesStepper";
import { LiveDoor } from "./LiveDoor";

// The night's at-a-glance tiles.
const TILE = "flex min-w-0 flex-col gap-1 rounded-xl border border-bone/12 bg-bone/[0.03] p-2.5 sm:p-3";
const TILE_LABEL = "text-xs font-semibold uppercase tracking-[0.08em] text-bone-dim sm:tracking-[0.12em]";
const TILE_NUMBER = "text-3xl font-bold leading-none tabular-nums text-bone";
// In the tile on a laptop or iPad; a phone gets them as buttons under the tiles.
const TILE_LINK =
  "mt-auto inline-flex min-h-9 items-center whitespace-nowrap pt-1 text-sm font-semibold text-haze underline underline-offset-2 max-sm:!hidden";
const PHONE_LINK =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-bone/25 px-3 text-[0.9375rem] font-semibold text-bone";

/**
 * The top of Run the battles for a Knockout night: its name and time,
 * whether the results are public, a tile each for the battles, the DJs
 * checked in and the door tickets (with where to go for them), then how
 * many judges score tonight.
 */
export function NightHeader({
  eventId,
  label,
  when,
  judges,
  published,
  live,
  battles,
  scored,
  decided,
  here,
  djs,
  tickets,
  confirmed,
}: {
  eventId: string;
  label: string;
  /** The night's date and time, written out. */
  when: string;
  judges: number;
  published: boolean;
  /** The door and check-in are still going (not published, not over). */
  live: boolean;
  battles: number;
  scored: number;
  decided: number;
  /** DJs checked in, of `djs` battling tonight. */
  here: number;
  djs: number;
  tickets: number;
  /** The schedule is confirmed (the DJs were emailed). */
  confirmed: boolean;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-bone/12 bg-panel px-4 py-4">
      {/* The night: name and time, and whether the results are public. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-xl font-bold normal-case leading-snug tracking-normal text-bone [font-family:var(--font-body)]">
            {label}
          </h2>
          <p className="text-[0.9375rem] text-bone-dim">{when}</p>
        </div>
        <Pill tone={published ? "acid" : "dim"}>{published ? "Results on the website" : "Results not public yet"}</Pill>
      </div>

      {/* Tonight at a glance: one tile each, with where to go for it. */}
      <div className={`grid gap-2 ${live && djs > 0 ? "grid-cols-3" : "grid-cols-2"}`}>
        <div className={TILE}>
          <span className={TILE_LABEL}>Battles</span>
          <span className={TILE_NUMBER}>{battles}</span>
          <span className="text-sm text-bone-dim">
            {scored} scored{decided ? ` · ${decided} decided` : ""}
          </span>
        </div>
        {live && djs > 0 && (
          <div className={TILE}>
            <span className={TILE_LABEL}>DJs here</span>
            <span className={`${TILE_NUMBER} ${here === djs ? "text-acid" : ""}`}>
              {here}
              <span className="text-base font-semibold text-bone-dim"> / {djs}</span>
            </span>
            <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-bone/10">
              <span
                className="block h-full rounded-full bg-acid"
                style={{ width: `${Math.round((here / djs) * 100)}%` }}
              />
            </span>
            <Link href={`/admin/knockout-checkin?event=${eventId}`} className={TILE_LINK}>
              DJ check-in →
            </Link>
          </div>
        )}
        <div className={TILE}>
          <span className={TILE_LABEL}>Door tickets</span>
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className={TILE_NUMBER}>{tickets}</span>
            {live && <LiveDoor tickets={tickets} compact />}
          </span>
          <Link href={`/admin/door?event=${eventId}`} className={TILE_LINK}>
            Door sheet →
          </Link>
        </div>
      </div>
      <div className="flex gap-2 sm:hidden">
        {live && djs > 0 && (
          <Link href={`/admin/knockout-checkin?event=${eventId}`} className={PHONE_LINK}>
            DJ check-in →
          </Link>
        )}
        <Link href={`/admin/door?event=${eventId}`} className={PHONE_LINK}>
          Door sheet →
        </Link>
      </div>

      {!confirmed && (
        <p className="text-sm text-gold">
          The schedule isn&apos;t confirmed yet, so the DJs haven&apos;t been emailed. Confirm it in{" "}
          <Link href="/admin/season#challenger-nights" className="underline underline-offset-2">
            Season setup
          </Link>
          .
        </p>
      )}

      <div className="border-t border-bone/10 pt-4">
        <JudgesStepper eventId={eventId} judges={judges} published={published} scored={scored} />
      </div>
    </div>
  );
}
