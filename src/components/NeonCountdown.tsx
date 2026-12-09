"use client";

import { useEffect, useState } from "react";

/**
 * "VOTING OPENS IN 1D 14H 22M", ticking.
 *
 * Starts from the server's time so the first paint is right, then counts down
 * on the visitor's clock. When the moment passes it says so and asks for a
 * refresh, which brings the board's Vote buttons live.
 */
export function NeonCountdown({
  target,
  serverNow,
  label,
  doneLabel,
}: {
  target: string;
  serverNow: number;
  label: string;
  doneLabel: string;
}) {
  const end = Date.parse(target);
  const [left, setLeft] = useState(end - serverNow);

  useEffect(() => {
    const offset = serverNow - Date.now();
    const tick = () => setLeft(end - (Date.now() + offset));
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [end, serverNow]);

  if (left <= 0) {
    return (
      <p className="neon-pink font-neon text-[clamp(1.4rem,4.5vw,2rem)] leading-none tracking-[0.04em]">{doneLabel}</p>
    );
  }

  const s = Math.floor(left / 1000);
  const parts = [
    { v: Math.floor(s / 86400), u: "D" },
    { v: Math.floor((s % 86400) / 3600), u: "H" },
    { v: Math.floor((s % 3600) / 60), u: "M" },
    { v: s % 60, u: "S" },
  ];
  const shown = parts[0]!.v > 0 ? parts : parts.slice(1);

  return (
    <div className="flex flex-col items-center gap-2">
      <p className="label-mono text-bone">{label}</p>
      <p
        className="neon-pink flex items-baseline gap-3 font-neon text-[clamp(2rem,7vw,3.25rem)] leading-none tracking-[0.04em] tabular-nums"
        aria-live="off"
      >
        {shown.map((p) => (
          <span key={p.u}>
            {String(p.v).padStart(2, "0")}
            <span className="text-[0.45em] tracking-[0.1em]">{p.u}</span>
          </span>
        ))}
      </p>
    </div>
  );
}
