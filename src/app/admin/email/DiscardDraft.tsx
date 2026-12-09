"use client";

import { useTransition } from "react";

import { deleteTemplateAction, discardDraftAction } from "./actions";

/** Asks first, because a thrown-away draft (or template) is the writing gone. */
export function DiscardDraft({
  id,
  subject,
  kind = "draft",
  label = "Throw away",
}: {
  id: string;
  subject: string;
  kind?: "draft" | "template";
  /** The button's words. */
  label?: string;
}) {
  const [pending, start] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        const ok = window.confirm(
          `Throw away “${subject || (kind === "template" ? "this template" : "this draft")}”?\n\nThe words are gone for good.`,
        );
        if (ok) start(() => (kind === "template" ? deleteTemplateAction(id) : discardDraftAction(id)));
      }}
      className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] text-bone-dim underline decoration-bone/30 underline-offset-4 transition-colors hover:text-gold disabled:opacity-50"
    >
      {pending ? "Throwing away…" : label}
    </button>
  );
}
