"use client";

import { useState } from "react";

import { setVoterFlag } from "../actions";
import { FLAG_REASONS, MANUAL_FLAG } from "../flagged/flag-summary";
import { PillSubmit } from "../SubmitButton";
import { BTN_PLAIN, INPUT } from "../ui";

/**
 * Flag an account, never on one tap: "Flag" opens a short question (why?),
 * with a few plain choices and Other, and only "Flag this account" saves.
 * The reason is stored with the flag and shown on the Flagged page.
 */
export function FlagVoter({
  id,
  email,
  full = true,
}: {
  id: string;
  email: string;
  full?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string>("");
  const [other, setOther] = useState("");

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${BTN_PLAIN} ${full ? "w-full !px-3" : "!px-4"}`}>
        Flag
      </button>
    );
  }

  const why = choice === "other" ? other.trim() : choice;
  return (
    <form
      action={setVoterFlag}
      className="flex w-full min-w-[16rem] flex-col gap-2 rounded-lg border border-gold/40 bg-gold/[0.06] p-3"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="flagged" value="true" />
      <input type="hidden" name="reason" value={`${MANUAL_FLAG}: ${why}`} />
      <p className="text-sm font-semibold text-bone">Why are you flagging {email}?</p>
      {[...FLAG_REASONS, "other"].map((r) => (
        <label key={r} className="flex min-h-11 items-center gap-3 text-sm text-bone">
          <input
            type="radio"
            name="why"
            value={r}
            checked={choice === r}
            onChange={() => setChoice(r)}
            className="h-5 w-5 accent-gold"
          />
          {r === "other" ? "Other" : r}
        </label>
      ))}
      {choice === "other" && (
        <input
          value={other}
          onChange={(e) => setOther(e.target.value)}
          maxLength={200}
          placeholder="Say why, in a few words"
          aria-label="Other reason"
          className={INPUT}
        />
      )}
      <p className="text-sm leading-snug text-bone-dim">
        They can&rsquo;t vote until the flag is cleared. Their votes so far still count until you remove them.
      </p>
      <div className="flex flex-wrap gap-2">
        {why ? (
          <PillSubmit full={false}>Flag this account</PillSubmit>
        ) : (
          <button type="button" disabled className={`${BTN_PLAIN} !px-4 opacity-50`}>
            Flag this account
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setChoice("");
            setOther("");
          }}
          className={`${BTN_PLAIN} !px-4`}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
