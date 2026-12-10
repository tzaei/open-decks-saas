import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { createSupabaseAdminClient } from "./supabase/server";
import { knockoutBracket } from "./knockout-data";
import { roundThree } from "./round-three-data";
import { semiFinal, semiStanding } from "./semi-final-data";
import { laterStanding, roundOf16 } from "./later-rounds-data";
import { isPressRef, readPressOriginal } from "./storage";
import { formatNight, formatSetTime } from "./dates";
import type { PosterContent } from "./post-render";
import type { PostSize, PostTemplate } from "./post-templates";
import { renderable } from "./post-type";
import { getCopy } from "./copy";
import { CURRENT_SEASON } from "./signup-terms";
import { S2_BOARD_MAX, s2Sample } from "./post-s2-content";
import type { S2Dj } from "./post-s2";

/**
 * Turning live competition data into a poster.
 *
 * Kept apart from the drawing so the renderer stays a pure function of its
 * content: the same spec always produces the same picture, whether it came from
 * the database or a test. It also means a post can never quietly go stale —
 * standings and line-ups are read at the moment the image is made.
 */

const TICKER = "Every Wednesday at The Warehouse";

/**
 * Where a post sends people.
 *
 * The competition's own subdomain rather than the venue's front page: someone
 * who scans a poster wants the draw, the standings and the vote, not the food
 * menu.
 *
 * Deliberately not `NEXT_PUBLIC_SITE_URL`. That one is where the app is *served*
 * from — today a vercel.app address, and it drives link previews and the links
 * inside verification emails, so pointing it at a domain that doesn't resolve
 * yet would break both. This is what a poster *prints*, which can name the
 * address people will type long before DNS catches up.
 */
