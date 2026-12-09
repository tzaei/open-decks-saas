"use client";

import { useActionState, useEffect, useState } from "react";

import {
  callMatch,
  publishMatch,
  saveMatchScore,
  type MatchResult,
} from "./actions";

/**
 * One head to head match, as a manager works it.
 *
 * Both competitors on one card, because on a knockout night they are one unit:
 * they play back to back, they are judged against each other, and the thing
 * that gets announced is which of the two. A flat list of thirty-two names
 * would make a manager hunt for the other half of every match.
 *
 * Scores save per competitor, so two people can work the card at once and
 * neither overwrites the other. Calling the match is a separate press, and it
 * is the one that decides somebody's season.
 */

const box =
  "w-full rounded-lg border bg-basement px-1 py-2.5 text-center font-mono text-base text-bone outline-none focus:border-haze placeholder:text-[0.55rem] placeholder:uppercase placeholder:tracking-[0.1em] placeholder:text-bone-dim/50";

type Field = "judge_1" | "judge_2" | "judge_3" | "judge_4" | "judge_5" | "crowd";

/**
 * Which boxes a night is scored in. Three judges and the crowd, until the
 * Semi-Final: five judges there, and no crowd mark.
 */
export type Scoring = "standard" | "five_judges";
const FIELD_SETS: Record<Scoring, readonly Field[]> = {
  standard: ["judge_1", "judge_2", "judge_3", "crowd"],
  five_judges: ["judge_1", "judge_2", "judge_3", "judge_4", "judge_5"],
};
const LABELS: Record<Field, string> = {
  judge_1: "J1",
  judge_2: "J2",
  judge_3: "J3",
  judge_4: "J4",
  judge_5: "J5",
  crowd: "Crowd",
};

export type Competitor = {
  djId: string;
  stageName: string;
  seed: number;
  here: boolean;
  /** Null until the match is called. */
  advanced: boolean | null;
  /** On the public bracket, or still private to the booth. */
  live: boolean;
  score: Partial<Record<Field, number | null>> | null;
};

const asText = (n: number | null | undefined) =>
  typeof n === "number" ? String(n) : "";

