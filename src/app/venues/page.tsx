import type { Metadata } from "next";
import Link from "next/link";

import { BrandFooter, BrandHeader, Lasers, ProofBand } from "@/components/BrandChrome";
import { NeonLockup } from "@/components/NeonLockup";
import { VenueForm } from "./VenueForm";

export const metadata: Metadata = {
  title: "OPEN DECKS for venues",
  description:
    "Run a season-long DJ competition at your venue. The format, the brand and the software, run by your staff from one screen.",
};

const WHY = [
  {
    title: "A reason to come back every week",
    body: "A season is a story with a new chapter every Wednesday. Regulars come back to see who goes through, and the DJs bring new faces every week.",
  },
  {
    title: "Every DJ promotes your night",
    body: "Online votes count toward the score, so every competitor spends the week sending their people to your room and your page.",
  },
  {
    title: "Content that makes itself",
    body: "Posters, stories and a kit for every DJ, made from the night's line-up in your branding, ready to post the same evening.",
  },
];

const INCLUDED = [
  ["Sign-ups and agreements", "DJs enter online and sign the competitor agreement. Open and close entries with one switch."],
  ["The draw", "Pull names on the night and put the drawn DJs straight on the board."],
  ["Scoring", "Your judges, your scale. Set it once a season and score every set the same way."],
  ["Online voting", "One vote per person per day, email-verified, with abuse checks. Choose how much votes count."],
  ["Rank and cut", "A live ranking, the cut called in one press, ties flagged before anyone goes through."],
  ["Saves", "Judges can save DJs who missed the cut, up to the limit you set."],
  ["Results and emails", "Publish results to the site and send every DJ their result, with a preview first."],
  ["DJ profiles", "A page for every competitor: photo, sets, scores and how far they got."],
  ["Social post studio", "Feed posts and stories for every night and every DJ, in your look."],
  ["Your brand", "Your venue's name, logo, colors, sponsors and domain."],
];

const NIGHT = [
  ["Check in", "Mark who's here."],
  ["Score", "Judges score each set."],
  ["Rank and cut", "Top scores go through."],
  ["Saves", "Use them, or don't."],
  ["Publish", "Results go live."],
  ["Emails", "Every DJ hears."],
];

const PLANS = [
  {
    name: "Starter",
    price: "$149",
    per: "a month",
    blurb: "One venue running its first season.",
    items: ["Sign-ups, draw and scoring", "DJ profiles and results", "Results emails"],
    lead: false,
  },
  {
    name: "Pro",
    price: "$299",
    per: "a month",
    blurb: "The full season, voting and content included.",
    items: ["Everything in Starter", "Online voting toward scores", "Social post studio and DJ kits", "Unlimited emails"],
    lead: true,
  },
  {
    name: "Group",
    price: "Let's talk",
    per: "",
    blurb: "Several venues, one owner view.",
    items: ["Everything in Pro", "A season at every venue", "One login across the group"],
    lead: false,
  },
];

const FAQ = [
  [
    "Do we need a developer?",
    "No. Seasons, nights, scores, results and emails are all run from the admin by your staff.",
  ],
  [
    "Who judges?",
    "You choose: staff, resident DJs, guests. Set the number of judges and the scale once a season.",
  ],
  [
    "What should the prize be?",
    "You set it. The Warehouse's Season 2 grand prize is a 6-month residency, paid as booked gigs.",
  ],
  [
    "What equipment do we need?",
    "A DJ setup the competitors can play on, and a room for the crowd. Most venues with a booth already have both.",
  ],
  [
    "Can it carry our brand?",
    "Yes. Your venue's name, logo, colors and domain, on the site, the emails and the posts.",
  ],
];

/**
 * OPEN DECKS for venues: the page that sells it.
 *
 * Leads with the outcome a venue buys (a weeknight that fills), proves it with
 * Season 1, shows what's in the box and how a night runs, then prices it and
 * asks for a conversation. Enquiries land in Admin → Inbox.
 */
