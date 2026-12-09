import Image from "next/image";
import { redirect } from "next/navigation";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { requestNow } from "@/lib/request-now";
import { movableNights } from "@/lib/move-night";
import type { MoveChoice } from "./MoveToNight";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { SeasonSwitch, pickSeason } from "../SeasonSwitch";
import { addMedia, deleteMedia, upsertDj } from "../actions";
import { AdminPage, Panel } from "../Chrome";
import { InlineSubmit, SubmitButton } from "../SubmitButton";
import { RosterRow } from "./DjRosterRow";
import { RosterList } from "./RosterList";
import { KitLink } from "./KitLink";
import { ProfileLinkBox } from "./ProfileLinkBox";
import { newProfileLink } from "./profile-link";
import { headers } from "next/headers";
import { H3, INPUT, LABEL } from "../ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "DJs", robots: { index: false } };

const input = INPUT;

/**
 * Where a competitor is in their voting window.
 *
 * Spelled out rather than reduced to open/closed: staff need to answer "when
 * does it open", "how long is left" and "when exactly does it stop" out loud,
 * to a competitor standing in front of them. Denver time throughout.
 */
function votingWindow(openedAt: string | null, closesAt: string | null, now: number) {
  if (!openedAt || !closesAt) {
    return { tone: "text-gold", text: "No voting window yet" };
  }
  const opened = new Date(openedAt).getTime();
  const closes = new Date(closesAt).getTime();
  const fmt = (iso: string) =>
    new Date(iso)
      .toLocaleString("en-US", {
        timeZone: "America/Denver",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
      .replace(":00", "");
  const span = (ms: number) => {
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    return h >= 1 ? `${h}h ${m}m` : `${m}m`;
  };

  if (now < opened) {
    return { tone: "text-bone", text: `Opens ${fmt(openedAt)} · closes ${fmt(closesAt)}` };
  }
  if (now >= closes) {
    return { tone: "text-bone-dim", text: `Voting closed ${fmt(closesAt)}` };
  }
  return {
    tone: "text-acid",
    text: `Voting open · ${span(closes - now)} left · closes ${fmt(closesAt)}`,
  };
}

export default async function AdminDjsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser();
  if (!user) redirect("/admin/sign-in");
  const isSuper = Boolean(await getSuperadminUser());
  const now = await requestNow();

  /* This season first. Season 1's roster is one tap away, not mixed in: the
     two seasons share a table, and a list of 80 where 67 are finished hid
     the eleven that matter this week. */
  const params = await searchParams;
  const season = pickSeason(params);
  const otherSeason = season === CURRENT_SEASON ? CURRENT_SEASON - 1 : CURRENT_SEASON;
  const find = typeof params.find === "string" ? params.find : "";

  const supabase = createSupabaseAdminClient();
  const [{ data: djs }, { data: media }, { count: otherCount }] = await Promise.all([
    supabase.from("djs").select("*").eq("season", season).order("display_order"),
    supabase.from("dj_media").select("*").order("sort_order"),
    supabase.from("djs").select("id", { count: "exact", head: true }).eq("season", otherSeason),
  ]);

  /* How many votes each competitor currently holds, so the "put back in the
     hat" control can state the cost before anybody presses it. Read from the
     tallies rather than counting rows: the tally is what the board shows. */
  const { data: tallies } = await supabase
    .from("vote_tallies")
    .select("dj_id, total_votes")
    .in("dj_id", (djs ?? []).length ? (djs ?? []).map((d) => d.id as string) : ["00000000-0000-0000-0000-000000000000"]);
  // Open Decks nights a drawn DJ could be moved to (a guaranteed second
  // shot), with which night each DJ is on now so it isn't offered.
  const [{ data: seasonEvents }, { data: drawnEntries }] =
    season === CURRENT_SEASON
      ? await Promise.all([
          supabase.from("events").select("id, label, kind, starts_at, status, hidden, vote_opens_at, vote_closes_at").eq("season", season),
          supabase.from("signups").select("dj_id, drawn_event_id").eq("season", season).eq("status", "drawn"),
        ])
      : [{ data: [] }, { data: [] }];
  const nightOfDj = new Map((drawnEntries ?? []).map((e) => [e.dj_id as string, (e.drawn_event_id as string | null) ?? null]));
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });
  const when = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric", hour: "numeric" });
  const moveNights: MoveChoice[] = movableNights((seasonEvents ?? []) as Parameters<typeof movableNights>[0], now).map((n) => ({
    id: n.id,
    label: `${n.label} (${day(n.startsAt)})`,
    voting: n.opensAt && n.closesAt ? `Voting ${when(n.opensAt)} to ${when(n.closesAt)}` : "Voting times are set when the first DJ is placed on it",
    votingOpen: Boolean(n.opensAt && Date.parse(n.opensAt) <= now),
  }));
  const voteCountByDj = new Map(
    (tallies ?? []).map((t) => [t.dj_id as string, (t.total_votes as number) ?? 0]),
  );

  const mediaByDj = new Map<string, typeof media>();
  for (const item of media ?? []) {
    const list = mediaByDj.get(item.dj_id) ?? [];
    list.push(item);
    mediaByDj.set(item.dj_id, list);
  }

  const active = (djs ?? []).filter((d) => d.status === "active").length;
  const host = (await headers()).get("host") ?? "opendecks.taverndenver.com";
  /* A walk-in's own profile link, while it still works. */
  const liveProfileLink = (dj: Record<string, unknown>) => {
    const token = dj.profile_token as string | null;
    const until = dj.profile_token_expires_at as string | null;
    return token && until && Date.parse(until) > now ? { link: `https://${host}/profile/${token}`, until } : null;
  };

  return (
    <AdminPage
      title="DJs"
      intro={
        season === CURRENT_SEASON
          ? "Everyone drawn this season. Edit changes a photo, links or bio; Post downloads their graphic."
          : "Season 1's roster, kept as the record."
      }
    >
      <SeasonSwitch
        path="/admin/djs"
        season={season}
        counts={{ [season]: djs?.length ?? 0, [otherSeason]: otherCount ?? 0 }}
        noun="DJs"
        note={`${active} live`}
      />

      {/* No "add a DJ by hand": Season 2 DJs come from a draw (which sets
          their season and voting window), and Season 1 is the record. */}

      <Panel padded={false}>
      <RosterList
        initialQuery={find}
        rows={(djs ?? []).map((dj) => {
          const w = votingWindow(
            dj.voting_opens_at as string | null,
            dj.voting_closes_at as string | null,
            now,
          );
          return {
            id: dj.id,
            name: dj.stage_name,
            slug: dj.slug,
            status: dj.status,
            haystack: [
              dj.stage_name,
              dj.slug,
              dj.real_name,
              dj.booking_email,
              dj.city,
              ...(dj.genres ?? []),
            ]
              .filter(Boolean)
              .join(" ")
              .toLowerCase(),
            node: (
            <RosterRow
              key={dj.id}
              djId={dj.id}
              djName={dj.stage_name}
              photoUrl={dj.photo_url}
              status={dj.status}
              ladderRank={dj.ladder_rank}
              signed={Boolean(dj.signed_agreement)}
              mediaCount={(mediaByDj.get(dj.id) ?? []).length}
              windowText={w.text}
              windowTone={w.tone}
              /* A finished season's DJs are the record: no deleting them and
                 no putting them back in the hat. Profile fixes stay open,
                 since their public pages are still up. */
              canDelete={isSuper && season === CURRENT_SEASON}
              kitToken={dj.kit_token as string | null}
              /* Undoing a draw, for the night that went wrong through nobody's
                 fault. It lives in the status menu, which is where somebody
                 taking a competitor off a week actually looks. */
              // Any drawn DJ this season, before or after their voting opens:
              // the confirmation says how many votes it removes first.
              canReturn={isSuper && season === CURRENT_SEASON && dj.status !== "draft"}
              voteCount={voteCountByDj.get(dj.id) ?? 0}
              moveNights={moveNights.filter((n) => n.id !== nightOfDj.get(dj.id))}
              statusLocked={season !== CURRENT_SEASON}
            >
              {(() => {
                const live = liveProfileLink(dj);
                if (live) {
                  return (
                    <div className="mt-6">
                      <ProfileLinkBox link={live.link} name={dj.stage_name} expiresAt={live.until} />
                    </div>
                  );
                }
                if (dj.signed_agreement || season !== CURRENT_SEASON) return null;
                return (
                  <form action={newProfileLink} className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-gold/40 bg-gold/[0.06] px-4 py-3">
                    <input type="hidden" name="dj_id" value={dj.id} />
                    <span className="min-w-0 flex-1 basis-56 text-[0.9375rem] text-bone">
                      No profile or signed agreement yet. Get a QR code for them to fill it in on their phone.
                    </span>
                    <SubmitButton pendingLabel="Making it…">Get a profile QR code</SubmitButton>
                  </form>
                );
              })()}
              {/* Absent until migration 0013 adds the token column. */}
              {dj.kit_token && (
                <KitLink token={dj.kit_token} djName={dj.stage_name} />
              )}
              <DjForm key={String(dj.updated_at ?? dj.id)} dj={dj} />

              <div className="mt-5 border-t border-bone/10 pt-4">
                <h3 className={H3}>
                  Media
                </h3>

                <ul className="mt-3 flex flex-col gap-2">
                  {(mediaByDj.get(dj.id) ?? []).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-bone/20 px-4 py-2.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm text-bone">
                        <span className="text-sm text-acid font-medium">
                          {item.kind}
                        </span>{" "}
                        {item.title ?? item.url}
                      </span>
                      <form action={deleteMedia}>
                        <input type="hidden" name="id" value={item.id} />
                        <InlineSubmit pendingLabel="removing…">remove</InlineSubmit>
                      </form>
                    </li>
                  ))}
                </ul>

                {/* Paste any link — the app works out the provider and embed id. */}
                <form action={addMedia} className="mt-4 flex flex-wrap gap-2">
                  <input type="hidden" name="dj_id" value={dj.id} />
                  <input
                    name="url"
                    required
                    placeholder="Paste a YouTube, Twitch, SoundCloud or Spotify link"
                    className={`${input} flex-1 min-w-[240px]`}
                  />
                  <input
                    name="title"
                    placeholder="Title (optional)"
                    className={`${input} w-48`}
                  />
                  <SubmitButton pendingLabel="Attaching…" className="px-5">
                    Attach
                  </SubmitButton>
                </form>
              </div>
            </RosterRow>
            ),
          };
        })}
      />
      </Panel>
    </AdminPage>
  );
}

