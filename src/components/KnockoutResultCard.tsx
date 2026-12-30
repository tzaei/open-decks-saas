import type { KnockoutResult, ScoreRow } from "@/lib/s2-challengers";

/** "55", "27.5": never float noise. */
const pts = (n: number) => String(Math.round(n * 100) / 100);

/**
 * A DJ's published Knockout result, on their profile (page and pop-up): the
 * night, a badge saying where it left them, then a scoreboard with each DJ's
 * points side by side, the winner lit up. Only ever built from a published
 * battle (knockoutResult). With no judges' totals entered, the outcome in
 * words instead of the scoreboard.
 */
export function KnockoutResultCard({ result, compact = false }: { result: KnockoutResult; compact?: boolean }) {
  const up = result.through || result.saved;
  const badge = result.through
    ? "Through to the Quarter Finals"
    : result.saved
      ? "Saved by the judges · through to the Quarter Finals"
      : "Out in the Knockouts";
  const rows = result.rows;

  return (
    <div
      className={`mx-auto w-full max-w-md rounded-2xl border bg-black/55 text-center ${compact ? "px-3.5 py-4" : "px-5 py-6"} ${
        up ? "border-haze/50 shadow-[0_0_30px_-10px_var(--color-haze)]" : "border-bone/20"
      }`}
    >
      <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.16em] text-bone-dim">{result.header}</p>
      <p
        className={`mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-[0.66rem] font-bold uppercase leading-snug tracking-[0.08em] ${
          up ? "bg-haze/20 text-white ring-1 ring-haze/70 shadow-[0_0_18px_-6px_var(--color-haze)]" : "bg-bone/10 text-bone ring-1 ring-bone/25"
        }`}
      >
        {up && <span aria-hidden="true">✓</span>}
        {badge}
      </p>

      {rows.length > 0 ? (
        <>
          <ol
            className={`mt-5 grid items-stretch gap-2 ${rows.length === 3 ? "grid-cols-3" : "grid-cols-[1fr_auto_1fr]"}`}
            aria-label="Points"
          >
            {rows.map((r, i) => (
              <Fragment key={r.name} vs={rows.length === 2 && i === 1}>
                <Tile row={r} compact={compact} three={rows.length === 3} />
              </Fragment>
            ))}
          </ol>
          <p className="mt-4 text-xs text-bone-dim">Points = the judges&apos; total + 2 for every door ticket.</p>
        </>
      ) : (
        <p className={`mt-3 font-semibold leading-snug text-bone ${compact ? "text-[1rem]" : "text-[1.1rem]"}`}>{result.outcome}</p>
      )}
    </div>
  );
}

/** A tile, with "vs" before the second of two. */
function Fragment({ vs, children }: { vs: boolean; children: React.ReactNode }) {
  return (
    <>
      {vs && (
        <li aria-hidden="true" className="flex items-center font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-bone-dim">
          vs
        </li>
      )}
      {children}
    </>
  );
}

/** One DJ: name, big points, and where the points came from. */
function Tile({ row, compact, three }: { row: ScoreRow; compact: boolean; three: boolean }) {
  return (
    <li
      className={`flex min-w-0 flex-col items-center rounded-xl border px-2 ${compact ? "py-3" : "py-4"} ${
        row.won ? "border-haze/70 bg-haze/[0.12] shadow-[0_0_22px_-8px_var(--color-haze)]" : "border-bone/15 bg-bone/[0.03]"
      }`}
    >
      <span
        className={`h-5 font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] ${
          row.won ? "text-haze" : row.saved ? "text-gold" : "text-transparent"
        }`}
      >
        {row.won ? "Winner" : row.saved ? "Saved" : "·"}
      </span>
      <span
        className={`w-full break-words px-1 font-semibold leading-tight ${three ? "text-[0.82rem]" : compact ? "text-[0.95rem]" : "text-[1.05rem]"} ${
          row.won ? "text-white" : "text-bone"
        }`}
      >
        {row.name}
      </span>
      <span
        className={`mt-1 font-display font-extrabold leading-none tabular-nums ${
          three || compact ? "text-[2.4rem]" : "text-[3.25rem]"
        } ${row.won ? "text-white [text-shadow:0_0_14px_var(--color-haze)]" : "text-bone"}`}
      >
        {pts(row.total)}
      </span>
      <span className="font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] text-bone-dim">points</span>
      <span className="mt-auto pt-3 flex flex-col gap-0.5 text-[0.8rem] leading-snug text-bone-dim">
        <span>
          Judges <strong className="font-semibold text-bone">{pts(row.judges)}</strong>
        </span>
        <span>
          {row.tickets} {three ? "" : "door "}ticket{row.tickets === 1 ? "" : "s"}{" "}
          <strong className="font-semibold text-bone">+{pts(row.door)}</strong>
        </span>
      </span>
    </li>
  );
}
