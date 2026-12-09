import type { Metadata } from "next";

import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { isSupabaseConfigured } from "@/lib/data";
import { requestNow } from "@/lib/request-now";
import { TERMS_TEXT, TERMS_VERSION } from "@/lib/signup-terms";
import { findProfileInvite } from "@/lib/walk-in-profile";

import { SignupForm } from "../../signup/SignupForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Your profile",
  robots: { index: false, follow: false },
};

/**
 * A walk-in DJ's private link: their whole profile and the signed agreement,
 * on their own phone. The same form as sign-up, saved onto the DJ record the
 * manager made for them on the night.
 */
export default async function WalkInProfilePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = isSupabaseConfigured() ? await findProfileInvite(token, await requestNow()) : null;

  return (
    <>
      <SiteHeader />
      <main id="main" className="s2 mx-auto w-full max-w-3xl flex-1 px-6 py-12 sm:px-8">
        {/* The form stays mounted when the link is used up: saving re-renders
            this page, and the DJ has to see "All set", not "link used". */}
        {invite && (
          <header className="mb-8">
            <p className="label-mono text-gold">Knockout night</p>
            <h1 className="mt-2 text-[length:var(--text-display)] leading-[0.9]">Your profile</h1>
            <p className="mt-4 max-w-prose leading-relaxed text-bone-dim">
              You&apos;re in, {invite.stageName}. Fill this in so you have a profile like every other DJ: a photo,
              a short bio and your links. Then sign the agreement at the bottom. Takes about two minutes.
            </p>
          </header>
        )}
        <div className={invite ? "rounded-3xl border border-bone/12 bg-smoke/40 p-6 sm:p-10" : ""}>
          <SignupForm
            terms={TERMS_TEXT}
            version={TERMS_VERSION}
            walkIn={{ token, stageName: invite?.stageName ?? "", used: !invite }}
          />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
