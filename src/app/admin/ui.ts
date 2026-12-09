/**
 * The admin's one set of looks, as class strings.
 *
 * Every admin screen draws its buttons, pills, rows and headings from here so
 * the same thing looks the same everywhere. Written for a bar manager on a
 * phone: sentence case, nothing a manager must read under 14px, every tap
 * target at least 44px, one bright button per section.
 *
 * Plain strings (no hooks, no JSX) so server and client components can both
 * import them.
 */

const BTN_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-[0.9375rem] font-semibold leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-50";

/** The one button per section that does the job. */
export const BTN_PRIMARY = `${BTN_BASE} bg-haze text-basement hover:opacity-90`;
/** Any other button. */
export const BTN_PLAIN = `${BTN_BASE} border border-bone/25 text-bone hover:border-bone`;
/** A button that removes, undoes or stops something. Never next to the primary one. */
export const BTN_DANGER = `${BTN_BASE} border border-gold/40 text-gold hover:border-gold hover:bg-gold/10`;
/** A secondary action that shouldn't compete: reads as text, still 44px to tap. */
export const BTN_QUIET =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-[0.9375rem] font-medium text-bone-dim underline-offset-4 transition-colors hover:text-bone hover:underline disabled:opacity-50";

/** A section heading inside a page: sentence case, readable. */
export const H2 =
  "text-[1.0625rem] font-bold normal-case leading-snug tracking-normal text-bone [font-family:var(--font-body)] [font-stretch:100%]";

/** Small heading inside a section (a group of rows, a form part). */
export const H3 =
  "text-[0.9375rem] font-semibold normal-case leading-snug tracking-normal text-bone [font-family:var(--font-body)] [font-stretch:100%]";

/** Helper text: 14px, dim. Use sparingly. */
export const HINT = "text-sm leading-snug text-bone-dim";

/** A field label, above its input. */
export const LABEL = "text-sm font-semibold text-bone";

/** A text input / select / textarea. */
export const INPUT =
  "min-h-11 w-full rounded-lg border border-bone/20 bg-basement px-3 py-2 text-base text-bone placeholder:text-bone-dim/70 focus:border-haze focus:outline-none";

/** The raised surface every section sits on. */
export const SURFACE = "rounded-xl border border-bone/12 bg-panel";

/** A list row: one line where possible, action on the right. */
export const ROW = "flex min-h-14 items-center gap-3 px-4 py-2.5 sm:px-5";

/** The tappable heading line of a folding row (a <summary>). */
export const FOLD_SUMMARY =
  "flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-bone/[0.03] sm:px-5 [&::-webkit-details-marker]:hidden";

/** Rows stacked in a section, divided by hairlines. */
export const ROWS = "divide-y divide-bone/10";

export type PillTone = "acid" | "gold" | "haze" | "sky" | "dim";

const PILL_TONES: Record<PillTone, string> = {
  acid: "border-acid/40 bg-acid/[0.08] text-acid",
  gold: "border-gold/40 bg-gold/[0.08] text-gold",
  haze: "border-haze/40 bg-haze/[0.08] text-haze",
  sky: "border-reflection/40 bg-reflection/[0.08] text-reflection",
  dim: "border-bone/20 text-bone-dim",
};

/** A status pill. */
export function pill(tone: PillTone = "dim"): string {
  return `inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-sm font-medium leading-5 ${PILL_TONES[tone]}`;
}
