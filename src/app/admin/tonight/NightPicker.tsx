import Link from "next/link";

/**
 * Which night to run: one big button per night, the open one lit up, so it's
 * plain which night the page is showing and how to switch. Each is a plain
 * link (?night=…), so the night lives in the URL and the back button works.
 *
 * A label reads "Wed Dec 2 · Knockout Night 1 · published": the day goes on
 * the small top line, the rest on the big one.
 */
export function NightPicker({
  nights,
  chosen,
}: {
  nights: { id: string; label: string }[];
  chosen: string;
}) {
  return (
    <nav aria-label="Which night?" className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold normal-case tracking-normal text-bone [font-family:var(--font-body)]">
        Which night?
      </h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {nights.map((n) => {
          const [day, ...rest] = n.label.split(" · ");
          const on = n.id === chosen;
          return (
            <li key={n.id} className="min-w-0">
              <Link
                href={`?night=${encodeURIComponent(n.id)}`}
                aria-current={on ? "page" : undefined}
                scroll={false}
                className={`flex min-h-16 flex-col justify-center rounded-xl border-2 px-3 py-2 transition-colors ${
                  on ? "border-haze bg-haze/15" : "border-bone/15 hover:border-bone/40 hover:bg-bone/[0.03]"
                }`}
              >
                <span className={`text-sm ${on ? "font-semibold text-haze" : "text-bone-dim"}`}>
                  {on ? `✓ ${day}` : day}
                </span>
                <span className="truncate text-[0.9375rem] font-bold text-bone">{rest[0] ?? day}</span>
                {rest.length > 1 && <span className="truncate text-xs text-bone-dim">{rest.slice(1).join(" · ")}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
