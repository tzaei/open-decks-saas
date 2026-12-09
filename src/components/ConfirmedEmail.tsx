"use client";

import { useId, useRef, useState } from "react";

/**
 * An email address, typed twice, by hand.
 *
 * A mistyped address is the most expensive error either form can produce and
 * neither one can catch it: the address is syntactically fine, so it saves, and
 * the person simply never hears from us again. Competitors miss their results;
 * voters never get their code, try again with the correct spelling, and end up
 * with two accounts — which is how eighty-odd voters got flagged as duplicates
 * for what was only ever a typo.
 *
 * Typing it twice is the one check that catches it, and only if the second
 * field is genuinely typed. Paste, drag and autofill all reproduce the first
 * mistake perfectly, so the confirmation has to refuse them: a copy of a wrong
 * address is still wrong, and a confirmation that agrees with itself
 * automatically is worse than none, because it looks like verification.
 *
 * The first field keeps autofill, because a browser filling in the address a
 * person actually owns is the good case. Only the confirmation is locked down.
 */
export function ConfirmedEmail({
  name = "email",
  label = "Email",
  hint,
  required = true,
  defaultValue = "",
  fieldClassName,
  labelClassName,
}: {
  name?: string;
  label?: string;
  hint?: string;
  required?: boolean;
  defaultValue?: string;
  fieldClassName: string;
  labelClassName: string;
}) {
  const [first, setFirst] = useState(defaultValue);
  const [second, setSecond] = useState("");
  const [blocked, setBlocked] = useState<string | null>(null);
  const id = useId();

  /*
   * The confirmation has to be typed, and `autocomplete="off"` does not
   * achieve that — browsers ignore it on anything that looks like an email
   * field, which is exactly what this is. Randomising the name does not stop
   * it either; Chrome and Safari both fill on the field's shape.
   *
   * So the value is checked for how it arrived rather than what it says. Every
   * edit carries an `inputType`: a keystroke is `insertText`, a correction is
   * one of the `delete*` kinds, and an IME commit is `insertCompositionText`.
   * Autofill, paste and drag arrive as `insertReplacementText`,
   * `insertFromPaste` and `insertFromDrop` — or with no inputType at all, which
   * is how a browser filling the whole field in one go shows up.
   *
   * Anything not typed is rolled back to the last typed value, so a filled
   * address never survives long enough to be submitted.
   */
  const typed = useRef("");
  const TYPED_IN = new Set([
    "insertText",
    "insertCompositionText",
    "deleteContentBackward",
    "deleteContentForward",
    "deleteWordBackward",
    "deleteWordForward",
    "deleteSoftLineBackward",
    "deleteByCut",
  ]);

  /* Read-only until it is focused. A field that is read-only when the page
     loads is skipped by autofill entirely, and clicking into it makes it
     writable — which is the moment a person is about to type anyway. */
  const [armed, setArmed] = useState(false);

  const norm = (v: string) => v.trim().toLowerCase();
  const started = second.length > 0;
  const matches = norm(first) === norm(second);
  // Nothing to confirm yet, so no complaint about it not matching.
  const showMismatch = started && !matches;
  const confirmed = first.length > 0 && started && matches;

  /** Paste, drop and autofill all copy the first answer, mistake included. */
  const refuse = (how: string) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    setBlocked(how);
  };


  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-2">
        <span className={labelClassName}>{label}</span>
        <input
          id={`${id}-first`}
          name={name}
          type="email"
          inputMode="email"
          autoComplete="email"
          required={required}
          maxLength={160}
          placeholder="Type your email again"
          value={first}
          onChange={(e) => setFirst(e.target.value)}
          className={fieldClassName}
        />
        {hint && <span className="text-xs leading-relaxed text-bone-dim">{hint}</span>}
      </label>

      <label className="flex flex-col gap-2">
        <span className={labelClassName}>Confirm email</span>
        <input
          id={`${id}-second`}
          /* Not `type="email"`: that is the shape browsers autofill on sight.
             The keyboard is still an email keyboard, and the address is
             validated by having to match the first field. */
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          data-lpignore="true"
          data-1p-ignore="true"
          data-form-type="other"
          readOnly={false}
          onFocus={() => setArmed(true)}
          name={`${name}_confirm_${id.replace(/[^a-zA-Z0-9]/g, "")}`}
          required={required}
          maxLength={160}
          value={second}
          onChange={(e) => {
            const how = (e.nativeEvent as InputEvent | undefined)?.inputType;
            // Typed, or corrected. Accept it and remember it.
            // Only a paste or a drop is refused. Phone keyboards fill this in
            // through autocorrect and predictive text (insertReplacementText),
            // and some report no input type at all; refusing those made the
            // box impossible to fill on a phone.
            if (how !== "insertFromPaste" && how !== "insertFromDrop") {
              typed.current = e.target.value;
              setSecond(e.target.value);
              setBlocked(null);
              return;
            }
            // Everything else put the value there without anyone typing it.
            e.target.value = typed.current;
            setSecond(typed.current);
            setBlocked(
              how === "insertFromPaste"
                ? "Pasting is off here"
                : how === "insertFromDrop"
                  ? "Dragging it in is off here"
                  : "Autofill is off here",
            );
          }}
          onPaste={refuse("Pasting is off here")}
          onDrop={refuse("Dragging it in is off here")}
          onCopy={(e) => e.preventDefault()}
          onCut={(e) => e.preventDefault()}
          aria-invalid={showMismatch || undefined}
          aria-describedby={`${id}-note`}
          className={`${fieldClassName} ${
            showMismatch ? "!border-gold" : confirmed ? "!border-acid" : ""
          }`}
        />
      </label>

      <p id={`${id}-note`} className="text-xs leading-relaxed">
        {blocked ? (
          <span className="text-gold">
            {blocked} — type the address out so we know it is right. A pasted
            copy of a typo is still a typo.
          </span>
        ) : showMismatch ? (
          <span className="text-gold">
            These don&rsquo;t match yet. Check for a missing letter, and for
            .com against .co or .con.
          </span>
        ) : confirmed ? (
          <span className="text-acid">✓ Addresses match.</span>
        ) : (
          <span className="text-bone-dim">
            Type the same email address again, so we know it&rsquo;s right.
          </span>
        )}
      </p>
    </div>
  );
}
