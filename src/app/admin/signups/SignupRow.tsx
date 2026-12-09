"use client";

import Image from "next/image";
import type { DrawFor } from "./draw-for";
import { useActionState, useRef, useState, useTransition } from "react";

import { PillSubmit } from "../SubmitButton";
import { INPUT } from "../ui";
import { djPhoto } from "@/lib/dj-photo";
import {
  deleteSignup,
  drawSignup,
  editSignupDetails,
  setSignupStatus,
  toggleCheckin,
  type DrawResult,
} from "./actions";
import { seasonOfTerms } from "@/lib/seasons";
import { isHereOn, NOT_COUNTED } from "./counts";

const EDIT_INPUT = INPUT;

const STATUS_TONE: Record<string, string> = {
  pending: "border-gold/45 bg-gold/[0.07] text-gold",
  drawn: "border-acid/50 bg-acid/[0.08] text-acid",
  declined: "border-haze/50 bg-haze/[0.10] text-haze",
  duplicate: "border-bone/30 bg-bone/[0.06] text-bone-dim",
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Waiting",
  drawn: "Drawn",
  declined: "Declined",
  duplicate: "Duplicate",
};

const btn =
  "min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors";
const fieldLabel = "text-sm text-bone-dim font-medium";

/**
 * One entry, decided from the row.
 *
 * The controls sit on the line with the name rather than in a stacked column,
 * so a list of entries reads as a list of decisions. Everything that is only
 * occasionally needed — the bio, the links, the full signature record — is
 * behind Details, because on a draw night the only questions are who this is
 * and whether they go on the board.
 *
 * Check in and Draw are kept apart so one can't be tapped for the other:
 * Draw only appears once the person is checked in tonight (you have to be in
 * the room to be drawn), it sits at the far end of the row, and it opens a
 * confirm step rather than drawing. Only rows still in the hat get either:
 * drawn, declined and duplicate rows get neither.
 *
 * Drawing is not offered as a status. Changing a row to "drawn" in a dropdown
 * would skip creating the DJ, opening the 72-hour window and sending the
 * notice; the button that does all three is the only way in.
 */
