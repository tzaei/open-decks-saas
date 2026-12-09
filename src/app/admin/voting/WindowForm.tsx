"use client";

import { useActionState, useId, useState } from "react";

import { ActionResultNote, SubmitButton } from "../SubmitButton";
import { saveBoardWindow, saveDrawNightWindow, type VotingResult } from "./actions";

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze";
const label = "block text-sm text-bone-dim font-medium";

/** Hours between two datetime-local values, read as plain wall clock. */
function roughHours(opens: string, closes: string): number | null {
  const a = Date.parse(`${opens}Z`);
  const b = Date.parse(`${closes}Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round(((b - a) / 3_600_000) * 4) / 4;
}

/**
 * An opens/closes pair in Denver time, posting to one of the voting actions.
 *
 * `target="night"` moves a draw night's window (and its DJs still on it);
 * `target="board"` moves the DJs named in `ids` (a whole group, or one DJ
 * when `scope="dj"`).
 */
export function WindowForm({
  target,
  eventId,
  ids = [],
  scope = "group",
  opens,
  closes,
  submitLabel,
  warning,
}: {
  target: "night" | "board";
  /** The draw night, for `target="night"`. */
  eventId?: string;
  ids?: string[];
  scope?: "group" | "dj";
  opens: string;
  closes: string;
  submitLabel: string;
  warning?: string;
}) {
  const [result, action] = useActionState<VotingResult | null, FormData>(
    target === "night" ? saveDrawNightWindow : saveBoardWindow,
    null,
  );
  const [o, setO] = useState(opens);
  const [c, setC] = useState(closes);
  const id = useId();
  const hours = roughHours(o, c);
  const backwards = hours !== null && hours <= 0;

  return (
    <form action={action} className="flex flex-col gap-3">
      {target === "night" && <input type="hidden" name="event_id" value={eventId ?? ""} />}
      {target === "board" && (
        <>
          <input type="hidden" name="ids" value={ids.join(",")} />
          <input type="hidden" name="scope" value={scope} />
        </>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor={`${id}-opens`}>
            Voting opens (Denver)
          </label>
          <input
            id={`${id}-opens`}
            className={`${input} mt-1.5`}
            type="datetime-local"
            name="opens"
            value={o}
            onChange={(e) => setO(e.target.value)}
            required
          />
        </div>
        <div>
          <label className={label} htmlFor={`${id}-closes`}>
            Voting closes (Denver)
          </label>
          <input
            id={`${id}-closes`}
            className={`${input} mt-1.5`}
            type="datetime-local"
            name="closes"
            value={c}
            onChange={(e) => setC(e.target.value)}
            required
          />
        </div>
      </div>

      {hours !== null && (
        <p className={`text-sm leading-snug ${backwards ? "text-gold" : "text-bone-dim"}`}>
          {backwards
            ? "Closes before it opens. Move one of them."
            : `About ${hours} hour${hours === 1 ? "" : "s"} of voting.`}
        </p>
      )}

      {warning && (
        <p className="rounded-lg border border-gold/30 bg-gold/[0.06] px-3 py-2 text-sm leading-snug text-bone">
          {warning}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Saving…">
          {submitLabel}
        </SubmitButton>
        <ActionResultNote result={result} />
      </div>
    </form>
  );
}
