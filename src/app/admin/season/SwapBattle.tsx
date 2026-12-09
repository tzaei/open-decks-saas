"use client";

import { useActionState, useState } from "react";

import { afterSwapBattles, afterSwapDjs, seedingWarnings, type SeedBattle, type SeedNight } from "@/lib/knockout-seeding";

import { swapKnockoutBattles, swapKnockoutDjs, type ChangeResult } from "../knockout-changes-actions";

const warnText = (w: string[]) => (w.length ? `\n\n⚠ THIS CHANGES THE SEEDING:\n- ${w.join("\n- ")}` : "");

/** The seeding warnings, in a gold box. */
function SeedingWarning({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <div role="alert" className="rounded-lg border-2 border-gold/70 bg-gold/[0.1] px-2.5 py-2 text-sm leading-snug text-bone">
      <p className="font-bold text-gold">⚠ This changes the seeding</p>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className="mt-1 text-bone-dim">The battles were seeded on purpose. Go ahead only if that&apos;s what you mean to do.</p>
    </div>
  );
}

export type SwapDj = { id: string; name: string; seed: number | null };
export type SwapOption = { id: string; label: string; name: string; night: string; against: string };

/**
 * Once the schedule is confirmed: swap ONE DJ from this battle with one DJ
 * from another battle (any night). Each keeps their seed; everyone else stays
 * put, so every night keeps the same battles. Says what will happen, asks
 * once, then all the DJs in both battles are emailed straight away.
 */
