import type { Metadata } from "next";

import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { ContactForm } from "./ContactForm";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Questions about OPEN DECKS, or something on your competitor page that needs changing, send it here.",
};

export default function ContactPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-5 py-12">
        <header className="border-b border-bone/12 pb-8">
          <p className="label-mono text-gold">Contact</p>
          <h1 className="mt-2 text-[length:var(--text-display)] leading-[0.9]">
            Talk to us
          </h1>
          <p className="mt-5 max-w-prose leading-relaxed text-bone-dim">
            Questions about how the competition works, or you&apos;re on the board
            and something on your page needs fixing, a photo, a bio, a link.
            It lands with the people running OPEN DECKS and the reply comes by
            email.
          </p>
        </header>

        <div className="mt-8">
          <ContactForm />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