export function SignupRow({
  entry,
  canDelete,
  nightKey,
  drawFor = null,
  nowMs,
  readOnly = false,
  showStatus = true,
  onDrawn,
}: {
  entry: {
    id: string;
    stage_name: string;
    real_name: string;
    email: string;
    phone: string | null;
    city: string | null;
    genres: string[] | null;
    bio_short: string | null;
    links: Record<string, string> | null;
    photo_url: string | null;
    signature_name: string;
    terms_version: string;
    signed_at: string;
    status: string;
    created_at: string;
    /** Absent until migration 0014 runs. */
    checked_in_at?: string | null;
    season?: number | null;
  };
  canDelete: boolean;
  /** Tonight's night key (denverNightOf at request time), or this week's night when today isn't one. */
  nightKey: string;
  /** Which night check-ins and draws are for; asks to confirm when it isn't tonight. */
  drawFor?: DrawFor | null;
  /** Request time, ms. */
  nowMs: number;
  /** A finished season's entry: details to read, no check-in, draw or edits. */
  readOnly?: boolean;
  /** Show the Drawn / Declined / Duplicate tag (off where every row is the same). */
  showStatus?: boolean;
  /** Told when this entry is drawn, so the list keeps the row (and its result) on screen. */
  onDrawn?: (id: string) => void;
}) {
  const [drawResult, draw] = useActionState<DrawResult | null, FormData>(async (prev, form) => {
    const r = await drawSignup(prev, form);
    if (r.ok) onDrawn?.(entry.id);
    return r;
  }, null);
  const [statusResult, mark] = useActionState<DrawResult | null, FormData>(
    setSignupStatus,
    null,
  );
  const [deleteResult, remove] = useActionState<DrawResult | null, FormData>(
    deleteSignup,
    null,
  );
  const [editResult, saveEdit] = useActionState<DrawResult | null, FormData>(
    editSignupDetails,
    null,
  );
  const [editing, setEditing] = useState(false);
  const [checkinResult, setCheckinError] = useState<DrawResult | null>(null);
  const result =
    drawResult ?? statusResult ?? deleteResult ?? editResult ??
    (checkinResult && !checkinResult.ok ? checkinResult : null);

  // "Here" only counts for tonight, and the night runs until 4 AM Denver —
  // a 1:30 AM check-in is still tonight. Next Wednesday every row is
  // naturally unchecked, no reset job.
  const serverHere = isHereOn(entry, nightKey);
  // Flips the instant it's tapped (venue wifi); follows the server again
  // whenever fresh data arrives, and snaps back if the save fails.
  const [localHere, setLocalHere] = useState<boolean | null>(null);
  const [seenServerHere, setSeenServerHere] = useState(serverHere);
  if (serverHere !== seenServerHere) {
    setSeenServerHere(serverHere);
    setLocalHere(null);
  }
  const hereTonight = localHere ?? serverHere;
  const [, startCheckin] = useTransition();
  // A second tap within a second is a double-tap, not "undo": on a laggy
  // phone it would check someone in and straight back out again.
  const lastTap = useRef(0);
  const flipCheckin = () => {
    const t = Date.now();
    if (t - lastTap.current < 1000) return;
    lastTap.current = t;
    const next = !hereTonight;
    // Today isn't an Open Decks night: check it's meant for this week's night.
    if (next && drawFor && drawFor.kind !== "tonight") {
      const ok = window.confirm(
        drawFor.kind === "late"
          ? `Today isn't an Open Decks night.\n\nCheck ${entry.stage_name} in for ${drawFor.label} (${drawFor.day}), this week's night?`
          : `Today isn't an Open Decks night on the calendar.\n\nCheck ${entry.stage_name} in for a new night today (${drawFor.day})?`,
      );
      if (!ok) return;
    }
    setLocalHere(next);
    const form = new FormData();
    form.set("id", entry.id);
    form.set("on", next ? "true" : "false");
    if (drawFor?.kind === "late" && drawFor.eventId) form.set("for_night", drawFor.eventId);
    startCheckin(async () => {
      const res = await toggleCheckin(null, form);
      if (!res.ok) {
        setLocalHere(!next);
        setCheckinError(res);
      } else setCheckinError(null);
    });
  };

  const [details, setDetails] = useState(false);
  const [drawing, setDrawing] = useState(false);

  const links = Object.entries(entry.links ?? {});
  const pending = entry.status === "pending";
  // Declined and duplicate rows are kept for the record, not entries.
  const declined = NOT_COUNTED.includes(entry.status);

  // Midnight Denver at the end of the third day — the same rule the database
  // applies, shown so nobody has to work out what "72 hours" lands on.
  const closesAt = (() => {
    const d = new Date(nowMs);
    d.setDate(d.getDate() + 3);
    const day = d.toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
    });
    return `${day}, midnight MT`;
  })();

  return (
    <li
      className={`border-b border-bone/10 px-3 py-2.5 last:border-b-0 sm:px-4 ${
        declined ? "bg-haze/[0.03]" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-bone/15 bg-basement">
          <Image
            src={djPhoto({ id: entry.id, stage_name: entry.stage_name, photo_url: entry.photo_url })}
            alt=""
            fill
            sizes="40px"
            className={`object-cover ${declined ? "opacity-35 grayscale" : ""}`}
          />

          {declined && (
            <svg
              viewBox="0 0 100 100"
              aria-hidden="true"
              className="absolute inset-0 h-full w-full text-haze"
            >
              <path
                d="M12 12 L88 88 M88 12 L12 88"
                stroke="currentColor"
                strokeWidth="10"
                strokeLinecap="round"
              />
            </svg>
          )}
        </span>

        <span className="min-w-0 flex-1">
          {/* The name wraps rather than being cut off: on a draw night it's
              the one thing that has to be read right. */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={`min-w-0 break-words text-base font-bold ${
                declined ? "text-bone-dim line-through" : "text-bone"
              }`}
            >
              {entry.stage_name}
            </span>
            {/* "In the hat" is the default; only say the status when it's something else. */}
            {!pending && showStatus && (
              <span
                className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-sm font-medium leading-5 ${
                  STATUS_TONE[entry.status] ?? STATUS_TONE.pending
                }`}
              >
                {STATUS_LABEL[entry.status] ?? entry.status}
              </span>
            )}
          </span>
          <span className="mt-0.5 block truncate text-sm text-bone-dim">
            {entry.real_name}
            {entry.genres?.length ? ` · ${entry.genres.join(", ")}` : ""}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {/* Check-in is for people still in the hat: a drawn name is
              already picked, a declined one is out. */}
          {pending && !readOnly && (
            <button
              type="button"
              onClick={flipCheckin}
              aria-pressed={hereTonight}
              aria-label={hereTonight ? `${entry.stage_name} is here. Tap to undo check-in` : `Check in ${entry.stage_name}`}
              className={`${btn} ${
                hereTonight
                  ? "border-acid bg-acid font-bold text-basement"
                  : "border-acid/45 text-acid hover:bg-acid hover:text-basement"
              }`}
            >
              {hereTonight ? "✓ Here" : "Check in"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setDetails((v) => !v)}
            aria-expanded={details}
            aria-label={details ? `Less about ${entry.stage_name}` : `More about ${entry.stage_name}`}
            className={`${btn} !px-3 border-transparent text-bone-dim hover:text-bone`}
          >
            {details ? "Less" : "More"}
          </button>
        </span>

        {/* Draw: its own line on a phone, at the far end on a wide screen,
            never next to Check in, and only for someone who is here. */}
        {pending && hereTonight && !readOnly && (
          <span className="flex basis-full justify-end sm:basis-auto sm:border-l sm:border-bone/15 sm:pl-3">
            <button
              type="button"
              onClick={() => setDrawing((v) => !v)}
              aria-expanded={drawing}
              className={`${btn} ${
                drawing
                  ? "border-bone/25 text-bone-dim"
                  : "border-haze/50 bg-haze/[0.08] font-bold text-haze hover:bg-haze hover:text-basement"
              }`}
            >
              {drawing ? "Cancel draw" : "Draw…"}
            </button>
          </span>
        )}
      </div>

      {/* The two decisions that travel with a draw, made here rather than
          remembered later. Opening voting starts a clock that cannot be
          restarted without handing that DJ more time than anyone else got, so
          the deadline is spelled out on the control itself. */}
      {drawing && pending && hereTonight && !readOnly && (
        <form
          action={draw}
          className="mt-2.5 flex flex-col gap-2.5 rounded-xl border border-haze/30 bg-haze/[0.04] p-3.5"
        >
          <input type="hidden" name="id" value={entry.id} />
          {drawFor?.eventId && <input type="hidden" name="event_id" value={drawFor.eventId} />}

          {/* Not tonight's night: say which night this goes on, and make staff
              confirm it. The server checks the same thing before drawing. */}
          {drawFor && drawFor.kind !== "tonight" && (
            <div className="rounded-lg border border-gold/50 bg-gold/[0.08] p-3 text-left text-sm leading-snug text-bone">
              <p className="font-bold text-gold">Today isn&apos;t an Open Decks night</p>
              <p className="mt-1">
                {drawFor.kind === "late" ? (
                  <>
                    This draw goes on <strong>{drawFor.label}</strong> ({drawFor.day}), this week&apos;s night, with that
                    night&apos;s DJs and voting.
                  </>
                ) : (
                  <>This draw makes a new night for today ({drawFor.day}).</>
                )}
                {drawFor.voting ? ` ${drawFor.voting}` : ""}
              </p>
              {drawFor.votingOpen && (
                <p className="mt-1 font-semibold text-gold">
                  Voting for this night is already open, so {entry.stage_name} gets less voting time than the others.
                </p>
              )}
              <label className="mt-2 flex items-start gap-2 font-semibold">
                <input
                  type="checkbox"
                  name="confirm_night"
                  value="yes"
                  required
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-gold)]"
                />
                <span>
                  {drawFor.kind === "late"
                    ? `Yes, ${entry.stage_name} is for ${drawFor.label} (${drawFor.day}), this week's night`
                    : `Yes, make a new night for today (${drawFor.day})`}
                </span>
              </label>
            </div>
          )}

          {/* Season 2 has no voting windows or "you're on the board" email yet:
              both options below are Season 1's and would put a Season 2 DJ on
              Season 1's weekly clock. A Season 2 draw records the DJ privately,
              as a draft, and that is all. */}
          {(entry.season ?? seasonOfTerms(entry.terms_version)) >= 2 ? (
            <p className="text-left text-sm leading-snug text-bone">
              Draw <strong>{entry.stage_name}</strong>? They go on the front page
              with a live DJ profile, on the night&apos;s voting window, and get
              the automatic &ldquo;You&rsquo;ve been drawn&rdquo; email{" "}
              {drawFor?.kind === "late" ? "within the hour" : "at 8 AM the morning after the night"} (unless
              automatic emails are paused in Email). Only the owner can undo a
              draw.
            </p>
          ) : (
            <>
            <label className="flex items-start gap-2 text-left text-sm leading-snug text-bone-dim">
              <input
                type="checkbox"
                name="open_voting"
                defaultChecked
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-haze)]"
              />
              <span>
                Open voting for their week
                <span className="block text-bone-dim">closes {closesAt}</span>
              </span>
            </label>

            <label className="flex items-start gap-2 text-left text-sm leading-snug text-bone-dim">
              <input
                type="checkbox"
                name="notify"
                defaultChecked
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-haze)]"
              />
              <span>Email them the details and the voting rules</span>
            </label>

            </>
          )}

          {/* Filled, not outlined. This is the irreversible one — it creates the
              DJ, puts them on their week's clock, and emails
              them — so it should not look like the two checkboxes above it. */}
          <PillSubmit className="mt-1 min-h-11 w-full rounded-full bg-haze px-4 text-sm font-semibold text-basement transition-opacity hover:opacity-90">
            {(entry.season ?? seasonOfTerms(entry.terms_version)) >= 2 ? `Yes, draw ${entry.stage_name}` : `Draw ${entry.stage_name} onto the board`}
          </PillSubmit>
        </form>
      )}

      {details && (
        <div className="mt-2.5 flex flex-col gap-3 rounded-xl border border-bone/12 bg-basement/60 p-3.5">
          <p className="text-sm text-bone">
            <a href={`mailto:${entry.email}`} className="underline decoration-bone/25 hover:text-white">
              {entry.email}
            </a>
            {entry.phone ? (
              <>
                {" · "}
                <a href={`tel:${entry.phone}`} className="underline decoration-bone/25 hover:text-white">
                  {entry.phone}
                </a>
              </>
            ) : null}
            {entry.city ? <span className="text-bone-dim"> · {entry.city}</span> : null}
          </p>
          {entry.bio_short && (
            <p className="max-w-prose text-sm leading-snug text-bone-dim">
              {entry.bio_short}
            </p>
          )}

          {links.length > 0 && (
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              {links.map(([k, v]) => (
                <a
                  key={k}
                  href={v}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center text-sm text-bone-dim underline decoration-bone/25 hover:text-gold font-medium"
                >
                  {k} ↗
                </a>
              ))}
            </p>
          )}

          {/* Fixing a typo without making somebody sign up twice.
              Contact details only: the agreement below is evidence and is
              never touched by this. Collapsed by default so the row reads the
              same on a busy night. */}
          {editing ? (
            <form action={saveEdit} className="flex flex-col gap-2 rounded-lg border border-haze/30 bg-haze/[0.04] p-3">
              <input type="hidden" name="id" value={entry.id} />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className={fieldLabel}>Email</span>
                  <input name="email" type="email" defaultValue={entry.email} required className={EDIT_INPUT} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={fieldLabel}>Phone</span>
                  <input name="phone" type="tel" defaultValue={entry.phone ?? ""} className={EDIT_INPUT} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={fieldLabel}>Stage name</span>
                  <input name="stage_name" defaultValue={entry.stage_name} required className={EDIT_INPUT} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={fieldLabel}>Real name</span>
                  <input name="real_name" defaultValue={entry.real_name} required className={EDIT_INPUT} />
                </label>
              </div>
              <p className="text-sm leading-snug text-bone-dim">
                Their signed agreement is not changed. If they are already on the
                board, their DJ page updates to match.
              </p>
              <div className="flex gap-2">
                <PillSubmit className="min-h-11 rounded-full bg-haze px-4 text-sm font-semibold text-basement">
                  Save details
                </PillSubmit>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-11 rounded-full border border-bone/25 px-4 text-sm text-bone-dim hover:text-bone font-medium"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : readOnly ? null : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="min-h-11 self-start rounded-full border border-bone/20 px-4 text-sm text-bone-dim transition-colors hover:border-haze hover:text-haze font-medium"
            >
              Edit details
            </button>
          )}

          {/* The signature. Shown in full rather than as a tick, because this is
              the record staff would be asked to produce if it were ever disputed. */}
          <p className="text-sm text-bone-dim">
            Signed &ldquo;{entry.signature_name}&rdquo; · v{entry.terms_version} ·{" "}
            {new Date(entry.signed_at).toLocaleString("en-US", {
              timeZone: "America/Denver",
            })}
          </p>

          {/* Housekeeping, out of the way of the night's buttons. Deleting is
              for rows that should never have existed.

              A drawn entry is not sent back from here: that only flipped the
              entry's status and left their DJ on the board. Undoing a draw is
              On the board → More, which takes them off properly. */}
          {entry.status === "drawn" && !readOnly && (
            <p className="border-t border-bone/10 pt-3 text-sm leading-snug text-bone-dim">
              Drawn by mistake? Undo it from On the board (More), before their voting opens.
            </p>
          )}
          {(entry.status !== "drawn" || canDelete) && !readOnly && (
            <div className="flex flex-wrap gap-2 border-t border-bone/10 pt-3">
              {declined && (
                <form action={mark}>
                  <input type="hidden" name="id" value={entry.id} />
                  <input type="hidden" name="status" value="pending" />
                  <PillSubmit className={`${btn} border-bone/25 text-bone-dim hover:border-gold hover:text-gold`}>
                    Put back in the hat
                  </PillSubmit>
                </form>
              )}
              {pending &&
                (["duplicate", "declined"] as const).map((to) => (
                  <form
                    key={to}
                    action={mark}
                    onSubmit={(e) => {
                      const q =
                        to === "duplicate"
                          ? `Mark ${entry.stage_name} as a duplicate entry? It stops counting and can't be drawn.`
                          : `Mark ${entry.stage_name} as declined? They come out of the hat.`;
                      if (!confirm(q)) e.preventDefault();
                    }}
                  >
                    <input type="hidden" name="id" value={entry.id} />
                    <input type="hidden" name="status" value={to} />
                    <PillSubmit className={`${btn} border-bone/25 text-bone-dim hover:border-gold hover:text-gold`}>
                      {to === "duplicate" ? "Mark duplicate" : "Mark declined"}
                    </PillSubmit>
                  </form>
                ))}
              {canDelete && (
                <form
                  action={remove}
                  onSubmit={(e) => {
                    if (!confirm(`Delete ${entry.stage_name}'s entry for good?`)) e.preventDefault();
                  }}
                >
                  <input type="hidden" name="id" value={entry.id} />
                  <PillSubmit className={`${btn} border-bone/15 text-bone-dim hover:border-haze/50 hover:text-haze`}>
                    Delete entry
                  </PillSubmit>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {result && (
        <p
          role="status"
          className={`mt-2 text-sm ${
            result.ok ? "text-acid" : "text-gold"
          }`}
        >
          {result.message}
        </p>
      )}
    </li>
  );
}
