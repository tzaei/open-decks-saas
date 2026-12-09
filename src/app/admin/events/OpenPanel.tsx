"use client";

import { useState } from "react";

import { FOLD_SUMMARY, H2, HINT } from "../ui";

/**
 * A folding row, styled like Chrome's Fold, that decides
 * whether it starts open only once. Chrome's Panel is a server component, so
 * a refresh after a save would re-apply its open state and fold the panel
 * shut on the message saying what just happened. This one remembers what the
 * person did with it.
 */
export function OpenPanel({
  title,
  hint,
  startOpen,
  children,
}: {
  title: string;
  hint?: string;
  startOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  // A folding row, like Chrome's Fold: meant to sit with others in one section.
  return (
    <details className="group/panel" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={FOLD_SUMMARY}>
        <span className="min-w-0 flex-1">
          <span className={`block ${H2}`}>{title}</span>
          {hint && <span className={`mt-0.5 block ${HINT}`}>{hint}</span>}
        </span>
        <span aria-hidden="true" className="shrink-0 text-xl leading-none text-bone-dim transition-transform group-open/panel:rotate-90">
          ›
        </span>
      </summary>
      <div className="border-t border-bone/10 p-4 sm:p-5">{children}</div>
    </details>
  );
}