const SITE = (process.env.NEXT_PUBLIC_POSTER_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "")
  .replace(/^https?:\/\//, "")
  .replace(/\/+$/, "");

/**
 * Fetches a DJ photo and inlines it.
 *
 * Bounded deliberately: a poster is not worth hanging a request on, and the URL
 * comes from the admin panel rather than from us, so it gets a timeout, a size
 * ceiling, and a content-type check before it goes anywhere near the renderer.
 */
/**
 * Photos already pulled down, kept for the life of the instance.
 *
 * A competitor's photo does not change between one poster and the next, but
 * every render was fetching it from Supabase Storage and base64-ing it again —
 * once per layout, per shape, per request. Five layouts and two shapes is ten
 * downloads of the same JPEG to draw the same face. Bounded, because a warm
 * instance serving a busy night should not accumulate the whole roster.
 */
const photoCache = new Map<string, string | null>();
const PHOTO_CACHE_MAX = 24;

/**
 * Which photograph a poster request is asking for.
 *
 * A `p<uuid>` is one specific row in the gallery — the share panel offers one
 * button per photograph, so it addresses them by id and a poster stays on the
 * shot somebody picked even after a newer one arrives and takes the lead.
 * `own` and `press` keep their old meanings for links already in the world,
 * and anything unresolvable falls back to whichever photograph exists rather
 * than rendering an empty frame.
 */
async function photoRef(
  djId: string | undefined,
  which: string,
  dj: { photo_url?: string | null; press_photo_url?: string | null } | null,
): Promise<string | null> {
  const byId = /^p([0-9a-f-]{36})$/i.exec(which);
  if (byId && djId) {
    const { data } = await createSupabaseAdminClient()
      .from("dj_photos")
      .select("ref")
      .eq("id", byId[1]!)
      .eq("dj_id", djId)
      .maybeSingle();
    if (data?.ref) return data.ref as string;
  }
  return (
    (which === "own"
      ? dj?.photo_url ?? dj?.press_photo_url
      : dj?.press_photo_url ?? dj?.photo_url) ?? null
  );
}

async function inlinePhoto(url: string | null): Promise<string | null> {
  if (!url) return null;
  if (photoCache.has(url)) return photoCache.get(url)!;

  const inlined = await readPhoto(url);

  // Oldest out first. Map keeps insertion order, so the first key is the
  // least recently added.
  if (photoCache.size >= PHOTO_CACHE_MAX) {
    const oldest = photoCache.keys().next().value;
    if (oldest !== undefined) photoCache.delete(oldest);
  }
  photoCache.set(url, inlined);
  return inlined;
}

async function readPhoto(url: string): Promise<string | null> {
  try {
    // The venue's originals are not fetchable — they live in a private bucket
    // and come back through the service role.
    if (isPressRef(url)) {
      const original = await readPressOriginal(url);
      if (!original) return null;
      return `data:${original.contentType};base64,${original.bytes.toString("base64")}`;
    }
    if (url.startsWith("/")) {
      const file = join(process.cwd(), "public", url.replace(/^\/+/, ""));
      const buf = await readFile(file);
      const type = url.endsWith(".svg") ? "image/svg+xml" : "image/png";
      return `data:${type};base64,${buf.toString("base64")}`;
    }
    if (!/^https:\/\//.test(url)) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > 6_000_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export type PosterRequest = {
  template: PostTemplate;
  size: PostSize;
  subject?: string | null;
  /** Which designed arrangement to draw. Same number in, same poster out. */
  variant?: number;
  /**
   * Which photograph to build it from — the venue's shot or the DJ's own.
   *
   * Deliberately unwatermarked either way. A poster is the thing we *want*
   * copied: it is duotoned, typeset over, and carries the wordmark already,
   * so there is no clean photograph inside it to lift and nothing a lattice
   * would protect that the design hasn't protected already.
   */
  /**
   * `press` and `own` are the old two-slot names, kept because links carrying
   * them are already out there. A `p<uuid>` names one photograph in the
   * competitor's gallery, which is how the share panel asks now that a DJ has
   * more than two.
   */
  photo?: string;
};

async function buildPoster(req: PosterRequest): Promise<PosterContent> {
  const { template, size, subject, variant = 0, photo = "press" } = req;
  const supabase = createSupabaseAdminClient();

  const base = {
    template,
    size,
    url: SITE,
    ticker: TICKER,
    variant,
    footnote: "",
    eyebrow: "",
    headline: "",
  } satisfies PosterContent;

  if (template === "dj" && subject) {
    const { data: dj } = await supabase
      .from("djs")
      .select("stage_name, city, genres, bio_short, photo_url, press_photo_url, slug")
      .eq("id", subject)
      .maybeSingle();

    /*
     * The chip looks forward, not back.
     *
     * "Week 3 · #1" was the right badge while the OPEN DECKS weeks were the
     * competition, and the standings read that produced it lived here for that
     * reason. The weeks are over. A poster somebody puts on their story this
     * week is an invitation to a night, so the chip carries the date that gets
     * a person into the room and nothing else.
     *
     * Short on purpose: the eyebrow and the chip share one line, and the room
     * they have was sized for "VOTE TODAY" beside "WEEK 3 · #1".
     */
    /*
     * The night they are actually on next, off the bracket.
     *
     * A poster is an invitation, so the chip has to carry the Wednesday the
     * person sharing it is playing. It used to name their challenger night,
     * which was right until those were played and then quietly went blank for
     * everybody. The bracket knows which of the two knockout nights each
     * competitor is drawn on, so that is where the date comes from, and a
     * competitor who is no longer in it gets no date rather than a wrong one.
     */
    const bracket = await knockoutBracket();
    const theirNight = bracket.nights.find((n) =>
      n.matches.some((m) => m.top.id === subject || m.bottom.id === subject),
    );

    /*
     * Once their match is published, the date moves on with them.
     *
     * The chip used to stay on the night they were drawn for, so the morning
     * after, every competitor still in was sharing an invitation to a night
     * already played, and everybody knocked out was sharing one to a night
     * they were no longer in. Read from the published result only, the same
     * gate the bracket and the profile use, so no poster gets ahead of the
     * board.
     */
    const result = theirNight?.results[subject];
    const stillIn = result?.advanced === true || result?.saved === true;
    let knockedOut = result?.advanced === false && !result?.saved;

    let chipIso: string | null = theirNight?.startsAt ?? null;
    // The word above the name: the round they are in now.
    const eyebrow = "Knockouts";
    if (stillIn) {
      /*
       * The night they actually play next. For most of the field that is
       * Round Three; the three with a bye skip it, so their poster carries
       * the round after instead of inviting people to a night they sit out.
       *
       * Once their Round Three match is published it moves on again: a win
       * or a save carries the semi-final date, a loss carries none.
       */
      const round3 = await roundThree();
      const bye = round3?.byes.some((b) => b.id === subject) ?? false;
      const r3 = round3?.results[subject];
      const r3Through = r3?.advanced === true || r3?.saved === true;
      const r3Out = r3?.advanced === false && !r3?.saved;
      if (r3Out) {
        knockedOut = true;
        chipIso = null;
      } else if (bye || r3Through) {
        /*
         * In the October 7 knockout. Once its result is public it moves on
         * once more: anybody through carries the next night's date, anybody
         * out carries none.
         */
        const semi = await semiFinal();
        const where = semiStanding(semi, subject);
        const r16Where = where === "second" || where === "final" ? laterStanding(await roundOf16(), subject) : null;
        if (r16Where === "out") {
          knockedOut = true;
          chipIso = null;
        } else if (where === "second" || where === "final") {
          // Deferred to the play-off: their next night is the one after the
          // Round of 16, not tonight.
          const deferredTo = r16Where === "deferred" ? (await roundOf16())?.nextOn : null;
          const { data: after } = await supabase
            .from("events")
            .select("starts_at")
            .eq("hidden", false)
            .neq("status", "cancelled")
            .gt("starts_at", new Date().toISOString())
            .order("starts_at")
            .limit(2);
          chipIso = ((deferredTo ? after?.[1] : after?.[0])?.starts_at as string | undefined) ?? null;
        } else if (where === "out") {
          knockedOut = true;
          chipIso = null;
        } else {
          const { data: tonight } = await supabase
            .from("events")
            .select("starts_at")
            .eq("label", "Knockout Round Four")
            .maybeSingle();
          chipIso = (tonight?.starts_at as string | undefined) ?? null;
        }
      } else {
        const { data: next } = await supabase
          .from("events")
          .select("starts_at")
          .eq("label", "Knockout Round Three")
          .maybeSingle();
        chipIso = (next?.starts_at as string | undefined) ?? null;
      }
    } else if (knockedOut) {
      chipIso = null;
    }

    const chip = chipIso
      ? new Date(chipIso)
          .toLocaleDateString("en-US", {
            timeZone: "America/Denver",
            weekday: "short",
            month: "short",
            day: "numeric",
          })
          .replace(/,/g, "")
      : null;

    const genres = (dj?.genres ?? []).slice(0, 2).join(" / ");
    return {
      ...base,
      /*
       * Was "Vote today", then "Be there". Nothing is voted on from the
       * challenger nights onward, and "be there" was an instruction where the
       * round itself is the more interesting word: a knockout is a thing
       * people want to watch, and naming it sells the night better than asking
       * somebody to attend one.
       *
       * One word rather than "Knockout rounds". The eyebrow and the date share
       * a single line and the layout was drawn around "VOTE TODAY"; anything
       * longer has form, and "Come see them play" beside "Challenger Week 1"
       * once printed straight over the venue logo.
       */
      eyebrow,
      headline: dj?.stage_name ?? "DJ",
      subhead: dj?.bio_short ?? undefined,
      detail: [dj?.city, genres].filter(Boolean).join(" · ") || undefined,
      chip,
      // Only a real photograph. The site's generated "photo pending"
      // placeholder is a flat shape — duotoned into the record label it reads
      // as a colored smear, where the DJ's initials read as a label.
      //
      // Falls back to whichever one exists, so asking for a picture the DJ
      // doesn't have returns their poster rather than an empty frame.
      photo: await inlinePhoto(await photoRef(subject, photo, dj)),
      // An eliminated competitor's poster is a keepsake, not an invitation:
      // asking people to bring their friends to a night they are not playing
      // is the one thing it must not say.
      footnote: knockedOut
        ? "OPEN DECKS · The Warehouse, Denver"
        : "Judged in the room. Bring your people.",
    };
  }

  if (template === "night" && subject) {
    const { data: event } = await supabase
      .from("events")
      .select("label, tagline, starts_at, doors_at, round_number, room")
      .eq("id", subject)
      .maybeSingle();
    const doors = event?.doors_at ?? event?.starts_at;
    return {
      ...base,
      eyebrow: event ? formatNight(event.starts_at) : "Wednesday",
      headline: event?.label ?? "Open Decks",
      subhead: event?.tagline ?? undefined,
      detail: doors ? `Doors ${formatSetTime(doors)}` : undefined,
      chip: event?.round_number
        ? `Week ${String(event.round_number).padStart(2, "0")}`
        : null,
      ghost: event?.round_number ? String(event.round_number).padStart(2, "0") : null,
      footnote: `${event?.room ?? "The Warehouse"} · Blake Street, Denver`,
    };
  }

  if (template === "standings") {
    /*
     * Where the field stands now, not where the vote weeks left it.
     *
     * Before the Semi-Final is called: the top seeds going into it, which is
     * the order the knockouts produced. Once the top six are published, the
     * six going to the Final, highest score first. No totals on either; the
     * board carries those.
     */
    const semi = await semiFinal();
    const finalists = (semi?.second?.seeds ?? [])
      .filter((s) => semi!.finalistIds.includes(s.id))
      .sort(
        (a, b) =>
          (semi!.second!.results[b.id]?.total ?? 0) - (semi!.second!.results[a.id]?.total ?? 0),
      );

    if (finalists.length > 0) {
      return {
        ...base,
        eyebrow: "Through to the Final",
        headline: `The final ${["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][finalists.length] ?? finalists.length}`,
        rows: finalists.map((s, i) => ({ rank: i + 1, name: s.stageName })),
        footnote: `${semi?.nextOn ?? "The Final"} · The Warehouse`,
      };
    }

    return {
      ...base,
      eyebrow: semi ? `Semi-Final · ${semi.label.replace(/^\w+, /, "")}` : "The knockouts",
      headline: "Top seeds",
      rows: (semi?.seeds ?? []).slice(0, 5).map((s) => ({ rank: s.seed, name: s.stageName })),
      footnote: "Head to head. Win twice and you are in the Final.",
    };
  }

  if (template === "prize") {
    // The season's own words, as staff set them in Admin → Content, so the
    // poster can never advertise a prize the season isn't offering.
    const t = await getCopy();
    return {
      ...base,
      centered: true,
      headline: "Open Decks",
      script: t("s2.hero_season"),
      subhead: "Best DJ in Denver",
      // The amount and its terms travel together, always. See brand/PLAN.md.
      prize: {
        label: "Grand prize",
        amount: t("s2.hero_prize"),
        terms: t("s2.hero_prize_terms"),
      },
      footnote: t("s2.hero_when"),
    };
  }

  /*
   * How many judged Wednesdays are still to come, so the line is never wrong
   * the morning after one. Counted from the start of tonight, so it still says
   * tonight is one of them while the doors are open.
   */
  const { data: ahead } = await supabase
    .from("events")
    .select("label")
    .eq("hidden", false)
    .neq("status", "cancelled")
    .gte("starts_at", new Date(Date.now() - 12 * 3600_000).toISOString());
  const left = ahead?.length ?? 0;
  const WORDS = ["", "One", "Two", "Three", "Four", "Five"];

  return {
    ...base,
    centered: true,
    eyebrow:
      left > 1 ? `${WORDS[left] ?? left} Wednesdays left` : left === 1 ? "The Final Remix" : "Season one",
    headline: "Be there",
    subhead: "Judged in the room. Bring the crowd.",
    footnote: "The Warehouse · Denver",
  };
}

/**
 * Every string on a poster, reduced to glyphs the fonts actually have.
 *
 * Applied once here rather than at each of the five templates' return sites,
 * so a template added later cannot forget it — and so a competitor who signs
 * up next week with emoji in their bio gets a clean poster without anyone
 * noticing the problem first.
 *
 * All three shipped faces cover an identical glyph set, which is checked
 * rather than assumed, so a single pass is sound regardless of which face a
 * given field is set in.
 */
export async function resolvePoster(req: PosterRequest): Promise<PosterContent> {
  const seasonTwo = await seasonTwoPoster(req);
  if (seasonTwo) return seasonTwo;

  const content = await buildPoster(req);
  const clean = (v: string | null | undefined) =>
    typeof v === "string" ? renderable(v, "display") : v;

  return {
    ...content,
    eyebrow: clean(content.eyebrow) ?? "",
    headline: clean(content.headline) ?? "",
    subhead: clean(content.subhead) || undefined,
    detail: clean(content.detail) || undefined,
    chip: clean(content.chip) || null,
    footnote: clean(content.footnote) ?? "",
    ticker: clean(content.ticker) || undefined,
  };
}

/**
 * Season 2's posters, or null when this request is a Season 1 one.
 *
 * A DJ post follows the competitor: a Season 1 DJ keeps the record-label
 * look (their profile is the archive now and its share links are already out
 * there), a Season 2 DJ gets the neon sign. Every other template follows the
 * current season, because "the prize" or "the board" means this season's.
 *
 * Evergreen by design (see post-s2-content.ts): who is on a poster is read
 * live, but no date, time or voting state ever is, so a post makes sense
 * whenever it goes up.
 */
async function seasonTwoPoster(req: PosterRequest): Promise<PosterContent | null> {
  const { template, size, subject, photo = "press" } = req;
  const supabase = createSupabaseAdminClient();

  let subjectDj: S2Dj | null = null;
  if (template === "dj" && subject) {
    const { data: dj } = await supabase
      .from("djs")
      .select("id, stage_name, photo_url, press_photo_url, season")
      .eq("id", subject)
      .maybeSingle();
    if (!dj || (dj.season ?? 1) < 2) return null;
    subjectDj = {
      name: renderable(dj.stage_name ?? "", "neon").trim() || "Open Decks",
      photo: await inlinePhoto(await photoRef(subject, photo, dj)),
    };
  } else if (CURRENT_SEASON < 2) {
    return null;
  }

  const t = await getCopy();
  const s2 = s2Sample(template, size, {
    dj: subjectDj,
    djs: template === "standings" ? await seasonBoard(CURRENT_SEASON) : [],
    prize: renderable(t("s2.hero_prize"), "display"),
    season: renderable(t("s2.hero_season"), "script"),
    url: SITE,
  });

  return {
    template,
    size,
    url: SITE,
    eyebrow: "",
    headline: subjectDj?.name ?? "Open Decks",
    footnote: "",
    s2,
  };
}

/**
 * This season's competitors for "On the board", up to eight, with photos.
 *
 * Newest draw first while everyone is level, so the board fills like the
 * draws did; once scores separate, by score, ties still newest first. Only
 * the order uses the scores; no number is printed.
 */
async function seasonBoard(season: number): Promise<S2Dj[]> {
  const supabase = createSupabaseAdminClient();
  const [{ data: djs }, { data: scores }] = await Promise.all([
    supabase
      .from("djs")
      .select("id, stage_name, photo_url, press_photo_url, default_photo_id, entered_at, created_at")
      .eq("season", season)
      .eq("status", "active"),
    supabase.from("standings").select("id, score").eq("season", season),
  ]);
  const score = new Map((scores ?? []).map((s) => [s.id as string, Number(s.score ?? 0)]));
  const ranked = new Set(score.values()).size > 1;
  const drawn = (d: { entered_at?: string | null; created_at?: string | null }) =>
    Date.parse(d.entered_at ?? d.created_at ?? "") || 0;

  const chosen = [...(djs ?? [])]
    .sort(
      (a, b) =>
        (ranked ? (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0) : 0) || drawn(b) - drawn(a),
    )
    .slice(0, S2_BOARD_MAX);

  return Promise.all(
    chosen.map(async (d) => ({
      name: renderable(d.stage_name ?? "", "neon").trim() || "DJ",
      photo: await inlinePhoto(
        await photoRef(d.id, d.default_photo_id ? `p${d.default_photo_id}` : "press", d),
      ),
    })),
  );
}
