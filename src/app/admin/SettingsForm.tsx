"use client";

import Link from "next/link";
import { useActionState } from "react";

import { updateSettings } from "./actions";
import { ActionResultNote, SubmitButton } from "./SubmitButton";
import type { Settings } from "@/lib/types";

/**
 * The competition settings.
 *
 * Season 2 uses three of them. The rest drive Season 1's pages (the archive
 * at /season-one) and its old format, so they sit folded under "Season 1
 * settings" where nobody changes them by accident. Everything is still in the
 * form, folded or not, so saving never blanks a Season 1 value.
 *
 * Voting on/off isn't here: it is the "Stop all voting now" switch on the
 * Voting page, next to the windows it overrides.
 */
export function SettingsForm({ settings }: { settings: Settings }) {
  const [result, action] = useActionState(updateSettings, null);

  return (
    <form action={action} className="flex flex-col gap-4">
      <p className="text-sm leading-snug text-bone-dim">
        Voting is {settings.voting_open ? "on" : <strong className="text-gold">stopped</strong>}. The switch is on the{" "}
        <Link href="/admin/voting" className="text-haze underline underline-offset-2">
          Voting page
        </Link>
        .
      </p>

      <Field label="Standings visibility" hint="What the public sees on the board and each DJ's page.">
        <select
          name="tally_visibility"
          defaultValue={settings.tally_visibility}
          className={inputClass}
        >
          <option value="rank_only">Rank only, position, no counts</option>
          <option value="public">Public, live vote counts</option>
          <option value="hidden">Hidden, nothing until the finale</option>
          <option value="final">Final, the result, with every vote count</option>
        </select>
      </Field>

      <Field
        label="New voters a day from one wifi"
        hint="How many new people can sign up to vote in one day from the same wifi or phone network (like the bar's wifi). People who've voted before are never blocked."
      >
        <input
          type="number"
          name="ip_registration_cap"
          min={1}
          defaultValue={settings.ip_registration_cap}
          className={inputClass}
        />
      </Field>

      <details className="group rounded-xl border border-bone/12">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-[0.9375rem] font-semibold text-bone">Season 1 settings</span>
            <span className="block text-sm leading-snug text-bone-dim">Season 2 doesn&rsquo;t use these.</span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-xl leading-none text-bone-dim transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-bone/10 p-4">
          <Toggle
            name="challenges_enabled"
            label="Challenges enabled"
            hint="Season 1 challenger nights only."
            defaultChecked={settings.challenges_enabled}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Current round"
              hint="Season 1's round number. Keep it at 4 or lower: above 4 the public site treats voting as always live."
            >
              <input
                type="number"
                name="current_round"
                min={0}
                defaultValue={settings.current_round}
                className={inputClass}
              />
            </Field>
            <Field label="Challenge range" hint="Season 1: how many places up or down a DJ could challenge.">
              <input
                type="number"
                name="challenge_range"
                min={1}
                defaultValue={settings.challenge_range}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Season 1 start" hint="Shown on the Season 1 pages.">
              <input
                type="date"
                name="competition_start"
                defaultValue={settings.competition_start}
                className={inputClass}
              />
            </Field>
            <Field label="Season 1 last competing night">
              <input
                type="date"
                name="competition_end"
                defaultValue={settings.competition_end}
                className={inputClass}
              />
            </Field>
            <Field label="Season 1 final">
              <input
                type="date"
                name="finale_date"
                defaultValue={settings.finale_date ?? ""}
                className={inputClass}
              />
            </Field>
          </div>
          <Field
            label="Announcement banner"
            hint="Shows at the top of the Season 1 archive page (/season-one) only. Leave empty to hide it."
          >
            <input
              type="text"
              name="announcement_banner"
              defaultValue={settings.announcement_banner ?? ""}
              className={inputClass}
              placeholder="e.g. Season 2 is on now: see the front page."
            />
          </Field>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
        <ActionResultNote result={result} />
      </div>
    </form>
  );
}

const inputClass =
  "min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2 text-base text-bone outline-none focus:border-haze";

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
    <label className="flex flex-col gap-1">
      <span className="text-sm font-semibold text-bone">{label}</span>
      {children}
      {hint && <span className="text-sm leading-snug text-bone-dim">{hint}</span>}
    </label>
  );
}

function Toggle({
  name,
  label,
  hint,
  defaultChecked,
}: {
  name: string;
  label: string;
  hint: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex min-h-11 items-start gap-3 rounded-xl border border-bone/12 bg-panel p-3">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 h-5 w-5 accent-[#ff3eb5]"
      />
      <span>
        <span className="block text-sm font-semibold text-bone">{label}</span>
        <span className="mt-0.5 block text-sm leading-snug text-bone-dim">
          {hint}
        </span>
      </span>
    </label>
  );
}
