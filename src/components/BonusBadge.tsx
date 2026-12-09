
/**
 * The bonus, wherever it is being announced.
 *
 * One component for the board row and the profile so the amount and the
 * wording can only ever be stated once. `settled` is the whole difference
 * between the two things this can say: while any clock in the week is still
 * running it is "in line for", because naming a winner on Friday and taking it
 * back on Sunday is worse than saying nothing.
 *
 * The amount and the label come from the week rather than from a constant. The
 * old version hard-coded $250 and "Week one bonus", which made every week's
 * bonus week one's and made "no bonus this week" a deploy.
 */
export function BonusBadge({
  amount,
  label,
  settled,
  size = "md",
}: {
  /** Whole dollars, from the week's `bonus_amount_cents`. */
  amount: number;
  label: string;
  settled: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const scale = {
    sm: { pad: "px-2.5 py-1", gap: "gap-1.5", text: "text-[0.5rem]", amt: "text-[0.85rem]" },
    md: { pad: "px-4 py-2", gap: "gap-2.5", text: "text-[0.58rem]", amt: "text-[1.2rem]" },
    lg: { pad: "px-5 py-3", gap: "gap-3", text: "text-[0.64rem]", amt: "text-[1.9rem]" },
  }[size];

  return (
    <span
      className={`bonus-gold inline-flex items-center rounded-full border border-gold/55 font-mono uppercase tracking-[0.16em] text-gold ${scale.pad} ${scale.gap} ${scale.text}`}
    >
      <span
        className={`font-display font-extrabold leading-none text-gold ${scale.amt}`}
        style={{ textShadow: "0 0 14px rgba(231,184,87,0.5)" }}
      >
        ${amount}
      </span>
      {/* The week's own name for it, not "the week one bonus" — that phrase
          was correct exactly once. */}
      <span className="whitespace-nowrap">
        {settled ? `won the ${label}` : `in line for the ${label}`}
      </span>
    </span>
  );
}

/** The banner above the board — the reason to vote, before the rules. */
export function BonusBanner({
  amount,
  label,
  weekLabel,
  settled,
  winner,
}: {
  amount: number;
  label: string;
  /** "Week 2", so the banner names the week rather than assuming week one. */
  weekLabel: string;
  settled: boolean;
  winner?: string | null;
}) {
  return (
    <div className="bonus-gold mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-gold/40 border-l-2 border-l-gold px-5 py-4">
      <div className="relative z-10">
        <p className="label-mono text-gold opacity-90">{label}</p>
        <p
          className="font-display text-[2.4rem] font-extrabold leading-none text-gold"
          style={{ textShadow: "0 0 20px rgba(231,184,87,0.45)" }}
        >
          ${amount}
        </p>
      </div>
      {/* No prose cap. Inside a full-width bordered banner a 65-character
          measure leaves a visible hole to the right of every line, which reads
          as text failing to load rather than as considered line length. The
          box itself is the measure here. */}
      <p className="relative z-10 flex-1 text-[0.95rem] leading-relaxed text-bone">
        {settled && winner ? (
          <>
            <strong className="font-bold text-gold">{winner}</strong> finished on top of{" "}
            {weekLabel} and takes the extra{" "}
            <strong className="font-bold text-gold">${amount}</strong>.
          </>
        ) : (
          <>
            Whoever is on top of {weekLabel} when the clock stops takes an extra{" "}
            <strong className="font-bold text-gold">${amount}</strong>{" "}, on top of everything else they&apos;re playing for.
          </>
        )}
      </p>
    </div>
  );
}
