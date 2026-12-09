"use client";

import { useMemo, useState } from "react";

import {
  POST_SIZES,
  POST_TEMPLATES,
  type PostSize,
  type PostTemplate,
} from "@/lib/post-templates";

type Option = { id: string; label: string };

/**
 * The Instagram studio.
 *
 * Pick a post and a size, see it, download it. Everything is rendered by the
 * server, so the names and photos on a post are the ones on the site, and the
 * design itself isn't editable here, which is the point: the panel chooses
 * what a post is about, never how it looks.
 *
 * Season 2's posts are evergreen: no dates, times or voting states, so there
 * is nothing to keep fresh and no wrong day to post one. They are stills; the
 * Season 1 animated cut was built from the old record artwork.
 */
export function PostStudio({ djs, season }: { djs: Option[]; season: number }) {
  const [template, setTemplate] = useState<PostTemplate>("dj");
  const [size, setSize] = useState<PostSize>("feed");
  const [subject, setSubject] = useState(djs[0]?.id ?? "");

  const needs = POST_TEMPLATES[template].needs;
  const chosen =
    needs === "dj" ? (djs.some((o) => o.id === subject) ? subject : (djs[0]?.id ?? "")) : "";
  // A DJ post with nobody to put on it: say so instead of drawing a blank.
  const empty = needs === "dj" && djs.length === 0;

  const query = useMemo(() => {
    const params = new URLSearchParams({ template, size });
    if (chosen) params.set("subject", chosen);
    return params.toString();
  }, [template, size, chosen]);

  const still = `/api/admin/post-image?${query}`;
  const djName = djs.find((d) => d.id === chosen)?.label;
  const fileName = `open-decks-s${season}-${template === "dj" && djName ? slugify(djName) : POST_TEMPLATES[template].label.toLowerCase().replace(/\s+/g, "-")}-${size}.png`;

  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[320px_1fr]">
      <div className="flex flex-col gap-6">
        <label className="flex flex-col gap-2">
          <span className="text-sm text-bone-dim font-medium">
            Post
          </span>
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value as PostTemplate)}
            className="min-h-11 rounded-lg border border-bone/15 bg-basement px-4 text-sm text-bone outline-none focus:border-haze"
          >
            {Object.entries(POST_TEMPLATES).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
          <span className="text-sm leading-relaxed text-bone-dim">
            {POST_TEMPLATES[template].description}
          </span>
        </label>

        {needs === "dj" && djs.length > 0 && (
          <label className="flex flex-col gap-2">
            <span className="text-sm text-bone-dim font-medium">
              Which DJ
            </span>
            <select
              value={chosen}
              onChange={(e) => setSubject(e.target.value)}
              className="min-h-11 rounded-lg border border-bone/15 bg-basement px-4 text-sm text-bone outline-none focus:border-haze"
            >
              {djs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-bone-dim font-medium">
            Size
          </legend>
          <div className="mt-1 flex flex-col gap-2">
            {Object.entries(POST_SIZES).map(([key, meta]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSize(key as PostSize)}
                aria-pressed={size === key}
                className={`min-h-11 rounded-full px-4 text-sm transition-colors ${
                  size === key
                    ? "bg-haze font-semibold text-basement"
                    : "border border-bone/20 text-bone-dim hover:text-bone"
                }`}
              >
                {meta.label}
              </button>
            ))}
          </div>
        </fieldset>

        {!empty && (
          <a
            href={still}
            download={fileName}
            className="flex min-h-12 items-center justify-center rounded-full bg-haze px-6 text-sm font-semibold text-basement"
          >
            Download PNG
          </a>
        )}

        <p className="text-sm leading-relaxed text-bone-dim">
          Names and photos are read when the image is made, so a post always
          matches the site. Nothing on these dates, so any of them can go up on
          any day.
        </p>
      </div>

      <div className="flex items-start justify-center">
        {empty ? (
          <div className="flex w-full max-w-[440px] flex-col items-center gap-3 rounded-xl border border-dashed border-bone/20 px-6 py-16 text-center">
            <p className="text-sm text-haze font-medium">
              No Season {season} DJs yet
            </p>
            <p className="max-w-[36ch] text-sm leading-relaxed text-bone-dim">
              DJ posts appear here once the first names come out of the draw
              and are made active. Until then, the other posts are ready to go.
            </p>
            <button
              type="button"
              onClick={() => setTemplate("prize")}
              className="mt-2 min-h-11 rounded-full border border-bone/20 px-5 text-sm text-bone hover:border-haze font-medium"
            >
              Show the Grand prize post
            </button>
          </div>
        ) : (
          /* key forces a reload when the query changes, so the preview can't
             show a stale render from the browser cache. Plain <img> on purpose:
             an admin-only dynamic route has nothing to optimise. */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={still}
            src={still}
            alt="Post preview"
            className={`h-auto w-full self-start rounded-xl border border-bone/20 ${
              size === "story" ? "max-w-[300px]" : "max-w-[440px]"
            }`}
          />
        )}
      </div>
    </div>
  );
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "dj";
}
