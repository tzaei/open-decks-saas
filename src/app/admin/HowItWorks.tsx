/**
 * "How this works": a short numbered list at the top of a screen used in a
 * loud, dark room by someone who may never have opened it before. Plain
 * words, two to four steps, always visible (no fold, no hover).
 */
export function HowItWorks({ steps, note }: { steps: React.ReactNode[]; note?: React.ReactNode }) {
  return (
    <section aria-label="How this works" className="rounded-xl border border-acid/35 bg-acid/[0.06] px-4 py-3">
      <h2 className="text-base font-bold text-bone">How this works</h2>
      <ol className="mt-2 flex flex-col gap-1.5">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-2.5 text-base leading-snug text-bone">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-acid text-sm font-bold text-basement"
            >
              {i + 1}
            </span>
            <span>
              <span className="sr-only">{i + 1}. </span>
              {s}
            </span>
          </li>
        ))}
      </ol>
      {note && <p className="mt-2 text-[0.9375rem] font-semibold leading-snug text-acid">{note}</p>}
    </section>
  );
}
