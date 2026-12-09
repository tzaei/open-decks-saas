"use client";

import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: "auto" | "light" | "dark";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
  }
}

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * Cloudflare Turnstile, rendered only when a site key exists.
 *
 * Loaded explicitly rather than via auto-render so the widget can live inside a
 * dialog that mounts and unmounts. The script is injected once and reused; the
 * widget is created per mount and torn down on close, which is what keeps a
 * second vote attempt from landing on a stale, already-spent token.
 *
 * With no site key configured this renders nothing and the vote route skips
 * verification — that's what makes local development and preview deploys
 * usable without a Cloudflare account.
 */
export function Turnstile({
  siteKey,
  onToken,
  resetKey = 0,
}: {
  siteKey?: string;
  onToken: (token: string | null) => void;
  /**
   * Bump this to demand a fresh challenge.
   *
   * A Turnstile token is single-use. Once a submission has been refused, that
   * token is spent, and the widget will happily hand back the same dead string
   * on every retry — so a voter who fails once fails identically forever, and
   * the error tells them to reload the page because reloading is genuinely the
   * only thing that used to help. Resetting on failure is what makes "try
   * again" mean anything.
   */
  resetKey?: number;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!resetKey || !widgetId.current || !window.turnstile) return;
    window.turnstile.reset(widgetId.current);
    setFailed(false);
    onToken(null);
    // Only when asked. Including onToken would reset on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (!siteKey || !holder.current) return;

    let canceled = false;

    const render = () => {
      if (canceled || !holder.current || !window.turnstile) return;
      widgetId.current = window.turnstile.render(holder.current, {
        sitekey: siteKey,
        theme: "dark",
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(null),
        "error-callback": () => {
          setFailed(true);
          onToken(null);
        },
      });
    };

    if (window.turnstile) {
      render();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${SCRIPT_SRC}"]`,
      );
      if (existing) {
        existing.addEventListener("load", render, { once: true });
      } else {
        const script = document.createElement("script");
        script.src = SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        script.addEventListener("load", render, { once: true });
        script.addEventListener("error", () => setFailed(true), { once: true });
        document.head.appendChild(script);
      }
    }

    return () => {
      canceled = true;
      if (widgetId.current && window.turnstile) {
        window.turnstile.remove(widgetId.current);
        widgetId.current = null;
      }
    };
  }, [siteKey, onToken]);

  if (!siteKey) return null;

  return (
    <div className="mt-4">
      <div ref={holder} />
      {failed && (
        <p className="mt-2 text-xs leading-relaxed text-bone-dim">
          The spam check didn&apos;t load. You can still send your code, we&apos;ll
          check it another way.
        </p>
      )}
    </div>
  );
}
