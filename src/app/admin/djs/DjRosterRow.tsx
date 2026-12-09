"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { deleteDj, updateDjStatus } from "../actions";
import { ReturnToHat } from "./ReturnToHat";
import { MoveToNight, type MoveChoice } from "./MoveToNight";
import { BTN_DANGER } from "../ui";
import { djPhoto } from "@/lib/dj-photo";

/** Not a status the database knows about — a menu item that opens a form. */
const RETURN_TO_HAT = "__return_to_hat";
const MOVE_NIGHT = "__move_night";

const STATUS_WORD: Record<string, string> = {
  draft: "Draft",
  active: "Active",
  eliminated: "Eliminated",
  withdrawn: "Withdrawn",
};

const STATUS_EFFECT: Record<string, string> = {
  draft: "They come off the public board until they're made Active again.",
  active: "They go on the public board.",
  eliminated: "They're shown as out.",
  withdrawn: "They come off the public board.",
};

const STATUS_TONE: Record<string, string> = {
  active: "border-acid/50 bg-acid/[0.08] text-acid",
  draft: "border-bone/25 bg-smoke text-bone-dim",
  eliminated: "border-haze/50 bg-haze/[0.10] text-haze",
  withdrawn: "border-gold/40 bg-gold/[0.06] text-gold",
};