export default function VenuesPage() {
  return (
    <div className="s2 flex flex-1 flex-col">
      <BrandHeader />
      <main id="main" className="flex-1">
        <section className="relative isolate flex min-h-[86svh] flex-col items-center justify-center overflow-hidden px-6 py-16 text-center sm:px-12">
          <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
          <Lasers />
          <NeonLockup season="For Venues" size="min(78vw, 22rem, 40svh)" as="div" />
          <h1 className="mt-12 max-w-3xl text-[clamp(2.6rem,7vw,4.75rem)] leading-[0.92]">
            Turn a weeknight into the night of the week
          </h1>
          <p className="mt-6 max-w-xl text-[1.1rem] leading-relaxed text-bone">
            OPEN DECKS is a ready-to-run DJ competition: the format, the brand and the software. Your
            staff run every night from one screen.
          </p>
          <div className="mt-9 flex flex-col items-center gap-4 sm:flex-row">
            <a
              href="#contact"
              className="neon-button inline-flex min-h-14 items-center justify-center rounded-full px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]"
            >
              Talk to us
            </a>
            <a
              href="#night"
              className="inline-flex min-h-14 items-center justify-center rounded-full border border-bone/30 px-9 text-[0.85rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-white hover:text-white"
            >
              How a night runs
            </a>
          </div>
        </section>

        <ProofBand title="Season 1 · The Warehouse, Denver · 2026" />

        <section className="mx-auto w-full max-w-6xl px-6 pb-16 sm:px-12 sm:pb-24">
          <p className="label-mono text-haze">Why venues run it</p>
          <h2 className="mt-3 max-w-3xl text-[clamp(2.4rem,7vw,4rem)]">A weekly event that sells itself</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {WHY.map((w) => (
              <div key={w.title} className="flex flex-col gap-3 rounded-2xl border border-bone/12 bg-smoke/60 p-7">
                <h3 className="text-2xl leading-none">{w.title}</h3>
                <p className="leading-relaxed text-bone-dim">{w.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-y border-bone/10 bg-smoke/40">
          <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-12 sm:py-24">
            <p className="label-mono text-amber">What&apos;s in the box</p>
            <h2 className="mt-3 max-w-3xl text-[clamp(2.4rem,7vw,4rem)]">Everything a season needs</h2>
            <dl className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {INCLUDED.map(([title, body]) => (
                <div key={title} className="border-t border-bone/12 pt-5">
                  <dt className="text-lg font-bold text-white">{title}</dt>
                  <dd className="mt-1.5 leading-relaxed text-bone-dim">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="night" className="mx-auto w-full max-w-6xl scroll-mt-8 px-6 py-16 sm:px-12 sm:py-24">
          <p className="label-mono text-haze">Run the night</p>
          <h2 className="mt-3 max-w-3xl text-[clamp(2.4rem,7vw,4rem)]">Six steps, one screen</h2>
          <p className="mt-4 max-w-2xl leading-relaxed text-bone-dim">
            The admin walks whoever is running the night through it in order. Each step shows what&apos;s
            done and what&apos;s next, and nothing goes public until you press publish.
          </p>
          <ol className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {NIGHT.map(([step, body], i) => (
              <li key={step} className="flex flex-col gap-2 rounded-xl border border-bone/12 p-5">
                <span className="neon-pink font-neon text-3xl leading-none">{i + 1}</span>
                <span className="font-bold text-white">{step}</span>
                <span className="text-sm leading-snug text-bone-dim">{body}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-y border-bone/10 bg-smoke/40">
          <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-12 sm:py-24">
            <p className="label-mono text-amber">Pricing</p>
            <h2 className="mt-3 max-w-3xl text-[clamp(2.4rem,7vw,4rem)]">Less than a trivia night</h2>
            <p className="mt-4 max-w-2xl leading-relaxed text-bone-dim">
              Hosted bar trivia typically costs a venue $150 to $185 a night. OPEN DECKS Pro works out at
              about $70 a week, for a whole season.
            </p>
            <div className="mt-10 grid gap-4 lg:grid-cols-3">
              {PLANS.map((p) => (
                <div
                  key={p.name}
                  className={`flex flex-col gap-4 rounded-2xl border p-7 ${
                    p.lead ? "border-haze/60 bg-haze/[0.05] shadow-[0_0_40px_-12px_var(--color-haze)]" : "border-bone/12 bg-basement"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-2xl">{p.name}</h3>
                    {p.lead && <span className="label-mono text-haze">Most venues</span>}
                  </div>
                  <p className="flex items-baseline gap-2">
                    <span className="text-4xl font-black text-white [font-stretch:105%]">{p.price}</span>
                    {p.per && <span className="text-sm text-bone-dim">{p.per}</span>}
                  </p>
                  <p className="leading-relaxed text-bone-dim">{p.blurb}</p>
                  <ul className="flex flex-col gap-2 border-t border-bone/12 pt-4 text-sm">
                    {p.items.map((it) => (
                      <li key={it} className="flex gap-2 text-bone">
                        <span aria-hidden="true" className="text-amber">✓</span>
                        {it}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-6 text-sm leading-relaxed text-bone-dim">
              One-time setup from $1,500: your branding and domain, your first season set up with you, and
              training for your staff.
            </p>
          </div>
        </section>

        <section className="mx-auto w-full max-w-3xl px-6 py-16 sm:px-12 sm:py-24">
          <p className="label-mono text-haze">Questions</p>
          <h2 className="mt-3 text-[clamp(2.4rem,7vw,4rem)]">Good to know</h2>
          <div className="mt-8 flex flex-col divide-y divide-bone/12 border-y border-bone/12">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-lg font-bold text-white">
                  {q}
                  <span aria-hidden="true" className="text-2xl text-bone-dim transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-2 leading-relaxed text-bone-dim">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="contact" className="mx-auto w-full max-w-3xl scroll-mt-8 px-6 pb-20 sm:px-12 sm:pb-28">
          <div className="rounded-3xl border border-amber/30 bg-smoke/60 p-7 sm:p-10">
            <p className="label-mono text-amber">Bring it to your venue</p>
            <h2 className="mt-3 text-[clamp(2.2rem,6vw,3.5rem)]">Talk to us</h2>
            <p className="mt-3 mb-8 leading-relaxed text-bone-dim">
              Tell us about your room and we&apos;ll show you how a season would run there. Want to see the
              real thing first?{" "}
              <Link href="/season-one" className="font-bold text-gold underline-offset-4 hover:underline">
                Season 1 is all here
              </Link>
              .
            </p>
            <VenueForm />
          </div>
        </section>
      </main>
      <BrandFooter />
    </div>
  );
}
