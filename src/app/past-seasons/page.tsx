import Link from "next/link";

import { FinalRemix } from "@/components/FinalRemix";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { finalRemix, quarterFinal } from "@/lib/later-rounds-data";

export const metadata = {
  title: "Past seasons",
  description: "Every finished season of OPEN DECKS at The Warehouse: the finalists, the winner, and the whole story of each season.",
};

/**
 * Past seasons, newest first, stacked: each one's Final Remix, its winner up
 * front, then a way into that season's full review. Season 1 is the first.
 */
export default async function PastSeasonsPage() {
  const [qf, final] = await Promise.all([quarterFinal().catch(() => null), finalRemix().catch(() => null)]);

  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <div className="s2 mx-auto flex w-full max-w-6xl flex-col items-center px-5 pb-6 pt-12 text-center sm:px-8 sm:pt-16">
          <p className="label-mono text-haze">OPEN DECKS · The Warehouse</p>
          <h1 className="neon-amber mt-3 font-neon text-[clamp(2.6rem,8vw,4.25rem)] font-normal leading-[0.95] tracking-[0.02em] [font-stretch:normal]">
            Past seasons
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-bone-dim">
            Every season&apos;s Final Remix and its winner. Open a season for the whole story, night by night.
          </p>
        </div>

        <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-5 pb-20 sm:px-8">
          <article
            aria-labelledby="season-1"
            className="overflow-hidden rounded-[2rem] border border-gold/40 bg-black/40 shadow-[0_0_40px_-18px_var(--color-gold)]"
          >
            <header className="flex flex-col items-center gap-1 border-b border-bone/10 px-5 py-6 text-center">
              <p className="label-mono text-gold">Season 1</p>
              <h2 id="season-1" className="font-neon text-[clamp(1.8rem,5vw,2.6rem)] font-normal leading-none text-bone [font-stretch:normal]">
                The Final Remix
              </h2>
            </header>

            {/* Season 1's own look, as it ran. */}
            <div className="s1">
              {final?.winnerId || qf ? (
                <FinalRemix qf={qf} final={final} event={null} />
              ) : (
                <p className="px-5 py-10 text-center text-bone-dim">The whole season, night by night, is in the review.</p>
              )}
            </div>

            <div className="flex justify-center border-t border-bone/10 px-5 py-7">
              <Link
                href="/season-one"
                className="neon-button inline-flex min-h-14 items-center justify-center rounded-full px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]"
              >
                Go to Season 1 review →
              </Link>
            </div>
          </article>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
