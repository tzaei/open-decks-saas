import type { KnockoutResult } from "@/lib/s2-challengers";

/**
 * A DJ's published Knockout result, on their profile (page and pop-up):
 * the night, what happened in plain words, then everyone's points in words,
 * winner first. Only ever built from a published battle (knockoutResult).
 */
export function KnockoutResultCard({ result, compact = false }: { result: KnockoutResult; compact?: boolean }) {
  return (
    <div
      className={`mx-auto w-full max-w-md rounded-2xl border bg-black/45 text-center ${
        compact ? "px-4 py-3.5" : "px-5 py-5"
      } ${result.through || result.saved ? "border-haze/50 shadow-[0_0_26px_-10px_var(--color-haze)]" : "border-bone/20"}`}
    >
      <p className="font-mono text-[0.72rem] font-bold uppercase tracking-[0.14em] text-bone-dim">{result.header}</p>
      <p
        className={`mt-2 font-semibold leading-snug ${compact ? "text-[1.05rem]" : "text-[1.2rem]"} ${
          result.through ? "text-white [text-shadow:0_0_10px_var(--color-haze)]" : "text-bone"
        }`}
      >
        {result.outcome}
      </p>
      {result.scores.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5 border-t border-bone/10 pt-3 text-[0.98rem] leading-snug text-bone">
          {result.scores.map((line, i) => (
            <li key={line} className={i === 0 ? "font-semibold text-white" : ""}>
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
