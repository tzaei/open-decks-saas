import Link from "next/link";

type Section = { name: string; total: number; edited: number; /** What the pill says, when it isn't the name. */ label?: string };

/**
 * One section at a time, instead of every word on the site at once.
 *
 * The page was a single column of eighty-nine fields under seven headings,
 * thirty-seven of them beneath "How it works". Finding the line you wanted
 * meant scrolling and reading labels, and the save button at the bottom sat
 * behind all of it. Splitting by section means the page you open is the size
 * of the job you came to do.
 *
 * This season's sections come first. The previous season's (its front page
 * and rules, still live at /season-one) sit in a fold of their own, so
 * nothing from the archive is the first thing anyone edits.
 *
 * Selection lives in the URL rather than in state, so a section can be linked
 * to, reloaded, and reached with the back button.
 */
export function SectionRail({
  sections,
  archive = [],
  archiveLabel = "Archive",
  active,
  hrefFor,
}: {
  sections: Section[];
  archive?: Section[];
  archiveLabel?: string;
  active: string;
  hrefFor: (name: string) => string;
}) {
  const inArchive = archive.some((s) => s.name === active);
  const archiveEdited = archive.reduce((n, s) => n + s.edited, 0);
  return (
    <nav aria-label="Sections" className="flex flex-col gap-2 border-b border-bone/10 pb-3">
      <Pills sections={sections} active={active} hrefFor={hrefFor} />
      {archive.length > 0 && (
        <details open={inArchive} className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-bone-dim hover:text-bone font-medium">
            <span aria-hidden="true" className="group-open:rotate-90">›</span>
            {archiveLabel}
            {archiveEdited > 0 && (
              <span className="rounded-full bg-haze/15 px-1.5 py-0.5 text-sm text-haze">{archiveEdited} changed</span>
            )}
          </summary>
          <p className="mb-3 text-sm leading-relaxed text-bone-dim">
            Season 1&rsquo;s front page and rules, still online at /season-one. Nothing here changes this
            season&rsquo;s pages.
          </p>
          <Pills sections={archive} active={active} hrefFor={hrefFor} />
        </details>
      )}
    </nav>
  );
}

function Pills({
  sections,
  active,
  hrefFor,
}: {
  sections: Section[];
  active: string;
  hrefFor: (name: string) => string;
}) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {sections.map((section) => {
        const on = section.name === active;
        return (
          <li key={section.name}>
            <Link
              href={hrefFor(section.name)}
              aria-current={on ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-[0.9375rem] transition-colors ${
                on
                  ? "border-haze bg-haze font-semibold text-basement"
                  : "border-bone/20 text-bone-dim hover:border-bone hover:text-bone"
              }`}
            >
              {section.label ?? section.name}
              {/* Only where something has been changed from the original,
                  so the rail doubles as a record of what has been touched.
                  In words: a bare number next to a name read as a puzzle. */}
              {section.edited > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-sm ${
                    on ? "bg-basement/25" : "bg-haze/15 text-haze"
                  }`}
                >
                  {section.edited} changed
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