export function RosterRow({
  djId,
  djName,
  photoUrl,
  status,
  ladderRank,
  signed,
  mediaCount,
  windowText,
  windowTone,
  canDelete,
  kitToken,
  canReturn = false,
  voteCount = 0,
  moveNights = [],
  statusLocked = false,
  children,
}: {
  djId: string;
  djName: string;
  photoUrl: string | null;
  status: string;
  ladderRank: number | null;
  signed: boolean;
  mediaCount: number;
  windowText: string;
  windowTone: string;
  /** Deleting erases votes with the row — superadmins only. */
  canDelete: boolean;
  /** Their media-kit token, absent on rows created before migration 0013. */
  kitToken?: string | null;
  /**
   * Whether this row may be taken off its week and put back in the hat.
   *
   * Superadmin only, and only for somebody who was actually drawn — a draft
   * was never on a week, so there is nothing to take them off.
   */
  canReturn?: boolean;
  /** What returning them would cost, shown before anything is pressed. */
  voteCount?: number;
  /** Open Decks nights they could be moved to (a guaranteed second shot). */
  moveNights?: MoveChoice[];
  /** A finished season's record: the status shows, but can't be changed. */
  statusLocked?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const [moving, setMoving] = useState(false);
  const [statusPending, startStatus] = useTransition();
  const [deletePending, startDelete] = useTransition();

  const eliminated = status === "eliminated" || status === "withdrawn";

  /*
   * The hat is not a status, but this is where people look for it.
   *
   * Taking somebody off a week is the same kind of decision as marking them
   * eliminated — it belongs next to those, not buried at the bottom of the
   * edit form where the only way to find it was to already know it existed.
   * Choosing it opens the confirmation rather than doing anything: it deletes
   * votes, and nothing that deletes votes happens on one click of a select.
   *
   * The select is controlled, so the moment React re-renders it snaps back to
   * the real status on its own. Nothing has changed yet.
   */
  function handleStatusChange(e: React.ChangeEvent<HTMLSelectElement>) {
    if (e.target.value === RETURN_TO_HAT) {
      setMoving(false);
      setReturning(true);
      return;
    }
    if (e.target.value === MOVE_NIGHT) {
      setReturning(false);
      setMoving(true);
      return;
    }
    // One slip on a phone's picker takes a DJ off (or puts them on) the
    // public board, so it asks first. Cancel leaves the controlled select
    // showing the real status.
    const label = STATUS_WORD[e.target.value] ?? e.target.value;
    if (!window.confirm(`Change ${djName} to ${label}? ${STATUS_EFFECT[e.target.value] ?? ""}`.trim())) return;
    const fd = new FormData();
    fd.set("id", djId);
    fd.set("status", e.target.value);
    startStatus(() => updateDjStatus(fd));
  }

  function handleDelete() {
    if (
      !window.confirm(
        `Delete ${djName} for good?\n\nThis removes them and all their votes. It can't be undone.`,
      )
    ) {
      return;
    }
    const fd = new FormData();
    fd.set("id", djId);
    startDelete(() => deleteDj(fd));
  }

  return (
    <li className={`px-3 py-2.5 sm:px-4 ${eliminated ? "bg-haze/[0.03]" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-bone/15 bg-basement">
          <Image
            src={djPhoto({ id: djId, stage_name: djName, photo_url: photoUrl })}
            alt=""
            fill
            sizes="44px"
            className={`object-cover ${eliminated ? "opacity-35 grayscale" : ""}`}
          />

          {/* Out is out. On a loud night nobody reads a status word — they see
              the mark or they don't. */}
          {eliminated && (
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

        <span className="min-w-0 flex-1 basis-40">
          <span
            className={`block truncate text-base font-bold ${
              eliminated ? "text-bone-dim line-through" : "text-bone"
            }`}
          >
            {djName}
          </span>
          {/* Signed is the normal case: only say something when it isn't. */}
          {(ladderRank || !signed || mediaCount > 0) && (
            <span className="mt-0.5 block text-sm leading-snug text-bone-dim">
              {[
                ladderRank ? `Rank ${ladderRank}` : null,
                mediaCount ? `${mediaCount} media` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              {!signed && (
                <span className="text-gold">
                  {ladderRank || mediaCount ? " · " : ""}Agreement due
                </span>
              )}
            </span>
          )}
          <span
            className={`block text-sm leading-snug ${windowTone}`}
          >
            {windowText}
          </span>
        </span>

        <span className="flex shrink-0 flex-wrap items-center gap-1.5">
          {statusLocked ? (
            <span
              className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium ${
                STATUS_TONE[status] ?? STATUS_TONE.draft
              }`}
            >
              {STATUS_WORD[status] ?? status}
            </span>
          ) : (
          <select
            value={status}
            onChange={handleStatusChange}
            disabled={statusPending}
            aria-label={`Status for ${djName}`}
            className={`min-h-11 rounded-lg border px-3 py-1.5 text-sm outline-none focus:border-haze font-medium ${
              STATUS_TONE[status] ?? STATUS_TONE.draft
            } ${statusPending ? "opacity-50" : ""}`}
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="eliminated">Eliminated</option>
            <option value="withdrawn">Withdrawn</option>
            {canReturn && (
              <option value={RETURN_TO_HAT}>Back in the hat…</option>
            )}
            {canReturn && <option value={MOVE_NIGHT}>Move to another night…</option>}
          </select>
          )}

          {/* The graphic, one tap from the roster.
              It used to live inside the editor, which meant the way to get a
              picture of a DJ was to click "Edit" — an action nobody takes when
              what they want is an image, and one that looks like it might
              change something. */}
          {kitToken && (
            <a
              href={`/kit/${kitToken}/post/feed?v=0`}
              target="_blank"
              rel="noopener noreferrer"
              title={`Download a social post for ${djName}`}
              className="inline-flex min-h-11 items-center rounded-lg border border-haze/45 bg-haze/[0.07] px-3 text-sm font-semibold text-haze transition-colors hover:bg-haze hover:text-basement"
            >
              Post ↓
            </a>
          )}

          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="min-h-11 rounded-lg border border-bone/25 px-3 text-sm text-bone-dim transition-colors hover:border-bone hover:text-bone font-medium"
          >
            {open ? "Close" : "Edit"}
          </button>

        </span>
      </div>

      {/* Above the editor, because it is the thing that was just asked for.
          Closed again by its own Cancel, or left showing its result. */}
      {returning && canReturn && (
        <div className="mt-3">
          <ReturnToHat
            djId={djId}
            stageName={djName}
            voteCount={voteCount}
            onCancel={() => setReturning(false)}
          />
        </div>
      )}

      {moving && canReturn && (
        <div className="mt-3">
          <MoveToNight djId={djId} stageName={djName} voteCount={voteCount} nights={moveNights} onCancel={() => setMoving(false)} />
        </div>
      )}

      {open && (
        <div className="mt-2">
          {children}
          {/* Delete lives at the very bottom, well apart from everything
              else, so it can't be mistaken for the button above it. */}
          {canDelete && (
            <div className="mt-10 flex flex-col gap-2 rounded-lg border border-gold/30 bg-gold/[0.04] p-3">
              <p className="text-sm leading-snug text-bone-dim">
                {`Takes ${djName} off the site and deletes all their votes. This can't be undone. To take them out of the competition instead, set them to Withdrawn above.`}
              </p>
              <div>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deletePending}
                  aria-label={`Delete ${djName} for good`}
                  className={BTN_DANGER}
                >
                  {deletePending ? "Deleting…" : "Delete this DJ for good"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