export function ScoreRow({
  eventId,
  dj,
  decided,
  scoring,
}: {
  eventId: string;
  dj: Competitor;
  decided: boolean;
  scoring: Scoring;
}) {
  const FIELDS = FIELD_SETS[scoring];
  const [result, action, saving] = useActionState<MatchResult, FormData>(
    saveMatchScore,
    null,
  );

  const saved = Object.fromEntries(
    FIELDS.map((f) => [f, asText(dj.score?.[f])]),
  ) as Record<string, string>;
  const [draft, setDraft] = useState(saved);

  /*
   * A copy on the device until the row is saved.
   *
   * Same reasoning as the challenger sheet: a judge reads these out once. If
   * the phone dies between typing and saving there is nowhere else they exist.
   */
  const backupKey = `od.ko.${eventId}.${dj.djId}`;
  const [recovered, setRecovered] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps --
     Reading a device backup is an external-store sync and can only happen
     after mount: localStorage does not exist on the server. It runs once, on
     purpose: re-reading it when the saved row changes would put a stale draft
     back over a number somebody just typed. */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(backupKey);
      if (!raw) return;
      const kept = JSON.parse(raw) as typeof saved;
      /*
       * Only ever fill a row that has nothing saved, and only with real
       * numbers. A stale copy left on the device (an older page, a different
       * set of boxes) once showed blank boxes over a saved score, and one
       * press of Save would have wiped it. The database wins whenever it has
       * anything.
       */
      const savedSomething = FIELDS.some((k) => (saved[k] ?? "") !== "");
      const keptSomething = FIELDS.some((k) => (kept[k] ?? "") !== "");
      if (savedSomething || !keptSomething) {
        window.localStorage.removeItem(backupKey);
        return;
      }
      setDraft({ ...saved, ...Object.fromEntries(FIELDS.map((k) => [k, kept[k] ?? ""])) });
      setRecovered(true);
    } catch {
      // A device that will not give us storage is not a reason to fail.
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */

  /*
   * Clearing the backup is a write to an external store, so it belongs in an
   * effect. Whether to still warn about a recovered draft is state we already
   * hold, so it is derived below rather than set from in here.
   */
  useEffect(() => {
    if (!result?.ok) return;
    try {
      window.localStorage.removeItem(backupKey);
    } catch {
      /* nothing to clean up */
    }
  }, [result, backupKey]);

  const set = (name: string, value: string) => {
    const next = { ...draft, [name]: value };
    setDraft(next);
    try {
      window.localStorage.setItem(backupKey, JSON.stringify(next));
    } catch {
      /* storage is a convenience, not a requirement */
    }
  };

  const total = FIELDS.reduce((sum, f) => sum + (Number(draft[f]) || 0), 0);
  const dirty = FIELDS.some((f) => (draft[f] ?? "") !== (saved[f] ?? ""));
  // A recovered draft stops being news the moment it saves.
  const unsavedRecovery = recovered && !result?.ok;

  return (
    <form
      action={action}
      className={`flex flex-wrap items-end gap-2 px-3 py-3 sm:gap-3 sm:px-4 ${
        dj.advanced === false ? "opacity-55" : ""
      }`}
    >
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="dj_id" value={dj.djId} />

      <span className="flex w-full min-w-0 items-center gap-2.5 sm:w-auto sm:min-w-[11rem] sm:flex-1">
        <span className="w-7 shrink-0 text-center font-mono text-[0.7rem] tabular-nums text-bone-dim">
          {dj.seed}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-sm ${
              dj.here ? "font-bold text-haze" : "font-medium text-bone-dim"
            }`}
          >
            {dj.stageName}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {dj.here && (
              <span className="rounded-full border border-haze/50 bg-haze/15 px-2 py-0.5 text-sm font-semibold text-haze">
                Here
              </span>
            )}
            {dj.advanced === true && (
              <span className="rounded-full border border-acid/50 bg-acid/15 px-2 py-0.5 text-sm font-semibold text-acid">
                Through
              </span>
            )}
            {dj.advanced === false && (
              <span className="rounded-full border border-bone/25 px-2 py-0.5 text-sm font-semibold text-bone-dim">
                Out
              </span>
            )}
          </span>
        </span>
      </span>

      {FIELDS.map((name) => (
        <label key={name} className="w-[3.9rem] shrink-0">
          {/*
            Labelled on every screen, not just a phone.

            These were hidden from the small breakpoint up, which left four
            identical boxes on the booth laptop and only "Total" named. The
            fourth was read as spare: the crowd mark went in for one of thirty
            competitors on the first knockout night, and that night's totals
            ended up on a different scale from the second.
          */}
          <span
            className={`mb-1 block text-center text-sm ${
              name === "crowd" ? "font-semibold text-haze" : "text-bone-dim"
            }`}
          >
            {LABELS[name]}
          </span>
          <input
            name={name}
            type="number"
            inputMode="numeric"
            min={0}
            max={name === "crowd" ? undefined : 30}
            placeholder={LABELS[name]}
            aria-label={name === "crowd" ? "Crowd score" : `Judge ${name.slice(-1)} score`}
            value={draft[name]}
            onChange={(e) => set(name, e.target.value)}
            className={`${box} ${
              dirty ? "border-gold/60" : "border-bone/15"
            }`}
          />
        </label>
      ))}

      <span className="w-[3.2rem] shrink-0 text-center">
        <span className="mb-1 block text-sm text-bone-dim font-medium">
          Total
        </span>
        <span className="block py-2 font-mono text-base font-bold tabular-nums text-gold">
          {total || "—"}
        </span>
      </span>

      <button
        type="submit"
        disabled={saving || (!dirty && !unsavedRecovery)}
        className={`min-h-11 shrink-0 rounded-full border px-4 text-sm transition-colors disabled:opacity-40 font-medium ${
          dirty || unsavedRecovery
            ? "border-gold text-gold hover:bg-gold hover:text-basement"
            : "border-bone/20 text-bone-dim"
        }`}
      >
        {saving ? "…" : dirty || unsavedRecovery ? "Save" : "Saved"}
      </button>

      {/* Loud, because a lost score is the one failure this page cannot have. */}
      {result && !result.ok && (
        <p className="w-full text-sm text-haze font-medium">
          {result.message}. Do not close this page.
        </p>
      )}
      {unsavedRecovery && (
        <p className="w-full text-sm text-gold font-medium">
          Recovered from this device, not yet saved
        </p>
      )}

      {decided && dj.advanced === null && (
        <p className="w-full text-sm text-bone-dim font-medium">
          Scores only. The result is called below.
        </p>
      )}
    </form>
  );
}

export function MatchSheet({
  eventId,
  matchNumber,
  top,
  bottom,
  movedBecause,
  title,
  scoreOnly = false,
  scoring = "standard",
}: {
  eventId: string;
  matchNumber: number;
  top: Competitor;
  bottom: Competitor;
  movedBecause?: string;
  /** Overrides "Match 3" for a fixture the draw did not produce. */
  title?: string;
  /**
   * No winner buttons. For the Semi-Final, where the pair decides nothing and
   * the top six are called together from the scores.
   */
  scoreOnly?: boolean;
  /** Which score boxes this night uses. */
  scoring?: Scoring;
}) {
  const [result, call] = useActionState<MatchResult, FormData>(callMatch, null);
  const [liveResult, goLive] = useActionState<MatchResult, FormData>(
    publishMatch,
    null,
  );
  const decided = top.advanced !== null || bottom.advanced !== null;
  const winner = top.advanced ? top : bottom.advanced ? bottom : null;
  const live = top.live || bottom.live;

  // Nothing to publish until a number or a result exists for one of them.
  const hasSomething =
    decided ||
    [top, bottom].some((d) =>
      d.score
        ? Object.values(d.score).some((n) => n !== null && n !== undefined)
        : false,
    );

  return (
    <li className="overflow-hidden rounded-xl border border-smoke-2 bg-smoke">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-smoke-2 bg-smoke-2/60 px-4 py-2">
        <span className="text-sm text-bone-dim font-medium">
          {title ? <span className="text-haze">{title}</span> : `${scoreOnly ? "Pairing" : "Match"} ${matchNumber}`}
          {movedBecause && <span className="text-gold"> · {movedBecause}</span>}
        </span>
        <span className="flex items-center gap-3">
          {winner && !scoreOnly && (
            <span className="text-sm text-acid font-medium">
              {winner.stageName} goes through
            </span>
          )}
          {live && (
            <span className="rounded-full border border-acid/50 bg-acid/15 px-2 py-0.5 text-sm font-semibold text-acid">
              Live
            </span>
          )}
        </span>
      </div>

      <div className="flex flex-col divide-y divide-smoke-2">
        <ScoreRow eventId={eventId} dj={top} decided={decided} scoring={scoring} />
        <ScoreRow eventId={eventId} dj={bottom} decided={decided} scoring={scoring} />
      </div>

      {/*
        The call. Two buttons, one per competitor, and pressing the name that
        already won clears the result instead of doing nothing, so a wrong call
        is undone the way it was made.
      */}
      {!scoreOnly && (
      <div className="flex flex-wrap items-center gap-2 border-t border-smoke-2 px-4 py-3">
        <span className="mr-1 text-sm text-bone-dim font-medium">
          {decided ? "Called" : "Who goes through?"}
        </span>

        {[top, bottom].map((dj) => {
          const other = dj.djId === top.djId ? bottom : top;
          const won = dj.advanced === true;
          return (
            <form key={dj.djId} action={call}>
              <input type="hidden" name="event_id" value={eventId} />
              <input type="hidden" name="winner_id" value={dj.djId} />
              <input type="hidden" name="loser_id" value={other.djId} />
              <input type="hidden" name="clear" value={won ? "yes" : "no"} />
              <button
                type="submit"
                className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${
                  won
                    ? "border-acid bg-acid text-basement"
                    : "border-bone/25 text-bone-dim hover:border-acid hover:text-acid"
                }`}
              >
                {dj.stageName}
                {won ? " ✓" : ""}
              </button>
            </form>
          );
        })}

        {result && (
          <span
            className={`text-sm font-medium ${
              result.ok ? "text-acid" : "text-haze"
            }`}
          >
            {result.message}
          </span>
        )}

        {decided && (
          <span className="w-full text-sm text-bone-dim font-medium">
            Press the winner again to undo
          </span>
        )}
      </div>
      )}

      {/*
        Publishing, on its own row and after the call.

        Everything above this line is private to the booth. This is the only
        control on the card that anybody outside the building can see the
        effect of, so it is separated from the rest rather than sitting in the
        same row as a save.
      */}
      <form
        action={goLive}
        className="flex flex-wrap items-center gap-3 border-t border-smoke-2 bg-basement/40 px-4 py-3"
      >
        <input type="hidden" name="event_id" value={eventId} />
        <input
          type="hidden"
          name="dj_ids"
          value={`${top.djId},${bottom.djId}`}
        />
        <input type="hidden" name="live" value={live ? "no" : "yes"} />

        <button
          type="submit"
          disabled={!hasSomething && !live}
          className={`min-h-11 rounded-full border px-5 text-sm font-semibold transition-colors disabled:opacity-35 ${
            live
              ? "border-bone/25 text-bone-dim hover:border-bone/50 hover:text-bone"
              : "border-acid text-acid hover:bg-acid hover:text-basement"
          }`}
        >
          {live ? "Take off the site" : "Go live with scores"}
        </button>

        <span className="text-sm text-bone-dim font-medium">
          {live
            ? "Showing on the public bracket"
            : hasSomething
              ? "Saved, not on the site yet"
              : "Nothing entered yet"}
        </span>

        {liveResult && (
          <span
            className={`text-sm font-medium ${
              liveResult.ok ? "text-acid" : "text-haze"
            }`}
          >
            {liveResult.message}
          </span>
        )}
      </form>
    </li>
  );
}
