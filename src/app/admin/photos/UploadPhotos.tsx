"use client";

import { useActionState, useRef, useState } from "react";

import { uploadPoolPhotos, type UploadResult } from "./actions";

/**
 * Dropping a night's camera roll straight into the pool.
 *
 * Multiple files at once, because that is how photographs arrive — nobody
 * uploads eighteen pictures one at a time at 1am. The count is shown before
 * sending so it is obvious whether the right folder was picked.
 *
 * Server Actions cap a request body at 12MB, so a whole shoot may need two
 * passes. Saying so beforehand is kinder than a failure that reads like the
 * tool is broken; re-adding the same files is harmless, since anything already
 * pooled is skipped by name.
 */
export function UploadPhotos() {
  const [result, submit, pending] = useActionState<UploadResult | null, FormData>(
    uploadPoolPhotos,
    null,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const total = picked.length;

  return (
    <form
      action={(fd) => {
        setPicked([]);
        submit(fd);
        if (input.current) input.current.value = "";
      }}
      className="flex flex-col gap-3"
    >
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-bone/25 bg-basement px-6 py-8 text-center transition-colors hover:border-haze">
        <span className="text-sm text-haze font-medium">
          Choose photographs
        </span>
        <span className="text-sm leading-relaxed text-bone-dim">
          JPEG, PNG or WebP · several at once · up to about 12MB a go
        </span>
        <input
          ref={input}
          type="file"
          name="photos"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          onChange={(e) =>
            setPicked(Array.from(e.target.files ?? []).map((f) => f.name))
          }
        />
      </label>

      {total > 0 && (
        <p className="text-sm text-bone font-medium">
          {total} {total === 1 ? "photograph" : "photographs"} ready
          <span className="ml-2 text-bone-dim">{picked.slice(0, 3).join(", ")}
            {total > 3 ? ` +${total - 3} more` : ""}
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={pending || total === 0}
          className="min-h-11 rounded-full bg-haze px-6 text-sm font-semibold text-basement transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {pending ? "Uploading…" : "Add to the pool"}
        </button>

        {result && (
          <p
            className={`text-sm font-medium ${
              result.ok ? "text-acid" : "text-gold"
            }`}
          >
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}
