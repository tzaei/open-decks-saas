import type { Metadata } from "next";
import Link from "next/link";

import { EnterDrawButton } from "@/components/EnterDrawButton";

import { Paragraphs } from "@/components/RulesProse";
import { NeonLockup } from "@/components/NeonLockup";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { getCopy } from "@/lib/copy";

export const metadata: Metadata = {
  title: "Rules",
  description:
    "How OPEN DECKS Season 2 works: entering, the draw nights, advancement on score, saves, voting and the prize.",
};

/**
 * Season 2's rules, short on purpose.
 *
 * Season 1's rules page grew a section for every format change; that page is
 * kept as it was at /season-one/rules. This one says only what holds for the
 * whole of Season 2, and every block is editable in Admin → Content under
 * "Season 2", so staff can fill in the details as they are decided.
 */
// Every block is editable in the admin, so read it on each request.
export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const t = await getCopy();
  const sections = [
    { title: "Entering", key: "s2.rules_enter" },
    { title: "The Open Decks nights", key: "s2.rules_draw" },
    { title: "The competition", key: "s2.rules_competition" },
    { title: "The prize", key: "s2.rules_prize" },
    { title: "The agreement", key: "s2.rules_agreement" },
  ];

  // The four facts people come here for, before any prose.
  const glance = [
    { label: "Who", value: "Any DJ, 21+", note: "Any genre. Duos enter as one act." },
    { label: "When", value: "Wednesdays", note: "The Warehouse · doors 8 PM" },
    { label: "How you advance", value: "Votes, then judges", note: "Open Decks votes set your Knockout seed. From there the judges decide." },
    { label: "Grand prize", value: t("s2.hero_prize"), note: t("s2.hero_prize_terms") },
  ];

  return (
    <div className="s2 flex flex-1 flex-col">
      <SiteHeader />
      <main id="main" className="flex-1">
        <section className="relative isolate overflow-hidden px-6 pb-12 pt-10 text-center sm:px-12 sm:pt-14">
          <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
          <div className="flex justify-center">
            <NeonLockup season={t("s2.hero_season")} size="min(64vw, 15rem)" as="div" />
          </div>
          <h1 className="mx-auto mt-10 max-w-3xl text-[clamp(2.6rem,8vw,4.5rem)] leading-[0.92]">
            {t("s2.rules_title")}
          </h1>
        </section>

        <div className="mx-auto w-full max-w-5xl px-6 sm:px-12">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-bone/12 bg-bone/12 lg:grid-cols-4">
            {glance.map((g) => (
              <div key={g.label} className="flex flex-col gap-1.5 bg-basement p-5 sm:p-6">
                <dt className="label-mono text-haze">{g.label}</dt>
                <dd className="text-xl font-extrabold uppercase leading-tight text-white [font-stretch:72%] sm:text-2xl">
                  {g.value}
                </dd>
                <dd className="text-sm leading-snug text-bone-dim">{g.note}</dd>
              </div>
            ))}
          </dl>

          <ol className="mt-12 flex flex-col gap-4">
            {sections.map((sec, i) => (
              <li
                key={sec.key}
                className="grid gap-4 rounded-2xl border border-bone/12 bg-smoke/50 p-6 sm:grid-cols-[4.5rem_1fr] sm:p-8"
              >
                <span className="neon-pink font-neon text-4xl leading-none">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h2 className="text-[clamp(1.6rem,4vw,2.1rem)]">{sec.title}</h2>
                  <div className="mt-3 flex flex-col gap-3 leading-relaxed text-bone-dim [&_p]:max-w-prose">
                    <Paragraphs text={t(sec.key)} />
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <div className="my-14 flex flex-col items-center gap-5 rounded-3xl border border-haze/30 bg-haze/[0.04] px-6 py-10 text-center">
            <p className="text-2xl font-extrabold uppercase leading-none text-white [font-stretch:72%] sm:text-3xl">
              Ready to play?
            </p>
            <EnterDrawButton className="neon-button inline-flex min-h-14 items-center justify-center rounded-full px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]" />
            <p className="text-sm text-bone-dim">
              {t("rules.questions")} ·{" "}
              <Link href="/season-one/rules" className="underline underline-offset-4 hover:text-white">
                Season 1 rules
              </Link>
            </p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