export function SwapBattle({
  battleId,
  what,
  djs,
  night,
  others,
  battles,
  all,
  seedNights,
}: {
  battleId: string;
  /** "GRVF vs Bout Dat". */
  what: string;
  /** The DJs in this battle. */
  djs: (SwapDj & { against: string })[];
  /** This battle's night, in words. */
  night: string;
  /** DJs in other battles that haven't started, grouped by night. */
  others: { night: string; djs: SwapOption[] }[];
  /** Whole battles on other nights it can trade places with, grouped by night. */
  battles: { night: string; battles: { id: string; what: string }[] }[];
  /** Every battle on a night as it stands, and the nights: for the seeding warnings. */
  all: SeedBattle[];
  seedNights: SeedNight[];
}) {
  const [mode, setMode] = useState<"dj" | "battle">("dj");
  return (
    <div className="flex flex-col gap-2">
      <div role="tablist" aria-label="Swap what" className="grid grid-cols-2 gap-1.5">
        {(
          [
            ["dj", "One DJ"],
            ["battle", "Whole battle"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={mode === k}
            onClick={() => setMode(k)}
            className={`min-h-10 rounded-lg border text-sm font-semibold ${
              mode === k ? "border-haze bg-haze/15 text-bone" : "border-bone/20 text-bone-dim hover:text-bone"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "dj" ? (
        <SwapOneDj djs={djs} night={night} others={others} all={all} seedNights={seedNights} />
      ) : (
        <SwapWholeBattle battleId={battleId} what={what} night={night} battles={battles} all={all} seedNights={seedNights} />
      )}
    </div>
  );
}

/** Swap one DJ from this battle with one DJ from another battle. */
function SwapOneDj({
  djs,
  night,
  others,
  all,
  seedNights,
}: {
  djs: (SwapDj & { against: string })[];
  night: string;
  others: { night: string; djs: SwapOption[] }[];
  all: SeedBattle[];
  seedNights: SeedNight[];
}) {
  const [who, setWho] = useState(djs.length === 1 ? djs[0]!.id : "");
  const [with_, setWith] = useState("");
  const [result, save, pending] = useActionState<ChangeResult, FormData>(swapKnockoutDjs, null);
  const me = djs.find((d) => d.id === who);
  const them = others.flatMap((g) => g.djs).find((d) => d.id === with_);
  const ready = Boolean(me && them);
  const battleOf = (id: string) => all.find((b) => b.djs.some((d) => d.id === id))?.id ?? "";
  const warnings = ready ? seedingWarnings(all, afterSwapDjs(all, who, with_), [battleOf(who), battleOf(with_)], seedNights) : [];
  const select =
    "min-h-11 w-full min-w-0 rounded-lg border border-bone/20 bg-basement px-3 py-2 text-[0.9375rem] text-bone focus:border-haze focus:outline-none";

  return (
    <form
      action={(fd) => {
        if (!me || !them) return;
        if (
          !window.confirm(
            `${me.name} plays ${them.night} vs ${them.against}.\n${them.name} plays ${night} vs ${me.against}.${warnText(warnings)}\n\nEvery DJ in both battles gets an email with the change straight away. Swap them?`,
          )
        )
          return;
        save(fd);
        setWith("");
      }}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="dj_a" value={who} />
      <input type="hidden" name="dj_b" value={with_} />
      <label className="flex flex-col gap-1">
        <span className="text-sm text-bone-dim">1. Who&apos;s swapping out?</span>
        <select value={who} onChange={(e) => setWho(e.target.value)} disabled={pending} className={select}>
          <option value="">Pick a DJ…</option>
          {djs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.seed !== null ? ` (#${d.seed})` : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-bone-dim">2. Swap with</span>
        <select value={with_} onChange={(e) => setWith(e.target.value)} disabled={pending || !who} className={select}>
          <option value="">Pick a DJ from another battle…</option>
          {others.map((g) => (
            <optgroup key={g.night} label={g.night}>
              {g.djs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {ready && (
        <p className="rounded-lg border border-haze/40 bg-haze/[0.06] px-2.5 py-2 text-sm leading-snug text-bone">
          <strong>{me!.name}</strong> plays {them!.night} vs {them!.against}. <strong>{them!.name}</strong> plays {night} vs{" "}
          {me!.against}.
        </p>
      )}
      <SeedingWarning warnings={warnings} />
      <button
        type="submit"
        disabled={!ready || pending}
        className="min-h-11 rounded-full bg-haze px-4 text-[0.9375rem] font-bold text-basement disabled:opacity-40"
      >
        {pending ? "Swapping…" : "Swap them"}
      </button>
      {result && !pending && (
        <p role="status" className={`text-sm leading-snug ${result.ok ? "text-acid" : "text-gold"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}

/** Swap this whole battle's night with a battle on another night. */
function SwapWholeBattle({
  battleId,
  what,
  night,
  battles,
  all,
  seedNights,
}: {
  battleId: string;
  what: string;
  night: string;
  battles: { night: string; battles: { id: string; what: string }[] }[];
  all: SeedBattle[];
  seedNights: SeedNight[];
}) {
  const [result, save, pending] = useActionState<ChangeResult, FormData>(swapKnockoutBattles, null);
  return (
    <form action={save} className="flex flex-col gap-1">
      <input type="hidden" name="battle_a" value={battleId} />
      <label className="flex flex-col gap-1">
        <span className="text-sm text-bone-dim">Trade nights with</span>
        <select
          name="battle_b"
          defaultValue=""
          disabled={pending}
          onChange={(e) => {
            const form = e.currentTarget.form;
            const pick = battles.flatMap((g) => g.battles.map((b) => ({ ...b, night: g.night }))).find((b) => b.id === e.currentTarget.value);
            if (!pick) return;
            const warnings = seedingWarnings(all, afterSwapBattles(all, battleId, pick.id), [battleId, pick.id], seedNights);
            if (
              !window.confirm(
                `${what} moves to ${pick.night}.\n${pick.what} moves to ${night}.${warnText(warnings)}\n\nEvery DJ in both battles gets an email with their new day straight away. Swap them?`,
              )
            ) {
              e.currentTarget.value = "";
              return;
            }
            form?.requestSubmit();
          }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-bone/20 bg-basement px-3 py-2 text-[0.9375rem] text-bone focus:border-haze focus:outline-none"
        >
          <option value="">Pick a battle on another night…</option>
          {battles.map((g) => (
            <optgroup key={g.night} label={g.night}>
              {g.battles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.what}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {(pending || result) && (
        <p role="status" className={`text-sm leading-snug ${pending ? "text-bone-dim" : result?.ok ? "text-acid" : "text-gold"}`}>
          {pending ? "Swapping…" : result?.message}
        </p>
      )}
    </form>
  );
}
