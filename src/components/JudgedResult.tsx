import { judgedWords, type NightResult } from "@/lib/nights";

/**
 * Where a vote button would be on a judged night: no voting after the draw
 * nights, so it says "Judged night", or the DJ's result, Through or Out, once
 * the night's results are published. Same neon pill as the vote button's
 * states.
 */
export function JudgedResult({ result }: { result: NightResult | null }) {
  const tone =
    result === "through"
      ? "border-acid/60 bg-acid/10 text-acid"
      : result === "out"
        ? "border-bone/15 text-bone-dim"
        : "border-haze/40 text-[#ffd9ee]";
  return (
    <p
      className={`flex min-h-12 items-center justify-center rounded-full border px-3 text-center font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] ${tone}`}
    >
      {judgedWords(result)}
    </p>
  );
}
