import Link from "next/link";

import { Paragraphs } from "@/components/RulesProse";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { FAQ_SECTIONS, getCopy } from "@/lib/copy";

export const metadata = {
  title: "FAQ",
  description: "How OPEN DECKS works: entering, the draw, voting, the Knockouts, the Quarter Finals and Semi Finals, The Final Remix and the prize.",
};

/** Where an answer's one button goes, when it has one. */
const LINKS: Record<string, { href: string; label: string }> = {
  enter: { href: "/signup", label: "Sign up" },
  when: { href: "/shows", label: "See the Calendar" },
  vote_how: { href: "/#vote", label: "Go vote" },
  stages: { href: "/rules", label: "Read the rules" },
  contact: { href: "/contact", label: "Contact us" },
};

/**
 * The questions people actually ask, short answers, one tap each. Every
 * question and answer is editable in Admin → Content → FAQ.
 */
export default async function FaqPage() {
  const t = await getCopy();

  return (
    <>
      <SiteHeader />
      <main id="main" className="s2 flex-1">
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-5 pb-4 pt-12 text-center sm:px-8 sm:pt-16">
          <p className="label-mono text-haze">OPEN DECKS · Season 2</p>
          <h1 className="neon-amber mt-3 font-neon text-[clamp(2.6rem,8vw,4.25rem)] font-normal leading-[0.95] tracking-[0.02em] [font-stretch:normal]">
            FAQ
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-bone-dim">
            The quick answers. Tap a question to open it. The full terms are in the rules.
          </p>
        </div>

        <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-5 pb-20 pt-6 sm:px-8">
          {FAQ_SECTIONS.map((section) => (
            <section key={section.title} aria-label={section.title} className="flex flex-col gap-3">
              <h2 className="label-mono text-gold">{section.title}</h2>
              <ul className="flex flex-col gap-2.5">
                {section.keys.map((k) => {
                  const q = t(`faq.${k}.q`);
                  const a = t(`faq.${k}.a`);
                  if (!q || !a) return null;
                  const link = LINKS[k];
                  return (
                    <li key={k}>
                      <details className="group rounded-2xl border border-bone/15 bg-black/30 transition-colors open:border-haze/50 open:bg-haze/[0.05]">
                        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 px-5 py-4 text-left [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0 flex-1 text-base font-semibold leading-snug text-bone">{q}</span>
                          <span
                            aria-hidden="true"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-bone/25 text-lg leading-none text-bone transition-transform group-open:rotate-45 group-open:border-haze group-open:text-haze"
                          >
                            +
                          </span>
                        </summary>
                        <div className="flex flex-col gap-3 px-5 pb-5 text-[0.9375rem] leading-relaxed text-bone-dim [&_strong]:text-bone">
                          <Paragraphs text={a} />
                          {link && (
                            <Link
                              href={link.href}
                              className="inline-flex min-h-11 items-center self-start rounded-full border border-bone/30 px-5 text-[0.75rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-white hover:text-white"
                            >
                              {link.label} →
                            </Link>
                          )}
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
