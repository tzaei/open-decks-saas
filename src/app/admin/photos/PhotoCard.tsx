"use client";

import { useActionState, useCallback, useState } from "react";

import type { PhotoEdit } from "@/lib/photo-frame";
import { assignPoolPhoto, deletePoolPhoto, type AssignResult } from "./actions";
import { PhotoEditor } from "./PhotoEditor";
import { ConfirmForm } from "../ConfirmForm";

/**
 * One pooled photograph, and the one decision to make about it.
 *
 * Deliberately a picture and a dropdown, nothing else. Whoever does this was
 * in the room on the night and is matching faces to names off a phone, so the
 * only things on screen are the face, the list, and a button.
 *
 * The preview is watermarked exactly as the public page will show it, so what
 * is approved here is what goes out.
 */
export function PhotoCard({
  photo,
  djs,
  readOnly = false,
}: {
  photo: {
    id: string;
    sourceName: string | null;
    /** Changes when the file does (a turn), so the preview reloads. */
    version?: string;
    /** The last edit, so the editor reopens where it was left. */
    edit?: PhotoEdit | null;
    assignedTo: string | null;
    assignedDjId: string | null;
  };
  djs: { id: string; stage_name: string; hasPhoto: boolean }[];
  /** A finished season's photo: shown with its name, no controls. */
  readOnly?: boolean;
}) {
  const [result, submit, pending] = useActionState<AssignResult | null, FormData>(
    assignPoolPhoto,
    null,
  );
  const [editing, setEditing] = useState(false);
  const closeEditor = useCallback(() => setEditing(false), []);

  return (
    <li
      className={`overflow-hidden rounded-xl border ${
        photo.assignedDjId ? "border-acid/40 bg-acid/[0.04]" : "border-smoke-2 bg-smoke/60"
      }`}
    >
      {/* Unoptimised on purpose: this route is private, no-store, and rendered
          per request, so handing it to the image optimiser would only add a
          cache that must never hold an unassigned face. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/admin/pool-photo/${photo.id}${photo.version ? `?v=${encodeURIComponent(photo.version)}` : ""}`}
        alt={photo.sourceName ?? "Unassigned photograph"}
        className="aspect-[4/5] w-full bg-basement object-cover"
        loading="lazy"
      />

      <div className="flex flex-col gap-3 p-4">
        <p className="truncate text-sm text-bone-dim">
          {photo.sourceName ?? "Unnamed file"}
        </p>

        {photo.assignedTo ? (
          <p className="text-base font-semibold text-acid">✓ {photo.assignedTo}</p>
        ) : (
          readOnly && <p className="text-base text-bone-dim">Nobody was tagged.</p>
        )}

        {!readOnly && (
        <>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="min-h-11 rounded-full border border-bone/25 px-4 text-sm font-semibold text-bone transition-colors hover:border-haze hover:text-haze"
        >
          ✎ Edit photo{photo.edit ? " (edited)" : ""}
        </button>
        {editing && (
          <PhotoEditor
            photo={{ id: photo.id, sourceName: photo.sourceName, version: photo.version, edit: photo.edit ?? null }}
            onClose={closeEditor}
          />
        )}

        <form action={submit} className="flex flex-col gap-2">
          <input type="hidden" name="photo_id" value={photo.id} />
          <select
            name="dj_id"
            defaultValue={photo.assignedDjId ?? ""}
            aria-label="Who is in this photo"
            className="min-h-11 w-full rounded-lg border border-bone/15 bg-basement px-3 py-2.5 text-base text-bone outline-none focus:border-haze"
          >
            <option value="">Nobody yet</option>
            {djs.map((dj) => (
              <option key={dj.id} value={dj.id}>
                {dj.stage_name}
                {dj.hasPhoto && dj.id !== photo.assignedDjId ? " (has one)" : ""}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded-full bg-haze px-4 text-base font-bold text-basement transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Saving…" : photo.assignedDjId ? "Change" : "Tag"}
          </button>

          {result && (
            <p
              className={`text-sm ${result.ok ? "text-acid" : "text-gold"}`}
            >
              {result.message}
            </p>
          )}
        </form>

        {/* Behind a confirm, because it deletes the file itself and cannot be
            undone. The wording says what will happen to the competitor's page
            when the photograph is currently on it. */}
        <ConfirmForm
          action={deletePoolPhoto}
          message={
            photo.assignedTo
              ? `Delete this photograph? It is currently on ${photo.assignedTo}'s page and will be removed from it. The file is deleted for good.`
              : "Delete this photograph for good? The file is removed from storage and cannot be recovered."
          }
        >
          <input type="hidden" name="photo_id" value={photo.id} />
          <button
            type="submit"
            className="min-h-11 w-full rounded-full border border-bone/20 text-sm text-bone-dim transition-colors hover:border-haze hover:text-haze"
          >
            Delete photo
          </button>
        </ConfirmForm>
        </>
        )}
      </div>
    </li>
  );
}
