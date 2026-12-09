"use client";

import { startTransition, useActionState, useRef, useState } from "react";

import {
  JUDGES_ONLY_TEXT,
  MAX_JUDGES,
  MAX_SAVES,
  ROUND_KIND_LABEL,
  isJudgesOnly,
  validateRound,
  type Round,
  type RoundKind,
} from "@/lib/rounds";
import { saveRound, type SeasonResult } from "./actions";
import { roundInWords } from "./round-words";

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze";

/**
 * Add or edit one round. Shows the plain-English summary as you type, so what
 * you're setting up reads back the way staff will see it.
 *
 * `locked`: a night using this round already has scores, so only the name and
 * the note can change. The rules ride along unchanged as hidden fields.
 *
 * `season`: from Season 2 a scored round or the final is judges only, so there
 * is no online-votes box to turn on by accident, just the fixed line saying so
 * (the server forces it too, in validateRound).
 */
export function RoundForm({ round, locked = false, season }: { round?: Round; locked?: boolean; season: number }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<RoundKind>(round?.kind ?? "scored");
  const [mode, setMode] = useState(round?.advanceMode ?? "top_n");
  const [preview, setPreview] = useState<string>(round ? roundInWords(round) : "");

  const [result, save, pending] = useActionState<SeasonResult, FormData>(async (prev, data) => {
    const r = await saveRound(prev, data);
    if (r?.ok && !round) {
      formRef.current?.reset();
      setKind("scored");
      setMode("top_n");
      setPreview("");
    }
    return r;
  }, null);

  function refreshPreview() {
    if (!formRef.current) return;
    const raw: Record<string, string> = {};
    for (const [k, v] of new FormData(formRef.current).entries()) raw[k] = String(v);
    const v = validateRound(raw, season);
    setPreview(v.ok ? roundInWords(v.value) : `⚠ ${v.message}`);
  }

  const scored = kind !== "draw";
  const judgesOnly = isJudgesOnly(kind, season);

  if (round && locked) {
    return (
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => save(data));
        }}
        className="grid gap-3 sm:grid-cols-2"
      >
        <input type="hidden" name="id" value={round.id} />
        <input type="hidden" name="kind" value={round.kind} />
        <input type="hidden" name="judges" value={round.judges ?? ""} />
        <input type="hidden" name="judge_max" value={round.judgeMax ?? ""} />
        <input type="hidden" name="crowd_max" value={round.crowdMax} />
        <input type="hidden" name="vote_points_max" value={round.votePointsMax} />
        <input type="hidden" name="advance_mode" value={round.advanceMode ?? ""} />
        <input type="hidden" name="advance_count" value={round.advanceCount ?? ""} />
        <input type="hidden" name="min_score" value={round.minScore ?? ""} />
        <input type="hidden" name="saves_max" value={round.savesMax} />
        <p className="rounded-lg border border-gold/40 bg-gold/[0.06] px-3 py-2 text-sm text-gold sm:col-span-2">
          A night using this round already has scores, so the scoring rules are locked: {roundInWords(round)}.
          You can still change the name and the note. For different rules, add a new round.
        </p>
        <Field label="Name" hint="What staff and the calendar call it, e.g. “Round 1”.">
          <input name="name" required maxLength={60} defaultValue={round.name} className={input} />
        </Field>
        <Field label="Note (optional)" hint="For staff only.">
          <input name="notes" defaultValue={round.notes ?? ""} className={input} />
        </Field>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-haze px-6 text-sm font-semibold text-basement transition-opacity disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save changes"}
          </button>
          {result && (
            <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
              {result.message}
            </p>
          )}
        </div>
      </form>
    );
  }

  return (
    <form
      ref={formRef}
      onChange={refreshPreview}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => save(data));
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      {round && <input type="hidden" name="id" value={round.id} />}

      <Field label="Name" hint="What staff and the calendar call it, e.g. “Round 1”.">
        <input name="name" required maxLength={60} defaultValue={round?.name} className={input} />
      </Field>
      <Field label="Kind of round">
        <select
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as RoundKind)}
          className={input}
        >
          {(Object.keys(ROUND_KIND_LABEL) as RoundKind[]).map((k) => (
            <option key={k} value={k}>
              {ROUND_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </Field>

      {!scored && (
        <p className="text-sm text-bone-dim sm:col-span-2">
          Draw nights pull names from the hat (Sign-ups → Draw). Nobody is scored, so there&apos;s
          nothing else to set.
        </p>
      )}

      {scored && (
        <>
          <Field label="Number of judges" hint={`1 to ${MAX_JUDGES}.`}>
            <input name="judges" inputMode="numeric" required defaultValue={round?.judges ?? 3} className={input} />
          </Field>
          <Field label="Each judge scores out of" hint="Whole numbers, e.g. 10.">
            <input name="judge_max" inputMode="numeric" required defaultValue={round?.judgeMax ?? 10} className={input} />
          </Field>
          <Field label="Crowd score out of" hint="0 = no crowd score.">
            <input name="crowd_max" inputMode="numeric" defaultValue={round?.crowdMax ?? 0} className={input} />
          </Field>
          {judgesOnly ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm text-bone-dim font-medium">Online votes</span>
              <p className="flex min-h-11 items-center rounded-lg border border-bone/10 bg-basement/60 px-3 py-2.5 text-base text-bone">
                {JUDGES_ONLY_TEXT}
              </p>
              <span className="text-sm text-bone-dim">Nights after the draw nights are decided by the judges.</span>
            </div>
          ) : (
            <Field
              label="Online votes worth up to"
              hint="The most-voted DJ that night gets this many points, the rest in proportion. 0 = votes don't count."
            >
              <input name="vote_points_max" inputMode="numeric" defaultValue={round?.votePointsMax ?? 10} className={input} />
            </Field>
          )}

          <fieldset className="flex flex-col gap-2 sm:col-span-2">
            <legend className="text-sm text-bone-dim font-medium">
              Who goes through
            </legend>
            <label className="flex min-h-11 items-center gap-3 text-base text-bone">
              <input
                type="radio"
                className="h-5 w-5 shrink-0"
                name="advance_mode"
                value="top_n"
                checked={mode === "top_n"}
                onChange={() => setMode("top_n")}
              />
              The top scores {kind === "final" ? "(1 = one winner)" : ""}
            </label>
            <label className="flex min-h-11 items-center gap-3 text-base text-bone">
              <input
                type="radio"
                className="h-5 w-5 shrink-0"
                name="advance_mode"
                value="min_score"
                checked={mode === "min_score"}
                onChange={() => setMode("min_score")}
              />
              Everyone who reaches a minimum score
            </label>
          </fieldset>
          {mode === "top_n" ? (
            <Field label="How many go through" hint={kind === "final" ? "1 for a single winner." : undefined}>
              <input
                name="advance_count"
                inputMode="numeric"
                required
                defaultValue={round?.advanceCount ?? (kind === "final" ? 1 : 12)}
                className={input}
              />
            </Field>
          ) : (
            <Field label="Minimum total to go through" hint={judgesOnly ? "Judges + crowd." : "Judges + crowd + vote points."}>
              <input name="min_score" inputMode="decimal" required defaultValue={round?.minScore ?? ""} className={input} />
            </Field>
          )}
          {kind === "final" ? (
            <p className="text-sm text-bone-dim sm:col-span-2">A final has no saves.</p>
          ) : (
            <Field
              label="Saves allowed per night"
              hint={`0 to ${MAX_SAVES}. Judges can bring back DJs who missed the cut. Admin-only: never say the number publicly (publicly it's “at our discretion”). 0 = none.`}
            >
              <input
                name="saves_max"
                inputMode="numeric"
                defaultValue={round?.savesMax ?? MAX_SAVES}
                className={input}
              />
            </Field>
          )}
        </>
      )}

      <div className="sm:col-span-2">
        <Field label="Note (optional)" hint="For staff only.">
          <input name="notes" defaultValue={round?.notes ?? ""} className={input} />
        </Field>
      </div>

      {preview && (
        <p className="rounded-lg border border-bone/12 bg-basement/60 px-3 py-2 text-sm text-bone sm:col-span-2">
          {preview}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-haze px-6 text-sm font-semibold text-basement transition-opacity disabled:opacity-60"
        >
          {pending ? "Saving…" : round ? "Save changes" : "Add round"}
        </button>
        {result && (
          <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm text-bone-dim font-medium">{label}</span>
      {children}
      {hint && <span className="text-sm text-bone-dim">{hint}</span>}
    </label>
  );
}
