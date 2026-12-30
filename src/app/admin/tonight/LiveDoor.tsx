"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Keeps Run the battles in step with the Door sheet: every few seconds it
 * asks the server for fresh numbers, so door tickets counted on another
 * phone or iPad show up in the judges' cards on their own. Typed scores are
 * kept (they live in each card), and it pauses while the tab is hidden.
 */
export function LiveDoor({ tickets, every = 8000, compact = false }: { tickets: number; every?: number; compact?: boolean }) {
  const router = useRouter();
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      setAt(Date.now());
    };
    const t = window.setInterval(tick, every);
    return () => window.clearInterval(t);
  }, [router, every]);
  // Compact: just the pulsing "Live" tag, for the door tickets tile.
  if (compact)
    return (
      <span
        title={at ? `Updates by itself. Checked ${new Date(at).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit", second: "2-digit" })}` : "Updates by itself"}
        className="inline-flex items-center gap-1.5 text-xs font-semibold normal-case tracking-normal text-acid"
      >
        <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-acid" />
        Live
      </span>
    );
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-bone-dim">
      <span className="inline-flex items-center gap-1.5 font-semibold text-acid">
        <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-acid" />
        Door tickets live
      </span>
      <span>
        {tickets} ticket{tickets === 1 ? "" : "s"} so far tonight · updates by itself
        {at ? ` · checked ${new Date(at).toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit", second: "2-digit" })}` : ""}
      </span>
    </p>
  );
}
