import Image from "next/image";
import { notFound } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { djPhoto } from "@/lib/dj-photo";
import { POST_SIZES } from "@/lib/post-templates";
import { siteOrigin } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your media kit · OPEN DECKS", robots: { index: false } };

/**
 * A competitor's own corner of the site.
 *
 * The link is the access: the token is unguessable, staff hand it to the one
 * person it belongs to, and nothing here touches an admin surface. What they
 * get is everything they need to campaign — their photo, the posts we
 * generate in the site's own art style, and their voting link — without
 * anyone having to export files and text them over at 1am.
 */
export default async function KitPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  if (!isSupabaseConfigured()) notFound();
  const { token } = await params;
  // Anything that isn't a UUID can't be a token; don't even query.
  if (!/^[0-9a-f-]{36}$/i.test(token)) notFound();

  const supabase = createSupabaseAdminClient();
  const { data: dj, error } = await supabase
    .from("djs")
    .select("id, slug, stage_name, photo_url, status, season")
    .eq("kit_token", token)
    .maybeSingle();

  // A missing kit_token column (migration 0013 not run) errors the same as a
  // bad token: nothing to show.
  if (error || !dj || dj.status === "draft") notFound();

  // Season 2 competitors get the neon posters, one per size; Season 1 keeps
  // its record-label layouts.
  const seasonTwo = ((dj.season as number | null) ?? 1) >= 2;

  const profile = `${await siteOrigin()}/djs/${dj.slug}`;

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-12">
      <header className="border-b border-bone/12 pb-8">
        <p className="label-mono text-gold">OPEN DECKS · Media kit</p>
        <h1 className="mt-2 text-[length:var(--text-display)] leading-[0.9]">
          {dj.stage_name}
        </h1>
        <p className="mt-5 max-w-prose leading-relaxed text-bone-dim">
          This page is yours, everything here is made for you to post.
          Voting happens through your profile, so the more this travels, the
          more votes come back.
        </p>
        <p className="mt-3 break-all font-mono text-[0.68rem] uppercase tracking-[0.14em] text-acid">
          {profile}
        </p>
      </header>

      <section className="mt-8 flex flex-col gap-3">
        <h2 className="label-mono text-bone-dim">Your photo on the site</h2>
        <div className="relative aspect-[4/5] w-full max-w-xs overflow-hidden rounded-2xl border border-smoke-2 bg-smoke">
          <Image
            src={djPhoto(dj)}
            alt={dj.stage_name}
            fill
            sizes="320px"
            className="object-cover"
          />
        </div>
        {dj.photo_url ? (
          <a
            href={dj.photo_url}
            target="_blank"
            rel="noopener noreferrer"
            className="self-start rounded-full border border-bone/25 px-5 py-2.5 font-mono text-[0.62rem] uppercase tracking-[0.16em] text-bone transition-colors hover:border-gold hover:text-gold"
          >
            Open full size
          </a>
        ) : (
          <p className="max-w-prose text-sm leading-relaxed text-bone-dim">
            We don&apos;t have a photo from you yet, so the site shows this
            stand-in. Send us one through the{" "}
            <a href="/contact" className="text-gold underline">
              contact form
            </a>{" "}
            and it replaces this everywhere.
          </p>
        )}
      </section>

      <section className="mt-10 flex flex-col gap-3">
        <h2 className="label-mono text-bone-dim">Your posts</h2>
        {seasonTwo ? (
          <>
            <p className="max-w-prose text-sm leading-relaxed text-bone-dim">
              Your photo and your name in the Season 2 neon, in every shape
              Instagram takes. Nothing on them dates, so post them any day.
              Tap to open, save, post.
            </p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(POST_SIZES) as Array<keyof typeof POST_SIZES>).map((size) => (
                <a
                  key={size}
                  href={`/kit/${token}/post/${size}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full border border-haze/45 bg-haze/[0.07] px-4 py-2 font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-haze transition-colors hover:bg-haze hover:text-basement"
                >
                  {POST_SIZES[size].label}
                </a>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="max-w-prose text-sm leading-relaxed text-bone-dim">
              Rendered fresh from today&apos;s standings each time, in the
              competition&apos;s own style. Each size comes in three layouts, if one
              puts the text over your face, pick another. Tap to open, save, post.
            </p>
            <div className="flex flex-col gap-3">
              {(Object.keys(POST_SIZES) as Array<keyof typeof POST_SIZES>)
                .filter((size) => !POST_SIZES[size].animated)
                .map((size) => (
                  <div key={size} className="flex flex-wrap items-center gap-2">
                    <span className="w-36 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-bone-dim">
                      {POST_SIZES[size].label}
                    </span>
                    {[0, 1, 2].map((v) => (
                      <a
                        key={v}
                        href={`/kit/${token}/post/${size}?v=${v}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full border border-haze/45 bg-haze/[0.07] px-4 py-2 font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-haze transition-colors hover:bg-haze hover:text-basement"
                      >
                        Layout {String.fromCharCode(65 + v)}
                      </a>
                    ))}
                  </div>
                ))}
            </div>
          </>
        )}
      </section>

      <section className="mt-10 rounded-xl border border-gold/35 bg-gold/[0.05] p-5">
        <h2 className="font-mono text-[0.68rem] uppercase tracking-[0.18em] text-gold">
          Worth repeating
        </h2>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-bone">
          The energy in the room counts toward your score, so bring your
          people to every night you play. Keep this link private; it&apos;s
          yours.
        </p>
      </section>
      {/* This page has no site footer, so the button is mounted directly. */}
    </main>
  );
}
