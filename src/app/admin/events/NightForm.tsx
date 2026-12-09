"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import {
  DEFAULT_DOORS,
  DEFAULT_ROOM,
  DEFAULT_STARTS,
  NIGHT_TYPES,
  SEASON2_NIGHT_TYPES,
  nightTypeLabelFor,
  nightTypesFor,
  type NightKind,
  type NightType,
  type NightTypeNames,
} from "@/lib/night-types";
import type { RoundKind } from "@/lib/rounds";
import { deleteNight, saveNight, setNightHidden, type ActionResult } from "../actions";

/** One night as the form edits it: Denver wall-clock strings, nothing in UTC. */
export type NightFormValues = {
  id: string;
  kind: NightKind;
  label: string;
  date: string;
  doors: string;
  starts: string;
  room: string;
  notes: string;
  hidden: boolean;
  /** "" when the night has no round. */
  roundId: string;
};

/**
 * A round a night can be given, from Season setup, and the nights already on
 * it. A scored round or final is one night's; the draw round is shared.
 */
export type RoundOption = {
  id: string;
  label: string;
  /** Season setup's kind of round: the draw nights' round, a scored round, or the final. */
  kind: RoundKind;
  /** Draw nights share their round; every other kind is one night only. */
  shared: boolean;
  usedBy: { id: string; label: string }[];
};

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze";

const DEFAULT_NAMES = new Set([...NIGHT_TYPES, ...SEASON2_NIGHT_TYPES].map((t) => t.defaultName));

/** The name a type suggests, from the list this form is showing. */
const nameFor = (types: readonly NightType[], kind: string) =>
  types.find((t) => t.kind === kind)?.defaultName ?? types[0]!.defaultName;

/**
 * Add a night, or edit one.
 *
 * The name follows the type until somebody types their own: pick "Knockout
 * night" and the box says "Knockout Night", change your mind to "Showcase" and it
 * follows, but a name you wrote yourself is never overwritten.
 */