type DjRow = {
  id: string;
  slug: string;
  stage_name: string;
  real_name: string | null;
  city: string;
  bio_short: string | null;
  bio_long: string | null;
  genres: string[];
  photo_url: string | null;
  /** The venue's own shot. Optional until migration 0017 has been run. */
  press_photo_url?: string | null;
  booking_email: string | null;
  socials: Record<string, string>;
  status: string;
  display_order: number;
  ladder_rank: number | null;
  /** Optional until migration 0004 has been run against the project. */
  signed_agreement?: boolean | null;
};

/*
 * Every field here is uncontrolled, set from `defaultValue`.
 *
 * That only applies when React first creates the input, so after a save the
 * server sends the updated row and the browser carries on showing what was
 * typed before it — the change really did save, the form just kept displaying
 * the old value, which reads as "I can't edit active DJs". The caller keys this
 * on `updated_at` so a save produces a genuinely new form.
 */
function DjForm({ dj }: { dj?: DjRow }) {
  return (
    <form action={upsertDj} className="mt-3 grid gap-3 sm:grid-cols-2">
      {dj && <input type="hidden" name="id" value={dj.id} />}

      <Field label="Stage name">
        <input name="stage_name" required defaultValue={dj?.stage_name} className={input} />
      </Field>
      <Field label="Real name" hint="Private, never shown publicly.">
        <input name="real_name" defaultValue={dj?.real_name ?? ""} className={input} />
      </Field>
      <Field label="Booking email" hint="Private.">
        <input name="booking_email" type="email" defaultValue={dj?.booking_email ?? ""} className={input} />
      </Field>
      <Field label="City">
        <input name="city" defaultValue={dj?.city ?? "Denver"} className={input} />
      </Field>
      <Field label="Genres" hint="Comma separated.">
        <input name="genres" defaultValue={dj?.genres?.join(", ")} className={input} />
      </Field>
      <Field
        label="Photo, theirs"
        hint="What the DJ sent in. JPEG, PNG or WebP."
      >
        <input
          name="photo_file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className={`${input} file:mr-3 file:rounded-full file:border-0 file:bg-smoke-2 file:px-3 file:py-1 file:text-xs file:text-bone`}
        />
        {/* The picture, not its filename.
            "Current: IMG_4821.jpg" tells whoever is replacing it nothing about
            which photograph they are about to overwrite. */}
        {dj?.photo_url && (
          <span className="mt-2 flex items-center gap-3">
            <Image
              src={dj.photo_url}
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 shrink-0 rounded-lg border border-bone/15 object-cover"
            />
            <span className="min-w-0">
              <span className="block truncate font-mono text-sm text-bone-dim">
                {dj.photo_url.split("/").pop()}
              </span>
              {/* Replacing was possible; removing was not, because the hidden
                  field below resubmits the existing URL on every save. */}
              <label className="mt-1 flex min-h-11 items-center gap-2 text-sm text-bone-dim">
                <input
                  type="checkbox"
                  name="photo_remove"
                  value="on"
                  className="h-3.5 w-3.5 accent-haze"
                />
                Remove this photo
              </label>
            </span>
          </span>
        )}
        <input type="hidden" name="photo_url" defaultValue={dj?.photo_url ?? ""} />
      </Field>

      {/* The venue's own shot, kept beside the DJ's rather than over it.
          Served watermarked; the master in storage stays clean. */}
      <Field
        label="Photo, ours"
        hint="Shot at The Warehouse. Shown first on their profile, with a watermark. Their own photo stays as the second image."
      >
        <input
          name="press_photo_file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className={`${input} file:mr-3 file:rounded-full file:border-0 file:bg-smoke-2 file:px-3 file:py-1 file:text-xs file:text-bone`}
        />
        {dj?.press_photo_url && (
          <span className="mt-1 block truncate font-mono text-sm text-acid">
            Current: {String(dj.press_photo_url).split("/").pop()}
          </span>
        )}
        <input
          type="hidden"
          name="press_photo_url"
          defaultValue={(dj?.press_photo_url as string) ?? ""}
        />
      </Field>

      <Field label="Short bio" hint="One line, shown on the card.">
        <input name="bio_short" maxLength={280} defaultValue={dj?.bio_short ?? ""} className={input} />
      </Field>
      {/* Every link, not just Instagram.
          The form used to render this one field while the save rebuilt the
          whole socials object from the form — so editing a DJ deleted their
          SoundCloud, Spotify, YouTube, TikTok and website. Paste a handle or a
          full URL; both are normalised the same way the sign-up form does it.
          Clearing a box removes that link. */}
      <Field label="Instagram" hint="Handle or full link.">
        <input name="social_instagram" defaultValue={dj?.socials?.instagram ?? ""} className={input} />
      </Field>
      <Field label="SoundCloud">
        <input name="social_soundcloud" defaultValue={dj?.socials?.soundcloud ?? ""} className={input} />
      </Field>
      <Field label="Spotify">
        <input name="social_spotify" defaultValue={dj?.socials?.spotify ?? ""} className={input} />
      </Field>
      <Field label="YouTube">
        <input name="social_youtube" defaultValue={dj?.socials?.youtube ?? ""} className={input} />
      </Field>
      <Field label="TikTok">
        <input name="social_tiktok" defaultValue={dj?.socials?.tiktok ?? ""} className={input} />
      </Field>
      <Field label="Twitch">
        <input name="social_twitch" defaultValue={dj?.socials?.twitch ?? ""} className={input} />
      </Field>
      <Field label="Website">
        <input name="social_website" defaultValue={dj?.socials?.website ?? ""} className={input} />
      </Field>

      <div className="sm:col-span-2">
        <Field label="Full bio">
          <textarea name="bio_long" rows={4} defaultValue={dj?.bio_long ?? ""} className={input} />
        </Field>
      </div>

      <div className="sm:col-span-2">
        <label className="flex items-start gap-3 rounded-lg border border-gold/30 bg-gold/[0.05] p-3">
          <input
            type="checkbox"
            name="signed_agreement"
            defaultChecked={dj?.signed_agreement ?? false}
            className="mt-0.5 h-4 w-4 shrink-0 accent-gold"
          />
          <span>
            <span className="block text-sm font-semibold text-gold">
              Signed agreement
            </span>
            <span className="mt-0.5 block text-sm leading-snug text-bone-dim">
              Tick once you have their paper form in hand (kept at the venue).
            </span>
          </span>
        </label>
      </div>

      {/* Status is changed from the menu on the DJ's row, not here; the
          save sends the current one back so it never changes by accident. */}
      <input type="hidden" name="status" value={dj?.status ?? "draft"} />

      {/* Rarely touched, and the words are the database's: folded away. */}
      <details className="sm:col-span-2 rounded-lg border border-bone/12">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-bone-dim hover:text-bone">
          Advanced
        </summary>
        <div className="grid gap-3 border-t border-bone/10 p-3 sm:grid-cols-3">
          <Field label="Web address name" hint={`Their page is /djs/${dj?.slug ?? "…"}. Changing it breaks old links.`}>
            <input name="slug" required defaultValue={dj?.slug} className={input} />
          </Field>
          <Field label="Order on the site" hint="Lower numbers show first.">
            <input type="number" name="display_order" defaultValue={dj?.display_order ?? 0} className={input} />
          </Field>
          <Field label="Rank" hint="Leave empty unless you rank DJs by hand.">
            <input type="number" name="ladder_rank" min={1} defaultValue={dj?.ladder_rank ?? ""} className={input} />
          </Field>
        </div>
      </details>

      <div className="sm:col-span-2">
        <SubmitButton pendingLabel="Saving…">
          {dj ? "Save changes" : "Add DJ"}
        </SubmitButton>
      </div>
    </form>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className={LABEL}>{label}</span>
      {children}
      {hint && <span className="text-sm text-bone-dim">{hint}</span>}
    </label>
  );
}
