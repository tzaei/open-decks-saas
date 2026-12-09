/**
 * The seam between sections: a thin line of light that drifts across the page.
 *
 * It does the job a big empty gap was doing badly — separating one idea from
 * the next — while staying in the brand's logic: neon as emission, moving
 * slowly enough to read as a light source rather than a loading bar.
 *
 * Full bleed on purpose. It spans the whole viewport rather than the content
 * column, so it stretches with the page at any width and never appears to stop
 * partway across. Pure CSS on a single element, so it costs nothing, and
 * `prefers-reduced-motion` freezes it into a static gradient rule.
 */
export function SectionDivider({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`relative h-px w-full overflow-hidden ${className}`}
    >
      <span className="divider-sweep absolute inset-0 opacity-70" />
    </div>
  );
}
