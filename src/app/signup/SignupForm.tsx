"use client";

import Link from "next/link";
import { useActionState, useRef, useState, useTransition } from "react";

import { ConfirmedEmail } from "@/components/ConfirmedEmail";
import { submitWalkInProfile } from "../profile/[token]/actions";
import { submitSignup, type SignupResult } from "./actions";

/**
 * The entry form.
 *
 * One page, one submit. Splitting this into steps would lose people between
 * them, and the whole thing is short enough to read in one go.
 *
 * The signature block is deliberately the last thing and deliberately looks
 * different from the fields above it: someone should be able to tell, from the
 * shape of the page alone, that they are signing something rather than filling
 * in another box.
 */

const FIELD =
  "min-h-11 w-full rounded-lg border border-bone/20 bg-basement px-4 py-3 text-bone placeholder:text-bone-dim/60 focus:border-haze focus:outline-none";
const LABEL = "font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim";

/**
 * Usernames, not URLs.
 *
 * Asking for the whole address meant every entry was a chance to paste one
 * wrong, and they were: a missing slash turned `instagram.com/evasive303` into
 * the hostname `instagram.comevasive303`, which is a perfectly legal hostname
 * that does not exist, so the link sat live on a profile pointing at nothing.
 *
 * The part of an address that varies is the handle. So that is all we ask for,
 * with the fixed part printed alongside the box where it can't be edited or
 * mistyped. Pasting a full URL still works — the server pulls the handle back
 * out — but nobody has to.
 */
const LINKS: { name: string; label: string; prefix?: string; placeholder: string }[] = [
  { name: "website", label: "Website", placeholder: "yourname.com" },
  { name: "instagram", label: "Instagram", prefix: "instagram.com/", placeholder: "yourname" },
  { name: "soundcloud", label: "SoundCloud", prefix: "soundcloud.com/", placeholder: "yourname" },
  { name: "youtube", label: "YouTube", prefix: "youtube.com/@", placeholder: "yourname" },
  { name: "twitch", label: "Twitch", prefix: "twitch.tv/", placeholder: "yourname" },
  { name: "tiktok", label: "TikTok", prefix: "tiktok.com/@", placeholder: "yourname" },
  { name: "spotify", label: "Spotify", placeholder: "open.spotify.com/artist/…" },
];

/**
 * Shrink a camera-roll photo before it is ever sent.
 *
 * Entries are filled in on a phone, standing up, on venue wifi, and a modern
 * camera roll photo is 2–5MB of pixels nobody will ever see — the profile
 * renders it at a few hundred across. Uploading the original was slow enough to
 * look broken even when it worked, and large enough to be refused outright by
 * the Server Action body limit when it didn't.
 *
 * 1600px on the long edge is well above anything the site draws, so this costs
 * no visible quality. Everything here is best-effort: a browser without
 * `createImageBitmap`, a canvas that refuses to encode, or a file that somehow
 * comes out bigger all fall back to sending the original, because a slow upload
 * is recoverable and a lost entry is not.
 */
/** What the site stores. Anything else (an iPhone's HEIC) is converted on the phone first. */
const UPLOADABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

async function downscalePhoto(file: File): Promise<File> {
  const MAX_EDGE = 1600;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) return file;
    // Re-encoding a small PNG can make it bigger, so keep whichever is
    // smaller, but only between formats the site takes. An iPhone's HEIC is
    // usually smaller than the JPEG and was being kept, then refused by the
    // server: those always go as the JPEG.
    if (UPLOADABLE.has(file.type) && blob.size >= file.size) return file;

    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, {
      type: "image/jpeg",
    });
  } catch {
    return file;
  }
}

function Field({
  name,
  label,
  hint,
  ...rest
}: {
  name: string;
  label: string;
  hint?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex flex-col gap-2">
      <span className={LABEL}>{label}</span>
      <input name={name} className={FIELD} {...rest} />
      {hint && <span className="text-xs leading-relaxed text-bone-dim">{hint}</span>}
    </label>
  );
}