export function NightForm({
  night,
  rounds,
  season,
  typeNames,
  defaultDate,
}: {
  night?: NightFormValues;
  /** For a new night: the date to start on (the next free Wednesday). */
  defaultDate?: string;
  /** This season's rounds. Undefined while rounds aren't switched on: no picker. */
  rounds?: RoundOption[];
  /** The night's season, which decides the words for its type. */
  season: number;
  /** Staff's names for Season 2's types (Calendar → Night type names). */
  typeNames?: NightTypeNames;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const types = nightTypesFor(season, typeNames);
  const [kind, setKind] = useState<NightKind>(night?.kind ?? "lottery");
  const [name, setName] = useState(night?.label ?? nameFor(types, "lottery"));
  // The round follows the type: a draw night always gets the draw nights'
  // round (nobody picks it), the final gets the final if it's free.
  const drawRound = rounds?.find((r) => r.kind === "draw");
  const freeFor = (r: RoundOption) => r.shared || r.usedBy.every((u) => u.id === night?.id);
  const roundForKind = (k: NightKind, current: string): string => {
    // Rounds start in Season 2: an older night keeps whatever it has.
    if (!rounds || season < 2) return current;
    if (k === "lottery") return drawRound?.id ?? current;
    // A Knockout night has no round: its battles are set in Season setup.
    if (k === "challenger") {
      const cur = rounds.find((r) => r.id === current);
      return cur && cur.kind !== "draw" ? current : "";
    }
    const currentRound = rounds.find((r) => r.id === current);
    if (currentRound && currentRound.kind !== "draw") return current;
    if (k === "special") return rounds.find((r) => r.kind === "final" && freeFor(r))?.id ?? "";
    if (k === "showdown") return rounds.find((r) => r.kind === "scored" && freeFor(r))?.id ?? "";
    return "";
  };
  // An existing night opens on the round it has (a draw night with none gets
  // the draw round), so opening and saving it never quietly changes it.
  const [roundId, setRoundId] = useState(() =>
    night && (night.kind !== "lottery" || night.roundId)
      ? night.roundId
      : roundForKind(night?.kind ?? "lottery", night?.roundId ?? ""),
  );
  // Rounds a night of this type can be: never the draw round on a non-draw night.
  const roundChoices = (rounds ?? []).filter((r) => r.kind !== "draw" || r.id === roundId);
  // A night stored with a type this season doesn't offer keeps it as an
  // option, so opening and saving it never quietly changes its type.
  const options =
    night && !types.some((t) => t.kind === night.kind)
      ? [...types, { kind: night.kind, label: `${nightTypeLabelFor(night.kind, season, typeNames)} (older type)` }]
      : types;

  const [result, save, pending] = useActionState<ActionResult | null, FormData>(
    async (prev, formData) => {
      const r = await saveNight(prev, formData);
      if (r.ok && !night) {
        formRef.current?.reset();
        setKind("lottery");
        setName(nameFor(types, "lottery"));
        setRoundId(roundForKind("lottery", ""));
      }
      return r;
    },
    null,
  );

  function changeKind(next: NightKind) {
    setKind(next);
    setRoundId((current) => roundForKind(next, current));
    if (!name.trim() || DEFAULT_NAMES.has(name.trim())) setName(nameFor(types, next));
  }

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        // Submitted by hand so a failed save keeps everything that was typed.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => save(data));
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      {night && <input type="hidden" name="id" value={night.id} />}

      <Field label="Date">
        <input type="date" name="date" required defaultValue={night?.date ?? defaultDate} className={input} />
      </Field>
      <Field label="Type of night">
        <select
          name="kind"
          value={kind}
          onChange={(e) => changeKind(e.target.value as NightKind)}
          className={input}
        >
          {options.map((t) => (
            <option key={t.kind} value={t.kind}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Doors open">
        <input
          type="time"
          name="doors"
          required
          defaultValue={night?.doors ?? DEFAULT_DOORS}
          className={input}
        />
      </Field>
      <Field label="Show starts">
        <input
          type="time"
          name="starts"
          required
          defaultValue={night?.starts ?? DEFAULT_STARTS}
          className={input}
        />
      </Field>

      <div className="sm:col-span-2">
        <Field
          label="Name shown on the calendar"
          hint="Exactly what the public sees for this night. Change it any time and save."
        >
          <input
            name="label"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={input}
          />
        </Field>
      </div>

      {/* The round. A draw night's is filled in by itself, so it isn't
          asked; nor is it while Season setup has no rounds to pick from. */}
      {rounds && (kind === "lottery" || (kind === "challenger" && season >= 2 && !roundId) || roundChoices.length === 0) && (
        <input type="hidden" name="round_id" value={roundId} />
      )}
      {rounds && kind === "challenger" && season >= 2 && !roundId && (
        <p className="text-sm leading-snug text-bone-dim sm:col-span-2">
          No round needed: which battles play on this night is set in Season setup → Knockouts.
        </p>
      )}
      {rounds && kind !== "lottery" && !(kind === "challenger" && season >= 2 && !roundId) && roundChoices.length > 0 && (
        <div className="sm:col-span-2">
          <Field label="Round" hint="Which round of the competition this night is. Run the night uses its rules.">
            <select
              name="round_id"
              value={roundId}
              onChange={(e) => setRoundId(e.target.value)}
              className={input}
            >
              <option value="">{kind === "showcase" ? "None (not part of the competition)" : "Pick a round"}</option>
              {roundChoices.map((r) => {
                const others = r.usedBy.filter((u) => u.id !== night?.id);
                const taken = !r.shared && others.length > 0;
                return (
                  <option key={r.id} value={r.id} disabled={taken}>
                    {r.label}
                    {taken ? ` (already used by “${others[0]!.label}”)` : ""}
                  </option>
                );
              })}
            </select>
          </Field>
        </div>
      )}

      <Field label="Room">
        <input name="room" defaultValue={night?.room ?? DEFAULT_ROOM} className={input} />
      </Field>
      <Field label="Note (optional)" hint="For staff only.">
        <input name="notes" defaultValue={night?.notes} className={input} />
      </Field>

      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-haze px-6 text-sm font-semibold text-basement transition-opacity disabled:opacity-60"
        >
          {pending ? "Saving…" : night ? "Save changes" : "Add night"}
        </button>
        <Note result={result} />
      </div>
    </form>
  );
}

/** Hide/Show and Delete for one night. */
export function NightRowActions({ id, label, hidden }: { id: string; label: string; hidden: boolean }) {
  const [hideResult, toggle, hiding] = useActionState(setNightHidden, null);
  const [deleteResult, remove, deleting] = useActionState(deleteNight, null);
  const button =
    "inline-flex min-h-11 items-center justify-center rounded-full border px-5 text-sm transition-colors disabled:opacity-50 font-medium";

  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-bone/10 pt-3">
      <div className="flex flex-wrap gap-3">
        <form action={toggle}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="hidden" value={hidden ? "false" : "true"} />
          <button
            type="submit"
            disabled={hiding}
            className={`${button} border-bone/20 text-bone hover:border-gold hover:text-gold`}
          >
            {hiding ? "…" : hidden ? "Show on site" : "Hide from site"}
          </button>
        </form>
        <form
          action={remove}
          onSubmit={(e) => {
            if (!window.confirm(`Delete “${label}”? This can't be undone.`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={id} />
          <button
            type="submit"
            disabled={deleting}
            className={`${button} border-gold/40 text-gold hover:border-gold hover:bg-gold/10`}
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </form>
      </div>
      <Note result={hideResult} />
      <Note result={deleteResult} />
    </div>
  );
}

function Note({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
      {result.message}
    </p>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-sm font-semibold text-bone">
        {label}
      </span>
      {children}
      {hint && <span className="text-sm text-bone-dim">{hint}</span>}
    </label>
  );
}
