"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * A competitor's media kit: the private link to hand them.
 *
 * The one-tap graphic is the "Post ↓" button on the DJ's row, so it isn't
 * repeated here; every other design is made on the Posts page.
 */
export function KitLink({ token, djName }: { token: string; djName?: string }) {
  const [copied, setCopied] = useState(false);
  // This venue's own address: the page it's on.
  const url = `${typeof window === "undefined" ? "" : window.location.origin}/kit/${token}`;

  return (
    <div className="mt-6 flex flex-col gap-4 rounded-lg border border-gold/30 bg-gold/[0.05] px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 basis-56">
          <span className="block text-sm text-gold font-medium">
            Their media kit, private link
          </span>
          <span className="mt-1 block break-all font-mono text-sm text-bone-dim">
            {url}
          </span>
        </span>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard?.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          }}
          className="inline-flex min-h-11 items-center rounded-full border border-gold/45 px-4 text-sm text-gold transition-colors hover:bg-gold hover:text-basement font-medium"
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>

      <div className="border-t border-gold/20 pt-3">
        <Link
          href="/admin/posts"
          className="inline-flex min-h-11 items-center rounded-full border border-haze/45 bg-haze/[0.07] px-4 text-sm font-semibold text-haze transition-colors hover:bg-haze hover:text-basement"
        >
          Make a post{djName ? ` for ${djName}` : ""} →
        </Link>
      </div>
    </div>
  );
}
