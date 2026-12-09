import { FOLD_SUMMARY, H2, HINT, ROW, SURFACE, pill, type PillTone } from "./ui";

/**
 * Shared furniture for the Control Room.
 *
 * A page opens the same way everywhere (a title, at most one short line), work
 * is grouped into raised sections, and lists use the same compact row. The
 * look is calm on purpose: sentence-case headings at a readable size, tight
 * spacing (gap-4 between sections, p-4 inside them on a phone), one bright
 * button per section. Class strings live in ./ui.
 */

export function PageHeader({
  eyebrow,
  title,
  intro,
  action,
}: {
  /** Only for context the title doesn't give (e.g. "Season 1 archive"). */
  eyebrow?: string;
  title: string;
  /** One short sentence, or nothing if the title says it. */
  intro?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          {eyebrow && <p className="text-sm font-semibold text-gold">{eyebrow}</p>}
          <h1 className="text-[clamp(1.75rem,6vw,2.4rem)] leading-none">{title}</h1>
        </div>
        {action}
      </div>
      {intro && <p className={`max-w-prose ${HINT} text-[0.9375rem]`}>{intro}</p>}
    </header>
  );
}

/**
 * A raised section. One job per section.
 *
 * `title` is a sentence-case heading; `aside` sits on its right (a count, a
 * small action). `padded={false}` for sections whose children are edge-to-edge
 * rows. `collapsible` starts closed, for occasional long forms.
 */
export function Panel({
  title,
  hint,
  aside,
  children,
  padded = true,
  collapsible = false,
  open = false,
  id,
}: {
  title?: React.ReactNode;
  hint?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  padded?: boolean;
  collapsible?: boolean;
  /** For a collapsible section: start open. */
  open?: boolean;
  id?: string;
}) {
  const head = (
    <div className="min-w-0 flex-1">
      {title && <h2 className={H2}>{title}</h2>}
      {hint && <p className={`mt-0.5 max-w-prose ${HINT}`}>{hint}</p>}
    </div>
  );

  if (collapsible) {
    return (
      <section id={id} className={`overflow-hidden ${SURFACE}`}>
        <details className="group" open={open || undefined}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
            {head}
            {aside}
            <span
              aria-hidden="true"
              className="shrink-0 text-xl leading-none text-bone-dim transition-transform group-open:rotate-90"
            >
              ›
            </span>
          </summary>
          <div className={padded ? "border-t border-bone/10 p-4 sm:p-5" : "border-t border-bone/10"}>{children}</div>
        </details>
      </section>
    );
  }

  const hasHead = Boolean(title || hint || aside);
  return (
    <section id={id} className={`overflow-hidden ${SURFACE}`}>
      {hasHead && (
        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3.5 sm:px-5 ${
            padded ? "" : "border-b border-bone/10 pb-3"
          }`}
        >
          {head}
          {aside}
        </div>
      )}
      {padded ? (
        <div className={`px-4 pb-4 sm:px-5 sm:pb-5 ${hasHead ? "pt-3" : "pt-4 sm:pt-5"}`}>{children}</div>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * A folding row inside a section: a heading line you tap to open. Put several
 * in one `<Panel padded={false}>` with `ROWS` dividers to collapse a page's
 * occasional tools into one tidy list.
 */
export function Fold({
  title,
  hint,
  children,
  open = false,
  id,
}: {
  title: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  open?: boolean;
  id?: string;
}) {
  return (
    <details id={id} className="group" open={open || undefined}>
      <summary className={FOLD_SUMMARY}>
        <span className="min-w-0 flex-1">
          <span className={`block ${H2}`}>{title}</span>
          {hint && <span className={`mt-0.5 block ${HINT}`}>{hint}</span>}
        </span>
        <span aria-hidden="true" className="shrink-0 text-xl leading-none text-bone-dim transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="border-t border-bone/10 p-4 sm:p-5">{children}</div>
    </details>
  );
}

/** Same thing, the name new code should reach for. */
export const Section = Panel;

/** A compact list row: main text on the left, action(s) on the right. */
export function Row({
  children,
  action,
  className = "",
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`${ROW} flex-wrap ${className}`}>
      {/* The action drops under the text when the two don't fit side by side. */}
      <div className="min-w-0 flex-1 basis-48">{children}</div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

/** A status pill. */
export function Pill({ tone = "dim", children }: { tone?: PillTone; children: React.ReactNode }) {
  return <span className={pill(tone)}>{children}</span>;
}

/** What a list says when it's empty: one plain line, optionally a next step. */
export function EmptyState({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
      <p className="text-[0.9375rem] text-bone-dim">{children}</p>
      {action}
    </div>
  );
}

/**
 * "More": secondary and rarely used actions, tucked away. A native
 * <details>, so it works without JavaScript and inside server components.
 */
export function More({
  label = "More",
  children,
  align = "right",
}: {
  label?: string;
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <details className="group/more relative">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-full border border-bone/20 px-4 text-[0.9375rem] font-medium text-bone-dim transition-colors hover:border-bone hover:text-bone [&::-webkit-details-marker]:hidden">
        {label}
        <span aria-hidden="true" className="text-base leading-none transition-transform group-open/more:rotate-90">
          ›
        </span>
      </summary>
      <div
        className={`absolute z-20 mt-1.5 flex min-w-56 flex-col gap-1 rounded-xl border border-bone/15 bg-panel-2 p-2 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.9)] ${
          align === "right" ? "right-0" : "left-0"
        }`}
      >
        {children}
      </div>
    </details>
  );
}

/** The page shell: one width, one rhythm. */
export function AdminPage({
  eyebrow,
  title,
  intro,
  action,
  children,
  width = "max-w-4xl",
}: {
  eyebrow?: string;
  title: string;
  intro?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  /** Leave unset; only very wide tables should override it. */
  width?: string;
}) {
  return (
    <main id="main" className={`mx-auto w-full ${width} flex-1 px-4 pb-10 pt-5 sm:px-5 lg:pt-8`}>
      <div className="flex flex-col gap-4 sm:gap-5">
        <PageHeader eyebrow={eyebrow} title={title} intro={intro} action={action} />
        {children}
      </div>
    </main>
  );
}
