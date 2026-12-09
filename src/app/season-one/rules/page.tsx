import type { Metadata } from "next";

import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { getCopy } from "@/lib/copy";
import { getSettings } from "@/lib/data";
import { formatNight } from "@/lib/dates";
import { Paragraphs, Section } from "@/components/RulesProse";

export const metadata: Metadata = {
  title: "Season One rules",
  description:
    "The rules OPEN DECKS Season 1 ran on: eligibility, voting, the challenger nights, the knockouts and the $12,000 grand prize.",
};

/** Season 1's rules, kept as they were when the season ran. */
export default async function SeasonOneRulesPage() {
  const [settings, t] = await Promise.all([getSettings(), getCopy()]);

  const start = formatNight(`${settings.competition_start}T21:00:00-06:00`);
  const end = formatNight(`${settings.competition_end}T21:00:00-06:00`);
  const finale = settings.finale_date
    ? formatNight(`${settings.finale_date}T21:00:00-06:00`)
    : "TBA";

  const tokens = {
    start,
    end,
    finale,
    challenge_range: settings.challenge_range,
  };

  const SECTIONS = [
    "dates",
    "enter",
    "board",
    "challenges",
    "voting",
    "decided",
    "conduct",
  ] as const;

  return (
    <>
      <SiteHeader />

      <main id="main" className="flex-1">
        <div className="mx-auto w-full max-w-3xl px-5 py-14">
          <p className="label-mono text-gold">{t("rules.eyebrow")}</p>
          <h1 className="mt-2 text-[length:var(--text-display)]">
            {t("rules.title")}
          </h1>

          <div className="mt-8 rounded-xl border border-gold/30 bg-smoke p-6 sm:p-8">
            <p className="font-display text-5xl font-extrabold leading-none tracking-[0.02em] text-gold">
              {t("hero.prize")}
            </p>
            <p className="mt-2 font-mono text-[0.72rem] tracking-[0.12em] text-bone-dim">
              {t("hero.prize_terms")}
            </p>
            <p className="mt-4 max-w-prose text-sm leading-relaxed text-bone-dim">
              {t("rules.prize_body")}
            </p>

            {/* The wider figure, kept visually separate from the grand prize.
                Run together they read as one number, and they are not: $12,000
                is owed to the winner, the rest is awarded across the season. */}
            <div className="mt-6 border-t border-gold/20 pt-5">
              <p className="font-display text-2xl font-extrabold leading-none tracking-[0.02em] text-gold/90">
                {t("hero.prize_total")}
              </p>
              <p className="mt-3 max-w-prose text-sm leading-relaxed text-bone-dim">
                {t("rules.prize_total_body")}
              </p>
            </div>
          </div>

          {SECTIONS.map((key) => (
            <Section key={key} title={t(`rules.${key}_title`)}>
              <Paragraphs text={t(`rules.${key}_body`, tokens)} />
            </Section>
          ))}

          <p className="mt-14 font-mono text-[0.68rem] uppercase tracking-[0.16em] text-bone-dim">
            {t("rules.questions")}
          </p>
        </div>

        <SiteFooter />
      </main>
    </>
  );
}