export function SignupForm({
  terms,
  version,
  walkIn,
}: {
  terms: string;
  version: string;
  /** A walk-in DJ finishing their profile from their private link: saves onto their DJ record instead of entering the draw. */
  walkIn?: { token: string; stageName: string; used?: boolean };
}) {
  // The shrunk file, held outside React state so the action always reads the
  // one that finished resizing rather than whatever the last render captured.
  const photoRef = useRef<File | null>(null);
  // The resize in flight, so a fast tap on Enter waits for it rather than
  // sending the original (possibly HEIC, possibly huge) file.
  const resizing = useRef<Promise<File> | null>(null);
  const [pending, startTransition] = useTransition();

  const [result, action] = useActionState<SignupResult | null, FormData>(
    async (prev, formData) => {
      if (resizing.current) await resizing.current.catch(() => null);
      const shrunk = photoRef.current;
      if (shrunk) formData.set("photo", shrunk, shrunk.name);
      return walkIn ? submitWalkInProfile(walkIn.token, formData) : submitSignup(prev, formData);
    },
    null,
  );
  const [photoName, setPhotoName] = useState<string | null>(null);
  // Said straight away when a photo can't be used, instead of finding out later.
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement | null>(null);

  async function handlePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    photoRef.current = null;
    setPhotoError(null);
    setPhotoName(file?.name ?? null);
    if (!file) return;
    resizing.current = downscalePhoto(file);
    const ready = await resizing.current;
    resizing.current = null;
    // This browser couldn't turn it into a JPEG (usually an iPhone HEIC photo
    // on a non-Apple browser): say so and clear it, rather than send a photo
    // the site will refuse.
    if (!UPLOADABLE.has(ready.type)) {
      photoRef.current = null;
      setPhotoName(null);
      if (photoInput.current) photoInput.current.value = "";
      setPhotoError(
        "That photo couldn't be used (it's an iPhone HEIC photo). Take a screenshot of it and choose the screenshot, or choose a JPEG or PNG.",
      );
      return;
    }
    if (ready.size > 8_000_000) {
      photoRef.current = null;
      setPhotoName(null);
      if (photoInput.current) photoInput.current.value = "";
      setPhotoError("That photo is over 8MB. Choose a smaller one, or a screenshot of it.");
      return;
    }
    photoRef.current = ready;
  }

  if (result?.ok && walkIn) {
    return (
      <div className="flex flex-col items-center gap-5 rounded-3xl border border-haze/40 bg-smoke/60 px-6 py-16 text-center">
        <p className="neon-pink font-script text-[clamp(3rem,12vw,4.5rem)] normal-case leading-none">All set</p>
        <p className="text-2xl font-extrabold uppercase leading-none text-white [font-stretch:72%]">
          Your profile is saved
        </p>
        <p className="max-w-prose leading-relaxed text-bone-dim">
          Your agreement is signed and your profile is on the site. Good luck tonight.
        </p>
        {result.photoProblem && (
          <p role="alert" className="max-w-prose rounded-xl border border-gold/60 bg-gold/10 px-4 py-3 text-sm font-semibold leading-relaxed text-gold">
            Your photo didn&apos;t save ({result.photoProblem.replace(/\.$/, "")}). Send a JPEG or PNG to the manager and
            they&apos;ll add it.
          </p>
        )}
      </div>
    );
  }

  if (walkIn?.used) {
    return (
      <div className="rounded-xl border border-gold/30 bg-smoke p-6 sm:p-8">
        <p className="label-mono text-gold">Link used or run out</p>
        <p className="mt-3 max-w-prose leading-relaxed text-bone">
          This profile link has already been used, or it has run out. If something needs changing, ask the manager.
        </p>
      </div>
    );
  }

  if (result?.ok) {
    return (
      <div className="flex flex-col items-center gap-5 rounded-3xl border border-haze/40 bg-smoke/60 px-6 py-16 text-center">
        <p className="neon-pink font-script text-[clamp(3rem,12vw,4.5rem)] normal-case leading-none">You&apos;re in</p>
        <p className="text-2xl font-extrabold uppercase leading-none text-white [font-stretch:72%]">
          Your name is in the hat
        </p>
        {/* The receipt is a copy of what they signed. The draw itself is never
            emailed: it happens live, in the room, from who is standing in it. */}
        <p className="max-w-prose leading-relaxed text-bone-dim">
          We&apos;ve emailed you a copy of the agreement you signed. The draw itself happens live,
          in the room: come down on a Wednesday draw night (dates coming soon), check in when you arrive, and your name is in
          that night&apos;s hat. Every night you show up is another chance.
        </p>
        {result.photoProblem && (
          <p role="alert" className="max-w-prose rounded-xl border border-gold/60 bg-gold/10 px-4 py-3 text-sm font-semibold leading-relaxed text-gold">
            Your entry is in, but your photo didn&apos;t save ({result.photoProblem.replace(/\.$/, "")}). Send us a
            JPEG or PNG through the{" "}
            <Link href="/contact" className="underline underline-offset-4">
              contact page
            </Link>{" "}
            and we&apos;ll add it.
          </p>
        )}
        <Link
          href="/"
          className="neon-button mt-2 inline-flex min-h-12 items-center rounded-full px-8 text-[0.8rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%]"
        >
          Back to OPEN DECKS
        </Link>
      </div>
    );
  }

  return (
    /* onSubmit rather than action={...}: a form action resets every field
       after it runs, so one typo on a phone used to wipe the whole entry. */
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
      className="flex flex-col gap-10"
    >
      <section className="flex flex-col gap-5">
        <h2 className="flex items-baseline gap-3 text-xl font-bold normal-case tracking-normal text-white [font-stretch:100%]"><span className="neon-pink font-neon text-2xl font-normal">01</span>Who you are</h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-2">
          <Field name="stage_name" label="DJ name" required maxLength={80} defaultValue={walkIn?.stageName} />
          <Field
            name="real_name"
            label="Legal name"
            required
            maxLength={120}
            hint="Not published, it's on the agreement."
          />
          {/* Typed twice, by hand. A mistyped address is the one error this
              form cannot catch on its own — it saves fine and the person never
              hears from us again. See `ConfirmedEmail`. */}
          <ConfirmedEmail
            name="email"
            label="Email"
            hint={walkIn ? "Where your agreement and your results go." : "Where your agreement, your draw notice and your results go."}
            fieldClassName={FIELD}
            labelClassName={LABEL}
          />
          <Field name="phone" label="Phone" type="tel" hint="So we can reach you on the night." />
        </div>
      </section>

      <section className="flex flex-col gap-5">
        <h2 className="flex items-baseline gap-3 text-xl font-bold normal-case tracking-normal text-white [font-stretch:100%]"><span className="neon-pink font-neon text-2xl font-normal">02</span>How you sound</h2>
        <Field
          name="genres"
          label="Three keywords"
          placeholder="house, disco, breaks"
          hint="Comma separated. Three at most, pick the ones that actually describe your set."
        />
        <label className="flex flex-col gap-2">
          <span className={LABEL}>Short bio</span>
          <textarea
            name="bio_short"
            rows={3}
            maxLength={280}
            className={`${FIELD} resize-y`}
            placeholder={walkIn ? "A couple of lines. This goes on your profile." : "A couple of lines. This is what goes on your profile if you're drawn."}
          />
        </label>
      </section>

      <section className="flex flex-col gap-5">
        <h2 className="flex items-baseline gap-3 text-xl font-bold normal-case tracking-normal text-white [font-stretch:100%]"><span className="neon-pink font-neon text-2xl font-normal">03</span>Your photo</h2>
        <label className="flex cursor-pointer flex-col gap-2">
          <span className={LABEL}>Photo</span>
          <span className="flex min-h-11 items-center rounded-lg border border-dashed border-bone/25 px-4 py-3 text-sm text-bone-dim hover:border-haze hover:text-white">
            {photoName ?? "Choose a JPEG, PNG or WebP"}
          </span>
          <input
            type="file"
            name="photo"
            // HEIC is what an iPhone camera roll actually holds, and leaving it
            // out of the picker's filter grayed out most of a competitor's own
            // photos. The resize re-encodes whatever comes back to JPEG, which
            // is the format the server accepts.
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            className="sr-only"
            ref={photoInput}
            onChange={handlePhoto}
          />
          {photoError && (
            <span role="alert" className="rounded-lg border border-gold/60 bg-gold/10 px-3 py-2 text-sm font-semibold leading-snug text-gold">
              {photoError}
            </span>
          )}
          <span className="text-xs leading-relaxed text-bone-dim">
            Straight from your camera roll is fine, it gets resized on your
            phone before it uploads.
          </span>
        </label>
      </section>

      <section className="flex flex-col gap-5">
        <h2 className="flex items-baseline gap-3 text-xl font-bold normal-case tracking-normal text-white [font-stretch:100%]"><span className="neon-pink font-neon text-2xl font-normal">04</span>Where to find you</h2>
        <p className="max-w-prose text-sm leading-relaxed text-bone-dim">
          {walkIn ? "All optional. Anything you add here goes on your profile." : "All optional. Anything you add here goes on your profile if you're drawn."}
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-2">
          {LINKS.map((l) =>
            l.prefix ? (
              <label key={l.name} className="flex min-w-0 flex-col gap-2">
                <span className={LABEL}>{l.label}</span>
                {/* The domain is printed, not typed. It shares the field's
                    border so the two read as one address, and the box itself
                    only ever holds the handle. */}
                <span className="flex min-h-11 items-stretch overflow-hidden rounded-lg border border-bone/20 bg-basement focus-within:border-haze">
                  <span className="flex shrink-0 items-center border-r border-bone/15 bg-bone/[0.04] px-3 font-mono text-[0.7rem] text-bone-dim">
                    {l.prefix}
                  </span>
                  <input
                    name={l.name}
                    placeholder={l.placeholder}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="min-w-0 flex-1 bg-transparent px-3 py-3 text-bone placeholder:text-bone-dim/60 focus:outline-none"
                  />
                </span>
              </label>
            ) : (
              <Field key={l.name} name={l.name} label={l.label} placeholder={l.placeholder} />
            ),
          )}
        </div>
      </section>

      {/* The agreement. Set apart from the fields above it on purpose. */}
      <section className="flex flex-col gap-5 border-t border-bone/10 pt-10">
        <h2 className="flex items-baseline gap-3 text-xl font-bold normal-case tracking-normal text-white [font-stretch:100%]"><span className="neon-pink font-neon text-2xl font-normal">05</span>The agreement</h2>
        <div
          className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-bone/10 bg-basement p-5 text-xs leading-relaxed text-bone-dim"
          tabIndex={0}
          aria-label="Competitor agreement"
        >
          {terms}
        </div>

        <label className="flex items-start gap-3 text-sm leading-relaxed text-bone">
          <input
            type="checkbox"
            name="agree"
            required
            className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-haze)]"
          />
          <span>
            {walkIn
              ? "I have read and agree to the OPEN DECKS competitor agreement."
              : "I have read and agree to the OPEN DECKS competitor agreement, and I understand that entering does not guarantee me a spot."}
          </span>
        </label>

        {/* Notice, not a tick.
            US commercial email is opt-out under CAN-SPAM, so telling someone
            plainly what their address will be used for is sufficient — and a
            line they actually read beats a checkbox they clear without looking.
            What the law does require lives in the sending side: honest headers,
            a working unsubscribe, and a physical postal address on anything
            promotional. */}
        <p className="text-sm leading-relaxed text-bone-dim">
          We&apos;ll use your email to reach you about {walkIn ? "the competition" : "the draw"}, and to let you know
          about OPEN DECKS and other nights at The Warehouse. Every message has a
          one-click unsubscribe, and opting out has no bearing on the competition.
        </p>

        <Field
          name="signature_name"
          label="Sign, type your full legal name"
          required
          autoComplete="off"
          hint="This is your electronic signature and has the same legal effect as a handwritten one. It must match the legal name you gave above."
        />

        <p className="font-mono text-[0.58rem] uppercase tracking-[0.14em] text-bone-dim/70">
          Agreement version {version}
        </p>
      </section>

      <div className="flex flex-col items-start gap-3">
        <button
          type="submit"
          disabled={pending}
          className="neon-button inline-flex min-h-14 items-center justify-center rounded-full bg-transparent px-10 text-[0.9rem] font-extrabold uppercase tracking-[0.16em] [font-stretch:115%] disabled:opacity-60"
        >
          {pending ? (walkIn ? "Saving…" : "Entering…") : walkIn ? "Save my profile" : "Enter the draw"}
        </button>
        {result && !result.ok && (
          <p role="status" className="text-sm font-semibold text-haze">
            {result.message}
          </p>
        )}
      </div>
    </form>
  );
}
