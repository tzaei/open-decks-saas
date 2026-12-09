"use client";

import { useActionState } from "react";

import { moveBattleAction, type SetupResult } from "./challenger-actions";

/**
 * Move one battle to another Knockout night. Picking a night saves it; once
 * the schedule is confirmed it asks first, because its DJs get an email.
 */
export function MoveBattle({
  battleId,
  value,
  nights,
  confirmed,
  what,
}: {
  battleId: string;
  value: string | null;
  nights: { id: string; label: string }[];
  /** The schedule is confirmed: moving emails the battle's DJs. */
  confirmed: boolean;
  /** "ALTITUDE vs KALEIDO" (or three names for the three-way), for the question. */
  what: string;
}) {
  const [result, save, pending] = useActionState<SetupResult, FormData>(moveBattleAction, null);
  return (
    <form action={save} className="flex flex-col gap-1">
      <input type="hidden" name="battle_id" value={battleId} />
      <label className="flex flex-col gap-1">
        <span className="text-sm text-bone-dim">Move to another night</span>
        <select
          name="event_id"
          defaultValue={value ?? ""}
          disabled={pending}
          onChange={(e) => {
            const form = e.currentTarget.form;
            const to = nights.find((n) => n.id === e.currentTarget.value)?.label ?? "no night";
            if (confirmed && !window.confirm(`Move ${what} to ${to}? ${what.split(" vs ").length > 2 ? "All three" : "Both"} DJs get an email with the new day.`)) {
              e.currentTarget.value = value ?? "";
              return;
            }
            form?.requestSubmit();
          }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-bone/20 bg-basement px-3 py-2 text-[0.9375rem] text-bone focus:border-haze focus:outline-none"
        >
          {!confirmed && <option value="">No night yet</option>}
          {nights.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label}
            </option>
          ))}
        </select>
      </label>
      {(pending || result) && (
        <p role="status" className={`text-sm leading-snug ${pending ? "text-bone-dim" : result?.ok ? "text-acid" : "text-gold"}`}>
          {pending ? "Saving…" : result?.message}
        </p>
      )}
    </form>
  );
}
