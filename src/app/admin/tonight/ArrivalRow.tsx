"use client";

import { useActionState } from "react";

import { BTN_PLAIN, BTN_PRIMARY } from "../ui";
import { setArrival, type NightResult } from "./actions";

/**
 * One DJ in step 2: Here / No-show / Undo.
 *
 * The buttons keep one width and sit on the name's line; whatever the save
 * says goes on its own line underneath the whole row. (With the message
 * inside a button's column, a long one squeezed "No-show" onto two lines.)
 */
export function ArrivalRow({
  eventId,
  djId,
  stageName,
  arrived,
  noShow,
  frozen,
}: {
  eventId: string;
  djId: string;
  stageName: string;
  arrived: boolean;
  noShow: boolean;
  /** Published or the cut is called: show where they stand, no buttons. */
  frozen: boolean;
}) {
  const [result, run, pending] = useActionState<NightResult, FormData>(setArrival, null);
  const fixed = "!w-[5.5rem] !px-2 shrink-0";

  return (
    <li className="px-3 py-1.5">
      <form action={run} className="flex items-center justify-between gap-2">
        <input type="hidden" name="event_id" value={eventId} />
        <input type="hidden" name="dj_id" value={djId} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-bone">{stageName}</span>
          <span className={`text-sm ${arrived ? "text-acid" : noShow ? "text-gold" : "text-bone-dim"}`}>
            {arrived ? "Here" : noShow ? "No-show" : "Not in yet"}
          </span>
        </span>
        {!frozen && (
          <span className="flex shrink-0 gap-2">
            {!arrived && (
              <button type="submit" name="state" value="here" disabled={pending} className={`${BTN_PRIMARY} ${fixed}`}>
                Here
              </button>
            )}
            {!noShow && (
              <button
                type="submit"
                name="state"
                value="no_show"
                disabled={pending}
                onClick={(e) => {
                  if (!window.confirm(`Mark ${stageName} a no-show? A no-show is out when the night is published.`)) {
                    e.preventDefault();
                  }
                }}
                className={`${BTN_PLAIN} ${fixed} whitespace-nowrap`}
              >
                No-show
              </button>
            )}
            {(arrived || noShow) && (
              <button type="submit" name="state" value="reset" disabled={pending} className={`${BTN_PLAIN} ${fixed}`}>
                Undo
              </button>
            )}
          </span>
        )}
      </form>
      {result && (
        <p role="status" className={`mt-1 text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </li>
  );
}
