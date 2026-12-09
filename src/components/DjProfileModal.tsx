"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { djPhoto } from "@/lib/dj-photo";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";

import { MediaEmbed } from "./MediaEmbed";
import { JudgedResult } from "./JudgedResult";
import { KnockoutResultCard } from "./KnockoutResultCard";
import { VoteButton } from "./VoteButton";
import type { NightResult } from "@/lib/nights";
import type { KnockoutProfile } from "@/lib/s2-challengers";
import type { DjMedia, PublicDj } from "@/lib/types";
import { canonicalSocial, type SocialPlatform } from "@/lib/socials";

type ProfileState = {
  openProfile: (slug: string) => void;
};

const ProfileContext = createContext<ProfileState | null>(null);

export function useProfile(): ProfileState {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used inside <DjProfileProvider>");
  return ctx;
}

/**
 * DJ profiles as overlays.
 *
 * Opening a profile shouldn't cost you your place in the list — you're
 * comparing DJs, and a full page navigation makes that a chore. The `/djs/…`
 * routes still exist and still render on their own for shared links and search
 * engines; this just intercepts the in-page case.
 *
 * The dialog traps focus, restores it on close, and locks background scroll,
 * because a modal that does none of those is just a div on top.
 */
export function DjProfileProvider({
  djs,
  media,
  closedIds = [],
  opensAtById = {},
  judgedById = {},
  knockoutById = {},
  children,
}: {
  djs: PublicDj[];
  media: DjMedia[];
  /**
   * Competitors whose week has finished.
   *
   * The modal has no window data of its own — it renders from `PublicDj`,
   * which carries no dates — so it has to be told. Without this it showed a
   * live vote button for a finished week as soon as any other week opened.
   */
  closedIds?: string[];
  /** DJs whose window is still ahead: id → when it opens. */
  opensAtById?: Record<string, string>;
  /**
   * DJs whose latest night is judged (a round after the draws, or the
   * final): no vote for them, just "Judged night" or their published result.
   */
  judgedById?: Record<string, { night: string; result: NightResult | null }>;
  /** DJs seeded into the Knockouts: their seed and battle (and result once published). Their voting is over. */
  knockoutById?: Record<string, KnockoutProfile>;
  children: React.ReactNode;
}) {
  const closedSet = useMemo(() => new Set(closedIds), [closedIds]);
  const [slug, setSlug] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const openProfile = useCallback((next: string) => {
    returnFocusRef.current = document.activeElement as HTMLElement;
    setSlug(next);
  }, []);

  const close = useCallback(() => {
    setSlug(null);
    returnFocusRef.current?.focus();
  }, []);

  const dj = slug ? djs.find((d) => d.slug === slug) ?? null : null;

  const s2 = (dj?.season ?? 1) >= 2;
  const djMedia = dj ? media.filter((m) => m.dj_id === dj.id) : [];

  useEffect(() => {
    if (!dj) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        return;
      }
      if (event.key !== "Tab") return;

      // Keep tabbing inside the dialog while it's open.
      const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    // Focus the dialog itself so a screen reader announces it on open.
    requestAnimationFrame(() => dialogRef.current?.focus());

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [dj, close]);

  const value = useMemo<ProfileState>(() => ({ openProfile }), [openProfile]);

  return (
    <ProfileContext.Provider value={value}>
      {children}

      <AnimatePresence>
        {dj && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-basement/85 p-0 backdrop-blur-sm sm:items-center sm:p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
          >
            <motion.div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="dj-modal-name"
              tabIndex={-1}
              className={`max-h-[92svh] w-full max-w-md overflow-y-auto rounded-t-2xl outline-none sm:max-w-3xl sm:rounded-2xl ${
                s2 ? "s2 border border-haze/40 bg-basement shadow-[0_0_50px_-12px_var(--color-haze)]" : "border border-smoke-2 bg-smoke"
              }`}
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 32 }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className={`relative sm:grid sm:grid-cols-[minmax(0,44%)_1fr] ${s2 ? "sm:items-stretch" : "sm:items-start"}`}>
                {/* The whole portrait, in the shape it was taken.
                    A 16:10 letterbox over a 4:5 photograph cropped half the
                    height out of the middle, which on a picture of a person
                    standing at decks is exactly where their head is — every
                    competitor was beheaded by it. The frame now matches the
                    photograph, so there is no crop to get wrong, and on a wide
                    screen the details sit beside it rather than under it so
                    the taller picture costs nobody the vote button. */}
                <div className={`relative aspect-[4/5] w-full overflow-hidden bg-basement ${s2 ? "sm:aspect-auto sm:h-full sm:min-h-[30rem]" : "sm:sticky sm:top-0"}`}>
                  <Image
                    src={djPhoto(dj)}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 100vw, 340px"
                    className="object-cover"
                  />
                </div>

                <button
                  type="button"
                  onClick={close}
                  aria-label="Close profile"
                  className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-bone/25 bg-basement/80 text-lg text-bone backdrop-blur-sm transition-colors hover:border-gold hover:text-gold"
                >
                  ✕
                </button>

                <div className="px-5 pb-6 pt-5 sm:px-7 sm:pb-8 sm:pt-7">
                  {s2 ? (
                    <div className="@container flex flex-col items-center pr-10 text-center sm:pr-12">
                      <p className="neon-pink -rotate-3 font-script text-[1.9rem] normal-case leading-none">Season 2</p>
                      <h2
                        id="dj-modal-name"
                        className="neon-amber mt-2 max-w-full font-neon leading-[0.95] tracking-[0.02em]"
                        style={{ fontSize: fitName(dj.stage_name) }}
                      >
                        {dj.stage_name}
                      </h2>
                      {dj.genres.length > 0 && (
                        <ul className="mt-4 flex flex-wrap justify-center gap-2">
                          {dj.genres.slice(0, 3).map((g) => (
                            <li
                              key={g}
                              className="rounded-full border border-bone/20 px-3 py-1 font-mono text-[0.58rem] uppercase tracking-[0.14em] text-bone"
                            >
                              {g}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <>
                      <h2
                        id="dj-modal-name"
                        className="text-[2rem] leading-none text-haze glow-haze sm:text-[2.6rem]"
                      >
                        {dj.stage_name}
                      </h2>

                      <p className="mt-3 font-mono text-[0.68rem] uppercase tracking-[0.18em] text-bone-dim">
                        {dj.city}
                        {dj.genres.length > 0 && ` · ${dj.genres.join(" / ")}`}
                      </p>
                    </>
                  )}

                  {null /* Genres are no longer drawn for a competitor — they play what they like. */}

                  {(dj.bio_long ?? dj.bio_short) && (
                    <p className={`mt-5 leading-relaxed ${s2 ? "text-center text-bone" : "text-bone-dim"}`}>
                      {dj.bio_long ?? dj.bio_short}
                    </p>
                  )}

                  <div className="mt-7">
                    {knockoutById[dj.id] ? (
                      <div className="text-center">
                        <p className="neon-pink -rotate-2 font-script text-[clamp(1.7rem,6vw,2.2rem)] leading-none">
                          Seed #{knockoutById[dj.id]!.seed} · Knockouts
                        </p>
                        {knockoutById[dj.id]!.result ? (
                          <div className="mt-4">
                            <KnockoutResultCard result={knockoutById[dj.id]!.result!} compact />
                          </div>
                        ) : (
                          <p className="mt-3 font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-bone">
                            {knockoutById[dj.id]!.line}
                          </p>
                        )}
                        <Link
                          href="/knockouts"
                          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-haze/70 px-6 font-mono text-[0.68rem] font-bold uppercase tracking-[0.16em] text-white transition-colors hover:bg-haze/15"
                        >
                          See the Knockouts
                        </Link>
                      </div>
                    ) : judgedById[dj.id] ? (
                      <>
                        <p className="mb-2 text-center font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim">
                          {judgedById[dj.id]!.night} · judges only
                        </p>
                        <JudgedResult result={judgedById[dj.id]!.result} />
                      </>
                    ) : (
                      <VoteButton
                        djId={dj.id}
                        djName={dj.stage_name}
                        variant="profile"
                        look={s2 ? "neon" : "classic"}
                        compactLabel={s2 ? `Vote for ${dj.stage_name}` : undefined}
                        closed={closedSet.has(dj.id)}
                        opensAt={opensAtById[dj.id] ?? null}
                      />
                    )}
                  </div>

                  {djMedia.length > 0 && (
                    <div className="mt-8">
                      <h3 className="label-mono text-bone-dim">Listen</h3>
                      <div className="mt-3 flex flex-col gap-3">
                        {djMedia.map((item) => (
                          <MediaEmbed key={item.id} item={item} />
                        ))}
                      </div>
                    </div>
                  )}

                  {Object.entries(dj.socials ?? {}).length > 0 && (
                    <ul className="mt-7 flex flex-wrap justify-center gap-2">
                      {Object.entries(dj.socials).map(([platform, handle]) => (
                        <li key={platform}>
                          <a
                            href={socialUrl(platform, handle)}
                            target="_blank"
                            rel="noreferrer"
                            className={`inline-flex min-h-11 items-center rounded-full border px-4 font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone-dim transition-colors ${
                              s2 ? "border-bone/20 hover:border-haze hover:text-white" : "border-smoke-2 hover:border-gold hover:text-gold"
                            }`}
                          >
                            {platform} ↗
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Centered as a block so the pill sits under the middle of
                      the social row rather than hanging off its left edge. */}
                  <div className="mt-7 flex justify-center">
                    <Link
                      href={`/djs/${dj.slug}`}
                      className={
                        s2
                          ? "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-amber/60 px-6 text-center font-mono text-[0.66rem] font-bold uppercase tracking-[0.16em] text-[#ffe7c2] shadow-[0_0_22px_-8px_var(--color-amber)] transition-colors hover:border-amber hover:text-white"
                          : "share-pill inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-center font-mono text-[0.68rem] font-bold uppercase tracking-[0.16em] shadow-[0_0_24px_-6px_rgba(255,62,181,0.55)] transition-transform hover:scale-[1.02]"
                      }
                    >
                      {s2 ? "Full profile & share" : "Open full page, shareable link"}
                      <span aria-hidden="true">↗</span>
                    </Link>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ProfileContext.Provider>
  );
}

/**
 * A social handle turned into a link that resolves.
 *
 * The old version trusted anything beginning with "http" and handed it
 * straight to the browser, which is how `https://instagram.comevasive303/` —
 * a missing slash, so the handle became part of the hostname — sat live on a
 * competitor's page pointing at a domain that does not exist. Stored values
 * are now re-checked on the way out as well as on the way in, so a bad row
 * never renders a dead link even before anyone repairs it.
 */
function socialUrl(platform: string, handle: string): string {
  const known = ["instagram", "soundcloud", "youtube", "twitch", "tiktok", "spotify"];
  const key = platform.toLowerCase();
  const canonical = canonicalSocial(
    (known.includes(key) ? key : "website") as SocialPlatform,
    handle,
  );
  return canonical ?? handle;
}

/** The tube name sized to the panel so the longest word stays on one line. */
function fitName(name: string): string {
  const longest = Math.max(4, ...name.split(/\s+/).map((w) => w.length));
  return `min(2.6rem, ${(90 / (longest * 0.62)).toFixed(2)}cqw)`;
}
