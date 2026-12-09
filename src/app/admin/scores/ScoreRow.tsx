"use client";

import { useActionState, useEffect, useState } from "react";

import { saveScore, toggleNoShow, type ScoreResult } from "./actions";

/**
 * One competitor's line on a judged night.
 *
 * Its own form, so a manager can enter a DJ the moment they come off and save
 * that one row. Twenty rows behind a single button means either waiting until
 * the end of the night or two people overwriting each other.
 *
 * Number inputs on purpose: a phone at the side of a stage should offer a
 * number pad, not a keyboard.
 */

const box =
  "w-full rounded-lg border bg-basement px-2.5 py-2.5 text-center font-mono text-base text-bone outline-none focus:border-haze";

export type SavedScore = {
  judge_1: number | null;
  judge_2: number | null;
  judge_3: number | null;
  /** The judges' mark for working the room. Counted once. */
  crowd: number | null;
  /** Heads through the door. Worth two points each. */
  guests: number | null;
  notes: string | null;
} | null;

const FIELDS = ["judge_1", "judge_2", "judge_3", "crowd", "guests"] as const;
/** The four the judges give. Only the door is doubled. */
const JUDGED = ["judge_1", "judge_2", "judge_3", "crowd"] as const;
type Field = (typeof FIELDS)[number];

const LABELS: Record<Field, string> = {
  judge_1: "J1",
  judge_2: "J2",
  judge_3: "J3",
  crowd: "Crowd",
  guests: "Guests",
};

const asText = (n: number | null | undefined) =>
  typeof n === "number" ? String(n) : "";

