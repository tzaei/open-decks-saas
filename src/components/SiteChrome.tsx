import Link from "next/link";

import { signupsOpen } from "@/lib/signups-state";
import { ContactFab } from "./ContactFab";
import { MobileNav } from "./MobileNav";
import { WarehouseMark } from "./Wordmarks";
import { brandValues } from "@/lib/brand";
import { venueBrand } from "@/lib/brand-server";
import { OpenDecksWordmark } from "./Wordmarks";

const NAV = [
  // First, because entering closes and voting doesn't.
  { href: "/signup", label: "Enter" },
  { href: "/#vote", label: "Lineup" },
  { href: "/shows", label: "Calendar" },
  { href: "/rules", label: "Rules" },
  { href: "/faq", label: "FAQ" },
  { href: "/past-seasons", label: "Past seasons" },
];

/** Header for interior pages. The home page leads with the hero instead. */
export async function SiteHeader() {
  // "Enter" only while the hat is open: after the season's draw it would
  // lead to a closed form.
  const nav = (await signupsOpen()) ? NAV : NAV.filter((item) => item.href !== "/signup");
  return (
    <header className="relative border-b border-smoke-2">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Link href="/" className="text-[0.95rem]">
          <OpenDecksWordmark className="text-[1.5rem]" glow={false} />
          <span className="sr-only">OPEN DECKS home</span>
        </Link>
        <nav aria-label="Main" className="hidden sm:block">
          <ul className="flex items-center gap-4 sm:gap-5">
            {nav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="-mx-1 inline-flex min-h-11 items-center px-1 font-mono text-[0.7rem] uppercase tracking-[0.18em] text-bone-dim transition-colors hover:text-gold"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <MobileNav items={nav} />
      </div>
    </header>
  );
}

export async function SiteFooter() {
  const nav = (await signupsOpen()) ? NAV : NAV.filter((item) => item.href !== "/signup");
  // The venue's own name and address (brand.ts). No venue here: no line.
  const venueAddress = await venueBrand()
    .then((b) => brandValues(b).address)
    .catch(() => "");
  return (
    <>
      <ContactFab />
      {/* One calm column: the venue, the links, one quiet line. Extra room at
          the bottom on phones so the floating Contact button covers nothing. */}
      <footer className="border-t border-smoke-2 pb-28 pt-12 sm:pb-12">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center gap-7 px-5 text-center">
          <Link href="/" aria-label="OPEN DECKS home" className="inline-block w-[150px] opacity-90 transition-opacity hover:opacity-100">
            <WarehouseMark />
          </Link>

          <nav aria-label="Footer">
            <ul className="flex flex-wrap justify-center gap-x-6 gap-y-1">
              {[...nav, { href: "/contact", label: "Contact" }].map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-11 items-center text-[0.8rem] font-semibold uppercase tracking-[0.14em] text-bone-dim transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex w-full flex-col items-center gap-2 border-t border-smoke-2/60 pt-6 text-[0.75rem] text-bone-dim sm:flex-row sm:justify-between">
            <p>{venueAddress}</p>
            <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
              {/* The maker's mark: the whole site, design, code and voting. */}
              <span>
                Site by{" "}
                <a
                  href="https://tzaei.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="credit-shimmer font-bold"
                >
                  Tzaei Designs ↗
                </a>
              </span>
              <Link href="/admin" className="inline-flex min-h-11 items-center underline-offset-4 transition-colors hover:text-white hover:underline">
                Staff sign-in
              </Link>
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}
