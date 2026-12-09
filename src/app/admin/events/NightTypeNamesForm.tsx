"use client";

import { startTransition, useActionState } from "react";

import {
  NIGHT_TYPE_NAME_MAX,
  SEASON2_NIGHT_TYPES,
  nightTypeCopyKey,
  season2NightTypes,
  type NightKind,
  type NightTypeNames,
} from "@/lib/night-types";
import { saveNightTypeNames, type ActionResult } from "../actions";

const input =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze";

/** What each type is for, so the person renaming it knows which one it is. */
const WHAT: Record<NightKind, string> = {
  lottery: "Names come out of the hat.",
  challenger: "A scored round (Round 1, Round 2…).",
  special: "The final.",
  showcase: "Anything else: a party, a showcase.",
  showdown: "",
};

/**
 * Night type names: what Season 2's four kinds of night are called, in the
 * admin and on the public calendar. A blank box puts the original back.
 */
export function NightTypeNamesForm({ names }: { names: NightTypeNames }) {
  const [result, save, pending] = useActionState<ActionResult | null, FormData>(saveNightTypeNames, null);
  const current = season2NightTypes(names);

  return (
    <form
      onSubmit={(e) => {
        // Submitted by hand so a refused save keeps everything typed.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => save(data));
      }}
      className="flex flex-col gap-5"
    >
      {SEASON2_NIGHT_TYPES.map((t) => {
        const now = current.find((c) => c.kind === t.kind)!;
        return (
          <fieldset key={t.kind} className="flex flex-col gap-3 rounded-lg border border-bone/12 px-4 py-4">
            <legend className="px-1 text-sm text-bone font-medium">
              {now.label}
              <span className="ml-2 normal-case tracking-normal text-bone-dim">{WHAT[t.kind]}</span>
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Called in the admin" hint={`Original: ${t.label}`}>
                <input
                  name={nightTypeCopyKey(t.kind, "label")}
                  defaultValue={now.label}
                  placeholder={t.label}
                  maxLength={NIGHT_TYPE_NAME_MAX}
                  className={input}
                />
              </Field>
              <Field label="Called on the public calendar" hint={`Original: ${t.publicLabel}`}>
                <input
                  name={nightTypeCopyKey(t.kind, "publicLabel")}
                  defaultValue={now.publicLabel}
                  placeholder={t.publicLabel}
                  maxLength={NIGHT_TYPE_NAME_MAX}
                  className={input}
                />
              </Field>
            </div>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-haze px-6 text-sm font-semibold text-basement transition-opacity disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save names"}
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