export function ScoreRow({
  eventId,
  djId,
  stageName,
  score,
  here = false,
  noShow = false,
}: {
  eventId: string;
  djId: string;
  stageName: string;
  score: SavedScore;
  /** On the bill and did not turn up. Not a zero — see `toggleNoShow`. */
  noShow?: boolean;
  /**
   * Whether the door has checked them in tonight.
   *
   * Worth carrying onto this page because the two lists get worked by two
   * people: whoever is scoring needs to know at a glance that the next name
   * down has not walked in yet, rather than hunting for them to ask.
   */
  here?: boolean;
}) {
  const [result, action, saving] = useActionState<ScoreResult, FormData>(
    saveScore,
    null,
  );
  const [, markNoShow] = useActionState<ScoreResult, FormData>(
    toggleNoShow,
    null,
  );

  /*
   * The numbers as typed, not as last saved.
   *
   * The total used to be computed from the saved row, so it sat at "—" while a
   * manager keyed in three judges and only caught up after the save came back.
   * At the side of a stage that reads as the page not working, and the usual
   * response is to press save again.
   */
  const saved = {
    judge_1: asText(score?.judge_1),
    judge_2: asText(score?.judge_2),
    judge_3: asText(score?.judge_3),
    crowd: asText(score?.crowd),
    guests: asText(score?.guests),
    notes: score?.notes ?? "",
  };
  /*
   * A copy on the device, kept until the row is saved.
   *
   * These numbers are the result. A judge reads them out once, a manager keys
   * them in, and if the phone dies or the tab is closed before Save lands
   * there is nowhere on earth they still exist. So every keystroke is written
   * to localStorage and read back on load, and only cleared once the server
   * has confirmed the row.
   *
   * Keyed per night and per competitor, so two managers on two phones never
   * see each other's half-typed numbers.
   */
  const backupKey = `od.score.${eventId}.${djId}`;

  const [draft, setDraft] = useState(saved);
  const [noteOpen, setNoteOpen] = useState(false);
  /** A draft found on this device that never reached the server. */
  const [recovered, setRecovered] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect --
     Reading a device backup is a genuine external-store sync, and it can only
     happen after mount: localStorage does not exist on the server, and doing
     it during render would make the first client render disagree with the
     server's HTML. This is the case the rule exempts, and the read runs once. */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(backupKey);
      if (!raw) return;
      const kept = JSON.parse(raw) as typeof saved;
      // Only offer it when it actually differs from what the server holds;
      // a backup that matches the saved row is just noise.
      const differs = (Object.keys(kept) as (keyof typeof kept)[]).some(
        (k) => (kept[k] ?? "") !== (saved[k] ?? ""),
      );
      if (differs) {
        setDraft(kept);
        setRecovered(true);
        if (kept.notes) setNoteOpen(true);
      } else {
        window.localStorage.removeItem(backupKey);
      }
    } catch {
      // A device with storage switched off still works; it just has no net.
    }
    // Once, on mount. Re-running would fight the manager's own typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* Server data wins when it changes — a save landing, or somebody else
     entering this row on the other phone. Compared during render rather than
     synced in an effect, which is the documented way to react to a new prop. */
  const [seen, setSeen] = useState(saved);
  if (
    seen.judge_1 !== saved.judge_1 ||
    seen.judge_2 !== saved.judge_2 ||
    seen.judge_3 !== saved.judge_3 ||
    seen.crowd !== saved.crowd ||
    seen.guests !== saved.guests ||
    seen.notes !== saved.notes
  ) {
    setSeen(saved);
    setDraft(saved);
  }

  /*
   * Judges plus two points a head.
   *
   * `crowd` is a count of people, because that is what somebody counts at a
   * door. A guest has been worth two points since week one and still is, so
   * the doubling happens here and in the public view, never in what a manager
   * types.
   */
  const DOOR_POINTS = 2;
  const judgeNums = JUDGED.map((f) => draft[f]).filter((v) => v !== "");
  const guests = draft.guests === "" ? null : Number(draft.guests) || 0;
  const total =
    judgeNums.length || guests !== null
      ? judgeNums.reduce((sum, v) => sum + (Number(v) || 0), 0) +
        (guests ?? 0) * DOOR_POINTS
      : null;

  const dirty = FIELDS.some((f) => draft[f] !== saved[f]) || draft.notes !== saved.notes;
  const hasEntry = FIELDS.some((f) => saved[f] !== "");

  /* Written on every change while the row differs from the server, cleared the
     moment it matches. The cleared case matters as much: a stale backup would
     resurrect old numbers over a correction somebody made on another phone. */
  useEffect(() => {
    try {
      if (dirty) window.localStorage.setItem(backupKey, JSON.stringify(draft));
      else window.localStorage.removeItem(backupKey);
    } catch {
      /* no storage, no backup — the page still works */
    }
  }, [dirty, draft, backupKey]);

  /* And the last line of defence: the browser's own "are you sure" when a row
     is still unsaved. It is the only thing that catches a closed tab. */
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <form
      action={action}
      className={`border-b border-bone/[0.07] px-1 py-2 ${dirty ? "bg-gold/[0.04]" : ""}`}
    >
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="dj_id" value={djId} />

      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-40 items-center gap-2 pb-2.5">
          {/* A tick for a row already scored, so scanning twenty names for the
              one nobody entered does not mean reading twenty sets of boxes. */}
          {hasEntry && !dirty && (
            <span className="shrink-0 text-acid" title="Scored">
              ✓
            </span>
          )}
          {/* Arrived reads as loud, missing reads as quiet. The scorer's
              question is "is the next one even in the building", and it should
              be answerable without moving your eyes off the list. */}
          <span
            className={`truncate text-sm ${
              noShow
                ? "font-medium text-bone-dim line-through decoration-bone-dim/50"
                : here
                  ? "font-bold text-haze"
                  : "font-medium text-bone-dim"
            }`}
          >
            {stageName}
          </span>
          {here && !noShow && (
            <span className="shrink-0 rounded-full border border-haze/50 bg-haze/15 px-2 py-0.5 text-sm font-semibold text-haze">
              Here
            </span>
          )}

          {/* One press, reversible, and deliberately not a score field: a
              no-show is not a zero, and the board draws it differently. */}
          <form action={markNoShow} className="ml-auto shrink-0">
            <input type="hidden" name="event_id" value={eventId} />
            <input type="hidden" name="dj_id" value={djId} />
            <input type="hidden" name="no_show" value={noShow ? "no" : "yes"} />
            <button
              type="submit"
              className={`rounded-full border px-2.5 py-0.5 text-sm font-semibold transition-colors ${
                noShow
                  ? "border-[#ff6b6b]/60 bg-[#ff6b6b]/15 text-[#ff6b6b]"
                  : "border-bone/20 text-bone-dim hover:border-bone/50 hover:text-bone"
              }`}
            >
              {noShow ? "No show ✕" : "No show"}
            </button>
          </form>
        </span>

        {FIELDS.map((name) => (
          <label key={name} className="w-[4.2rem] shrink-0">
            {/* Guests is a head count, not a score, and it sits in a row of
                three scores. Everything about it is deliberately different:
                the label, the tint, and the caption under it saying what the
                number becomes. A manager typing 84 in here because a guest is
                worth two points would double it a second time. */}
            {/* The header row above the list already names these four columns.
                Repeating the labels on every competitor printed them twenty
                times over and made each row twice as tall as its numbers. They
                stay on a phone, where there is no header to look up to. */}
            <span className="mb-1 block text-center text-sm text-bone-dim sm:hidden font-medium">
              {LABELS[name]}
            </span>
            <input
              name={name}
              type="number"
              min={0}
              inputMode="numeric"
              /* Left blank when nothing has been entered. A zero placed here
                 by default would be saved as a real score the moment anybody
                 pressed save on the row. */
              value={draft[name]}
              onChange={(e) =>
                setDraft((d) => ({ ...d, [name]: e.target.value }))
              }
              placeholder={name === "guests" ? "0" : ""}
              className={`${box} ${
                draft[name] !== saved[name]
                  ? "border-gold/60"
                  : name === "guests"
                    ? "border-gold/35 bg-gold/[0.04]"
                    : "border-bone/15"
              }`}
            />
            {name === "guests" && (
              <span className="mt-1 block text-center text-sm text-gold/70 font-medium">
                {guests !== null && guests > 0 ? `= ${guests * DOOR_POINTS} pts` : "heads"}
              </span>
            )}
          </label>
        ))}

        <span className="w-[4.2rem] shrink-0 pb-2.5 text-center">
          <span
            className={`block font-mono text-base ${dirty ? "text-gold" : "text-gold/70"}`}
          >
            {total ?? "—"}
          </span>
          {/* The arithmetic, so a manager can check the number rather than
              trust it. Two points a guest is the part people query. */}
          {guests !== null && guests > 0 && (
            <span className="block text-sm text-bone-dim font-medium">
              +{guests * DOOR_POINTS} door
            </span>
          )}
        </span>

        <button
          type="submit"
          disabled={saving}
          className={`w-[4.6rem] shrink-0 rounded-full border py-2 text-center text-sm disabled:opacity-40 font-medium ${
            dirty
              ? "border-acid bg-acid/15 text-acid"
              : "border-transparent text-bone-dim/40"
          }`}
        >
          {saving ? "Saving…" : dirty ? "Save" : "Saved"}
        </button>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        {/* Open when there is something in it, shut when there is not. A note
            is the exception on this page, not the rule, and twenty empty boxes
            is the difference between a list that fits a screen and one that
            does not. */}
        {noteOpen || draft.notes ? (
          <input
            name="notes"
            value={draft.notes}
            autoFocus={noteOpen && !draft.notes}
            onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
            placeholder="Note, only staff see this"
            className="min-w-0 flex-1 basis-64 rounded-lg border border-bone/10 bg-basement px-3 py-1.5 text-sm text-bone-dim outline-none focus:border-bone/30"
          />
        ) : (
          <>
            <input type="hidden" name="notes" value="" />
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="text-sm text-bone-dim/60 hover:text-bone font-medium"
            >
              + Note
            </button>
          </>
        )}
        {/* Unsaved beats saved: the message a manager needs at a glance is the
            one warning them their numbers are still only on this screen. */}
        {result && !result.ok ? (
          <span className="rounded-md border border-haze bg-haze/20 px-2 py-1 text-sm font-semibold text-haze">
            Did not save — {result.message} — press save again
          </span>
        ) : recovered && dirty ? (
          <span className="text-sm text-gold font-medium">
            Recovered from this device — check and save
          </span>
        ) : dirty ? (
          <span className="text-sm text-gold font-medium">
            Not saved yet
          </span>
        ) : result ? (
          <span
            className={`text-sm font-medium ${
              result.ok ? "text-acid" : "text-gold"
            }`}
          >
            {result.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}
