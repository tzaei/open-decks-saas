"use client";

import Link from "next/link";
import { useState } from "react";

import { ReturnToHat } from "../djs/ReturnToHat";
import { BTN_DANGER, BTN_PLAIN, BTN_QUIET } from "../ui";

/**
 * A board row's More menu.
 *
 * "Back to the hat" used to sit open under every DJ, including ones drawn
 * weeks ago with votes in. It now lives in here, and only while it is safe:
 * before that DJ's voting opens, and only for the owner account (the action
 * itself refuses anyone else). After voting opens it is not offered at all.
 */
export function BoardMore({
  djId,
  slug,
  stageName,
  voteCount,
  canReturn,
  isSuper,
}: {
  djId: string;
  slug: string;
  stageName: string;
  voteCount: number;
  /** Active, and on the board this season. */
  canReturn: boolean;
  /** Their voting window has opened. */
  isSuper: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setReturning(false);
        }}
        aria-expanded={open}
        aria-label={open ? `Less for ${stageName}` : `More for ${stageName}`}
        className={BTN_PLAIN}
      >
        {open ? "Less" : "More"}
      </button>

      {open && (
        <div className="flex w-full flex-col gap-2.5 rounded-xl border border-bone/12 bg-basement/60 p-3.5">
          <div className="flex flex-wrap gap-2">
            <Link href={`/admin/djs?find=${encodeURIComponent(slug)}`} className={BTN_PLAIN}>
              Edit photo &amp; links
            </Link>
            <Link href={`/djs/${slug}`} target="_blank" className={BTN_QUIET}>
              Public profile ↗
            </Link>
          </div>

          {canReturn &&
            (!isSuper ? (
              <p className="text-sm leading-snug text-bone-dim">
                Drawn by mistake? Only the owner account can put a DJ back in the hat.
              </p>
            ) : returning ? (
              <ReturnToHat
                djId={djId}
                stageName={stageName}
                voteCount={voteCount}
                onCancel={() => setReturning(false)}
                returnTo="/admin/board"
              />
            ) : (
              <button
                type="button"
                onClick={() => setReturning(true)}
                className={`${BTN_DANGER} self-start`}
              >
                Drawn by mistake? Back to the hat…
              </button>
            ))}
        </div>
      )}
    </>
  );
}
