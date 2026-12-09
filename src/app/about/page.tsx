import type { Metadata } from "next";
import Link from "next/link";

import { BrandFooter, BrandHeader, Lasers, ProofBand } from "@/components/BrandChrome";
import { NeonLockup } from "@/components/NeonLockup";

export const metadata: Metadata = {
  title: "What OPEN DECKS is",
  description:
    "OPEN DECKS is a season-long DJ competition played in a real room. Anyone can enter, the judges and the crowd decide, and one DJ wins.",
};

const STEPS = [
  {
    n: "01",
    title: "Sign up",
    body: "Enter online and sign the agreement. Once a season, and you stay in the hat until your name comes out.",
  },
  {
    n: "02",
    title: "Get drawn",
    body: "Names come out of the hat on the night, in the room. Be there, and you could be playing an hour later.",
  },
  {
    n: "03",
    title: "Play and get scored",
    body: "A set in front of the judges and a full room. Your people vote online, and those votes count toward your score.",
  },
  {
    n: "04",
    title: "Make the cut",
    body: "The top scores go through at every stage until the Final, where one DJ wins the season.",
  },
];

/**
 * The landing page: what OPEN DECKS is, for anyone.
 *
 * DJs, crowds and venues all land here first. It says what the thing is in one
 * breath, shows how a season runs in four steps, proves it happened, and then
 * splits people toward the season that is on or the page for venues.
 */
export default function AboutPage() {
  return (
    <div className="s2 flex flex-1 flex-col">
      <BrandHeader />
      <main id="main" className="flex-1">
        <section className="relative isolate flex min-h-[86svh] flex-col items-center justify-center overflow-hidden px-6 py-16 text-center sm:px-12">
          <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
          <Lasers />
          <NeonLockup season="Play Live" size="min(80vw, 24rem, 42svh)" />
          <p className="mt-12 max-w-xl text-[1.15rem] leading-relaxed text-bone sm:text-xl">
            A season-long DJ competition, played in a real room. Anyone can enter. The judges and the
            crowd decide who goes through, until one DJ is left.
          </p>
          <div className="mt-9 flex flex-col items-center gap-4 sm:flex-row">
            <Link
              href="/signup"
              className="neon-button inline-flex min-h-14 items-center justify-center rounded-full px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]"
            >
              Enter Season 2
            </Link>
            <Link
              href="/venues"
              className="inline-flex min-h-14 items-center justify-center rounded-full border border-bone/30 px-9 text-[0.85rem] font-bold uppercase tracking-[0.16em] text-bone transition-colors hover:border-white hover:text-white"
            >
              Bring it to your venue
            </Link>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-12 sm:py-24">
          <p className="label-mono text-haze">How a season runs</p>
          <h2 className="mt-3 text-[clamp(2.4rem,7vw,4rem)]">Four steps from the hat to the title</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n} className="flex flex-col gap-3 rounded-2xl border border-bone/12 bg-smoke/60 p-6">
                <span className="neon-pink font-neon text-4xl leading-none">{s.n}</span>
                <h3 className="text-2xl">{s.title}</h3>
                <p className="leading-relaxed text-bone-dim">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <ProofBand title="Season 1 · The Warehouse, Denver · 2026" />

        <section className="mx-auto w-full max-w-6xl px-6 pb-20 sm:px-12 sm:pb-28">
          <div className="grid gap-4 md:grid-cols-2">
            <Link
              href="/signup"
              className="group flex flex-col gap-3 rounded-2xl border border-haze/40 bg-haze/[0.05] p-8 transition-colors hover:border-haze"
            >
              <p className="label-mono text-haze">For DJs</p>
              <p className="text-3xl font-extrabold uppercase leading-none [font-stretch:72%]">Enter Season 2</p>
              <p className="leading-relaxed text-bone-dim">
                Wednesdays at The Warehouse, Denver. The grand prize is a 6-month residency.
              </p>
              <span className="mt-2 text-sm font-bold uppercase tracking-[0.16em] text-bone group-hover:text-white">
                Enter the draw →
              </span>
            </Link>
            <Link
              href="/venues"
              className="group flex flex-col gap-3 rounded-2xl border border-amber/40 bg-amber/[0.05] p-8 transition-colors hover:border-amber"
            >
              <p className="label-mono text-amber">For venues</p>
              <p className="text-3xl font-extrabold uppercase leading-none [font-stretch:72%]">Run OPEN DECKS</p>
              <p className="leading-relaxed text-bone-dim">
                The format, the brand and the software that runs it, set up for your room.
              </p>
              <span className="mt-2 text-sm font-bold uppercase tracking-[0.16em] text-bone group-hover:text-white">
                See how it works →
              </span>
            </Link>
          </div>
          <p className="mt-10 text-center text-sm text-bone-dim">
            Season 1 champion:{" "}
            <Link href="/season-one" className="font-bold text-gold underline-offset-4 hover:underline">
              REFOCUZ
            </Link>
          </p>
        </section>
      </main>
      <BrandFooter />
    </div>
  );
}
