import type { Metadata } from "next";

import { StartForm } from "./StartForm";

export const metadata: Metadata = {
  title: "Start your DJ competition",
  description: "Set up an Open Decks DJ competition for your venue: sign-ups, the draw, fan voting, judges and Knockouts. Free for a week.",
};

/**
 * Where a new venue signs up. A platform page: it belongs to no venue, so it
 * doesn't use the venue's header or footer.
 */
export default function StartPage() {
  return (
    <main id="main" className="mx-auto w-full max-w-xl flex-1 px-5 py-14">
      <header className="pb-8">
        <p className="text-sm font-semibold text-gold">Open Decks</p>
        <h1 className="mt-2 text-4xl font-extrabold leading-[1.05] text-bone sm:text-5xl">Run a DJ competition at your venue</h1>
        <p className="mt-5 max-w-prose leading-relaxed text-bone-dim">
          Sign-ups, the draw, fan voting, judges, the door and the emails, under your venue&apos;s name. Set up
          your season in an afternoon. Free for a week.
        </p>
      </header>
      <StartForm siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY} />
    </main>
  );
}
