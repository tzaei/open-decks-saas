import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { CURRENT_SEASON, TERMS_TEXT, TERMS_VERSION } from "@/lib/signup-terms";
import { closedWords, signupsStatus } from "@/lib/signups-state";
import { SignupForm } from "./SignupForm";
import { NeonLockup } from "@/components/NeonLockup";

export const metadata: Metadata = {
  title: "Enter the draw",
  description:
    "Pre-sign up for OPEN DECKS at The Warehouse. Enter the draw, then come down on Wednesday to see if your name comes out.",
};

// Staff open and close entries from the admin, so this can't be built once.
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  /* Read at request time: staff open and close entries from the admin, with
     nobody deploying anything. */
  const status = await signupsStatus();
  const open = status.open;
  const closed = closedWords(status);

  return (
    <>
      <SiteHeader />
      <main id="main" className="s2 mx-auto w-full max-w-3xl flex-1 px-6 py-12 sm:px-8">
        <header className="pb-4">
          {open ? (
            <>
          {/* The sign leads, the same one as the front page: anybody who
              played Season 1 has to see at a glance that this is a new one. */}
          <div className="flex justify-center py-10 sm:py-12">
            <NeonLockup season="Season 2" size="min(80vw, 20rem)" as="div" />
          </div>
          <h1 className="neon-amber mt-2 text-center font-neon text-[clamp(2.4rem,9vw,3.75rem)] font-normal leading-[0.95] tracking-[0.02em]">
            Enter the draw
          </h1>
          <p className="mx-auto mt-5 max-w-md text-center leading-relaxed text-bone">
            Put your name in the hat, then come down on a Wednesday. Names are drawn at random
            on the night.
          </p>

          {/* The three things people get wrong, said before the form, once,
              in the same shape so none of them shouts over the others. */}
          <ol className="mt-10 grid gap-3 sm:grid-cols-3">
            {[
              {
                title: "Once a season",
                body: "Sign up once. Not drawn yet? You stay in the hat every week. Played Season 1? Enter again: new season, new agreement.",
              },
              {
                title: "Be in the room",
                body: "Names are drawn from who is at The Warehouse on the night. If you're not there when yours comes out, it goes to someone else.",
              },
              {
                title: "Play for the prize",
                body: "No fee to compete, at any stage. You're playing for a 6-month residency. Any genre, and the crowd you bring counts.",
              },
            ].map((c, i) => (
              <li key={c.title} className="flex flex-col gap-2 rounded-2xl border border-bone/12 bg-smoke/60 p-5">
                <span className="neon-pink font-neon text-2xl leading-none">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-lg font-bold text-white">{c.title}</span>
                <span className="text-sm leading-relaxed text-bone-dim">{c.body}</span>
              </li>
            ))}
          </ol>
            </>
          ) : (
            <>
              <p className="label-mono text-gold">Season {CURRENT_SEASON}</p>
              <h1 className="mt-2 text-[length:var(--text-display)] leading-[0.9]">
                {status.seasonOver ? "Entries are closed for this season" : "Entries are closed"}
              </h1>
            </>
          )}
        </header>

        <div className="mt-10">
          {open ? (
            <div className="rounded-3xl border border-bone/12 bg-smoke/40 p-6 sm:p-10">
              <SignupForm terms={TERMS_TEXT} version={TERMS_VERSION} />
              <p className="mt-8 border-t border-bone/10 pt-5 text-xs leading-relaxed text-bone-dim">
                A photographer shoots most Wednesdays. If you play, you can buy a license to the
                photos and video of your set. Optional, and it has no bearing on the draw or the
                result.
              </p>
            </div>
          ) : (
            /* The form is gone rather than disabled. A greyed-out contract
               with a dead button invites somebody to keep trying; a plain
               statement that the draw is over does not, and it is the truth. */
            <div className="rounded-xl border border-gold/30 bg-smoke p-6 sm:p-8">
              <p className="label-mono text-gold">{closed.title}</p>
              <p className="mt-3 max-w-prose leading-relaxed text-bone">{closed.body}</p>
              <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
                <Link
                  href="/shows"
                  className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone underline underline-offset-4 hover:text-gold"
                >
                  What is on
                </Link>
                <Link
                  href="/djs"
                  className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-bone underline underline-offset-4 hover:text-gold"
                >
                  The competitors
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
