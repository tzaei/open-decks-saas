/**
 * The finished rounds, folded away.
 *
 * The two Challenger nights were the whole page while they were the live thing.
 * They are decided now, and forty names with final scores sat above the round
 * people are actually coming to watch, so somebody arriving for the knockouts
 * scrolled past two settled boards to reach it.
 *
 * Folded rather than deleted. Those scores are how the bracket was seeded, and
 * the first question anybody asks about a seeding is what it was built from, so
 * the answer stays one click away on the same page rather than gone.
 *
 * A `details` element rather than a toggle in React: it opens without
 * JavaScript, it is keyboard operable and announced correctly for free, and a
 * link into a heading inside it still works.
 */
export function PastRounds({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="past-rounds relative mx-auto w-full max-w-4xl px-5 py-10 sm:py-12">
      {/* The gradient is the border. The panel inside has to be opaque, or the
          lights show through the whole card instead of ringing it. */}
      <div className="rainbow-edge overflow-hidden rounded-xl">
        <details className="group block overflow-hidden rounded-[11px] bg-[#0f0f14]">
          <summary className="flex cursor-pointer list-none items-center gap-4 px-5 py-4 transition-colors hover:bg-smoke/70">
            <span
              aria-hidden="true"
              className="font-mono text-[0.9rem] leading-none text-bone-dim transition-transform group-open:rotate-90"
            >
              &rsaquo;
            </span>

            <span className="min-w-0 flex-1">
              <span className="block font-mono text-[0.68rem] font-bold uppercase tracking-[0.18em] text-bone">
                {title}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-bone-dim">
                {hint}
              </span>
            </span>

            <span className="shrink-0 rounded-full border border-bone/20 px-3 py-1 font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim group-open:hidden">
              Open
            </span>
            <span className="hidden shrink-0 rounded-full border border-bone/20 px-3 py-1 font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim group-open:inline-block">
              Close
            </span>
          </summary>

          <div className="border-t border-smoke-2">{children}</div>
        </details>
      </div>
    </section>
  );
}
