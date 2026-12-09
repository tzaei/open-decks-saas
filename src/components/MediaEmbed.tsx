"use client";

import { useState } from "react";
import type { DjMedia } from "@/lib/types";

/**
 * Embed facades. Nothing loads a third-party player until someone asks for it:
 * a YouTube iframe is roughly a megabyte of script before anyone presses play,
 * and this page is read on venue wifi.
 *
 * Until then it is a button — real semantics, keyboard reachable, and it says
 * what will happen when pressed.
 */
export function MediaEmbed({ item }: { item: DjMedia }) {
  const [loaded, setLoaded] = useState(false);
  const embed = embedUrl(item);

  if (!embed) {
    return (
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className="flex items-center justify-between rounded-xl border border-smoke-2 bg-smoke px-5 py-4 transition-colors hover:border-haze/40"
      >
        <span className="text-bone">{item.title ?? providerLabel(item.kind)}</span>
        <span className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-bone-dim">
          {providerLabel(item.kind)} ↗
        </span>
      </a>
    );
  }

  if (!loaded) {
    return (
      <button
        type="button"
        onClick={() => setLoaded(true)}
        className="group relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border border-smoke-2 bg-[radial-gradient(120%_100%_at_50%_0%,#22222a_0%,#0b0b0e_70%)] transition-colors hover:border-haze/40"
      >
        <span className="flex flex-col items-center gap-3">
          <span className="ring-haze flex h-14 w-14 items-center justify-center rounded-full bg-haze text-basement transition-transform group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true">
              <path d="M8 5v14l11-7z" fill="currentColor" />
            </svg>
          </span>
          <span className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-bone-dim">
            Play · {providerLabel(item.kind)}
          </span>
        </span>
        <span className="sr-only">
          Load and play {item.title ?? providerLabel(item.kind)} from{" "}
          {providerLabel(item.kind)}
        </span>
        {item.title && (
          <span className="absolute inset-x-0 bottom-0 bg-basement/80 px-4 py-3 text-left text-sm text-bone">
            {item.title}
          </span>
        )}
      </button>
    );
  }

  return (
    <iframe
      src={embed}
      title={item.title ?? providerLabel(item.kind)}
      loading="lazy"
      allow="autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
      className="aspect-video w-full rounded-xl border border-smoke-2"
    />
  );
}

function providerLabel(kind: DjMedia["kind"]): string {
  switch (kind) {
    case "youtube":
      return "YouTube";
    case "twitch_vod":
      return "Twitch";
    case "soundcloud":
      return "SoundCloud";
    case "spotify":
      return "Spotify";
    case "mix":
      return "Mix";
    default:
      return "Link";
  }
}

/** Resolves a stored URL to its embeddable form, with autoplay once clicked. */
function embedUrl(item: DjMedia): string | null {
  switch (item.kind) {
    case "youtube": {
      const id = item.provider_id ?? youtubeId(item.url);
      return id ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1` : null;
    }
    case "twitch_vod": {
      const id = item.provider_id ?? item.url.match(/videos\/(\d+)/)?.[1];
      if (!id) return null;
      const parent =
        typeof window === "undefined" ? "localhost" : window.location.hostname;
      return `https://player.twitch.tv/?video=${id}&parent=${parent}&autoplay=true`;
    }
    case "soundcloud":
      return `https://w.soundcloud.com/player/?url=${encodeURIComponent(item.url)}&auto_play=true&color=%23ff3eb5`;
    case "spotify": {
      const path = item.url.match(/spotify\.com\/(.+)$/)?.[1];
      return path ? `https://open.spotify.com/embed/${path}` : null;
    }
    default:
      return null;
  }
}

function youtubeId(url: string): string | null {
  return (
    url.match(/[?&]v=([\w-]{11})/)?.[1] ??
    url.match(/youtu\.be\/([\w-]{11})/)?.[1] ??
    null
  );
}
