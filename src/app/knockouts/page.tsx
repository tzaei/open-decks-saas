import type { Metadata } from "next";

import { SeasonChallengers } from "@/components/SeasonChallengers";
import { requestNow } from "@/lib/request-now";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { loadPublicChallengers } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";

export const metadata: Metadata = {
  title: "Knockouts",
  description:
    "OPEN DECKS Season 2 Knockouts: every DJ still in plays one battle, seeded by their Open Decks night. Top seed plays bottom seed; the judges decide.",
};

// Results go public the moment a night is published.
export const dynamic = "force-dynamic";

/** The Knockout night schedule, night by night, with winners once published. */
export default async function KnockoutsPage() {
  const now = await requestNow();
  const data = await loadPublicChallengers(CURRENT_SEASON);
  return (
    <div className="s2 flex flex-1 flex-col">
      <SiteHeader />
      <main id="main" className="flex-1">
        <section className="relative isolate overflow-hidden px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
          <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
          <div className="mx-auto w-full max-w-6xl">
            <p className="text-center label-mono text-haze">Season {CURRENT_SEASON} · stage 2 of 4</p>
            <h1 className="neon-amber mt-3 text-center font-neon text-[clamp(2.6rem,8vw,4.25rem)] font-normal leading-[0.95] tracking-[0.02em] [font-stretch:normal]">
              Knockouts
            </h1>
            <div className="mt-8">
              <SeasonChallengers data={data} heading={false} now={now} />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
