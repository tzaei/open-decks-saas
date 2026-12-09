import Link from "next/link";

import {
  SURVIVOR_COPY,
  type KnockoutNight,
  type PublicResult,
} from "@/lib/knockout-data";
import {
  CALL_TIME,
  TIER_LABEL,
  placeLabel,
  type Seeded,
} from "@/lib/knockout-bracket";
import { thumbUrl } from "@/lib/thumb";

/**
 * The knockout round, drawn as a bracket rather than listed as fixtures.
 *
 * A list of thirty-one pairings is accurate and tells a competitor nothing
 * about the shape they are in. A bracket does: two names, a rule joining them,
 * one line leaving it. Everyone has seen one, so nothing has to be explained,
 * and the empty slot on the right says what is at stake without a sentence
 * about it.
 *
 * The slot stays empty on purpose. Nothing has been played, and a bracket that
 * guessed at winners would be the most confident wrong thing on the site.
 *
 * Both nights are one round. The split is room capacity, not progress, so the
 * two are drawn identically and neither is called a round of its own.
 */

const TIER_TONE: Record<Seeded["tier"], string> = {
  challenger1: "text-gold",
  challenger2: "text-haze",
  direct: "text-acid",
};

const TIER_RULE: Record<Seeded["tier"], string> = {
  challenger1: "bg-gold",
  challenger2: "bg-haze",
  direct: "bg-acid",
};

/**
 * What a bracket row needs to know about a competitor.
 *
 * Narrower than `Seeded` so a later round can use the same row: Round Three's
 * field has a seed and a tier but no challenger placing of its own, and passes
 * its own small line through `meta` instead.
 */
export type BracketDj = Pick<Seeded, "id" | "stageName" | "slug" | "photoUrl" | "tier" | "seed"> &
  Partial<Pick<Seeded, "rankInTier" | "tierField">>;

export function Competitor({
  dj,
  result,
  meta,
  hideSeed = false,
}: {
  dj: BracketDj;
  /** Only ever set once staff have published the match. */
  result?: PublicResult;
  /** The small line under the name. Defaults to their tier and placing. */
  meta?: string;
  /** For a list with no order to it, like a play-off. */
  hideSeed?: boolean;
}) {
  /*
   * Lost, but not gone.
   *
   * A saved competitor lost their match, so the match reads as lost, and they
   * are not out. Nothing on their row may say otherwise: no strikethrough, no
   * grey, no dimmed photograph.
   */
  const saved = result?.saved === true;
  const out = result?.advanced === false && !saved;
  const through = result?.advanced === true;

  return (
    <div
      className={`relative flex items-center gap-2.5 px-2.5 py-2 sm:gap-3 sm:px-3 ${
        out ? "bg-smoke/60" : "bg-smoke"
      } ${saved ? "still-in-gold" : ""}`}
    >
      {/* The tier as a stripe down the edge rather than a badge on the row.
          Thirty-one cards of badges is a page of badges; a rule reads as
          structure and takes no width. */}
      <span
        aria-hidden="true"
        className={`h-9 w-[3px] shrink-0 rounded-full ${TIER_RULE[dj.tier]}`}
      />

      {!hideSeed && (
        <span className="w-6 shrink-0 text-center font-mono text-[0.7rem] tabular-nums text-bone-dim">
          {dj.seed > 0 ? dj.seed : "·"}
        </span>
      )}

      <span
        className={`relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-basement ${
          through
            ? "border-2 border-acid"
            : saved
              ? "border-2 border-gold"
              : "border border-smoke-2"
        } ${out ? "opacity-40 grayscale" : ""}`}
      >
        {dj.photoUrl && (
          /*
           * A plain img, not next/image.
           *
           * These already skip the optimizer, so `Image` was contributing
           * nothing but the `?dpl=` deployment stamp it appends, which changes
           * on every deploy and therefore busts the browser cache for all
           * sixty faces every time anything ships. On a night when the site is
           * deployed eight times that is eight full reloads of the board.
           */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbUrl(dj.photoUrl)!}
            alt=""
            width={32}
            height={32}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover object-[50%_28%]"
          />
        )}
      </span>

      <span className="min-w-0 flex-1">
        <Link
          href={`/djs/${dj.slug}`}
          className={`block truncate text-[0.9rem] hover:text-gold ${
            through || saved
              ? "font-bold text-bone"
              : out
                ? "font-medium text-bone-dim line-through decoration-bone-dim/50"
                : "font-medium text-bone"
          }`}
        >
          {dj.stageName}
        </Link>
        <span
          className={`mt-0.5 block truncate font-mono text-[0.5rem] uppercase tracking-[0.12em] ${TIER_TONE[dj.tier]}`}
        >
          {meta ??
            (dj.rankInTier && dj.tierField
              ? `${TIER_LABEL[dj.tier]} · ${placeLabel(dj as Seeded)}`
              : TIER_LABEL[dj.tier])}
        </span>
      </span>

      {/* Their number for the night, once it is published. Nothing at all
          before that, rather than a dash that reads as a score of zero. */}
      {result && (
        <span className="shrink-0 text-right">
          {result.total !== null && (
            <span
              className={`block font-mono text-[0.95rem] font-bold tabular-nums ${
                out ? "text-bone-dim/60" : "text-gold"
              }`}
            >
              {result.total}
            </span>
          )}
          {through && (
            <span className="block font-mono text-[0.5rem] font-bold uppercase tracking-[0.14em] text-acid">
              Through
            </span>
          )}
          {saved && (
            <span className="block font-mono text-[0.5rem] font-bold uppercase tracking-[0.14em] text-gold">
              Saved
            </span>
          )}
          {out && (
            <span className="block font-mono text-[0.5rem] uppercase tracking-[0.14em] text-bone-dim">
              Out
            </span>
          )}
        </span>
      )}
    </div>
  );
}

export function BracketMatch({
  match,
  results,
  metaFor,
  label = "Match",
  winnerSlot = true,
}: {
  match: { number: number; top: BracketDj; bottom: BracketDj; movedBecause?: string };
  results: KnockoutNight["results"];
  /** The small line under each name, for rounds that are not the first. */
  metaFor?: (dj: BracketDj) => string;
  /** "Match", or "Pairing" on a night the pair does not decide anything. */
  label?: string;
  /**
   * The slot the winner takes. Off for the Semi-Final, where the top six
   * scores go through whoever they were paired with, so a pair can send two
   * people through or none and a single winner's slot would be a lie.
   */
  winnerSlot?: boolean;
}) {
  const top = results[match.top.id];
  const bottom = results[match.bottom.id];
  const winner =
    top?.advanced === true ? match.top : bottom?.advanced === true ? match.bottom : null;

  return (
    <li className="flex items-stretch">
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 font-mono text-[0.5rem] uppercase tracking-[0.16em] text-bone-dim">
          {label} {match.number}
          {match.movedBecause && (
            <span className="text-gold"> &middot; {match.movedBecause}</span>
          )}
        </p>

        <div className="overflow-hidden rounded-lg border border-smoke-2 bg-smoke-2">
          <div className="flex flex-col gap-px">
            <Competitor dj={match.top} result={top} meta={metaFor?.(match.top)} />
            <Competitor dj={match.bottom} result={bottom} meta={metaFor?.(match.bottom)} />
          </div>
        </div>
      </div>

      {/*
        The bracket itself: a rule down the pair, a stub out of the middle, and
        the slot the winner takes. Drawn with borders rather than an SVG so it
        reflows with the cards instead of being a picture pinned beside them.

        Hidden on a phone, where there is no width for a connector and the two
        stacked names already read as a pair.
      */}
      {winnerSlot && (<>
      <div
        aria-hidden="true"
        className="relative ml-2 hidden w-14 shrink-0 self-end sm:block"
        style={{ height: "calc(100% - 1.15rem)" }}
      >
        <span className="absolute bottom-0 left-0 top-0 w-1/2 rounded-r-md border-y border-r border-bone/20" />
        <span className="absolute right-0 top-1/2 h-px w-1/2 bg-bone/20" />
        <span className="absolute right-0 top-1/2 h-1.5 w-1.5 -translate-y-1/2 translate-x-1/2 rounded-full bg-bone/25" />
      </div>

      {/*
        Who came out of the match, with their face on it.

        The slot used to hold a name in a small pill, the same size as the two
        names feeding into it, so the one competitor still standing looked no
        different from the one who is not. A square portrait, larger than the
        thumbnails in the rows, is the only thing on the card that grows when
        you win it.

        Square rather than round on purpose: the rows are circles, and the
        winner should not read as a third row.
      */}
      <div className="ml-1 hidden w-24 shrink-0 items-center self-center lg:flex">
        {winner ? (
          <Link
            href={`/djs/${winner.slug}`}
            className="group/win w-full rounded-lg border border-acid/50 bg-acid/[0.10] p-1.5 text-center transition-colors hover:border-acid"
          >
            <span className="relative block aspect-square w-full overflow-hidden rounded-md bg-basement">
              {winner.photoUrl && (
                // Same reasoning as the row thumbnails above.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={thumbUrl(winner.photoUrl, 200)!}
                  alt=""
                  width={200}
                  height={200}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover object-[50%_25%] transition-transform duration-300 group-hover/win:scale-[1.04]"
                />
              )}
            </span>
            <span className="mt-1.5 block truncate font-mono text-[0.5rem] font-bold uppercase tracking-[0.12em] text-acid">
              {winner.stageName}
            </span>
          </Link>
        ) : (
          <span className="w-full rounded-lg border border-dashed border-bone/20 px-2 py-2 text-center font-mono text-[0.5rem] uppercase tracking-[0.14em] text-bone-dim">
            Advances
          </span>
        )}
      </div>
      </>)}
    </li>
  );
}

/**
 * The survivor sets.
 *
 * Sits under the night rather than inside the grid, because it is not a
 * fixture the draw produced: it is a call the panel made after the matches
 * were over. Putting it in the grid would have meant drawing connectors into a
 * round that has not been drawn yet.
 *
 * Every name here also carries a gold ring on its own match card above, so the
 * two readings agree: you can find somebody by scanning the bracket for their
 * match, or by reading the list.
 */
function SurvivorSets({ night }: { night: KnockoutNight }) {
  return <SurvivorSetsList survivors={night.survivors} results={night.results} />;
}

/**
 * The survivor sets block on its own, so Round Three can show its saves the
 * same way the first two nights did.
 */
export function SurvivorSetsList({
  survivors,
  results,
  metaFor,
}: {
  survivors: BracketDj[];
  results: Record<string, PublicResult>;
  metaFor?: (dj: BracketDj) => string;
}) {
  if (survivors.length === 0) return null;

  return (
    <div className="mt-14 border-t border-smoke-2 pt-10 sm:mt-16">
      <p className="label-mono text-center text-gold">Not everybody who lost is gone</p>

      <h3 className="mt-3 text-center font-display text-[clamp(1.8rem,6vw,2.8rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
        Survivor Sets
      </h3>

      {/* Wide enough to hold the line on a desktop, and balanced so that when
          it does wrap on a narrow screen it breaks in the middle rather than
          dropping a single orphaned word onto its own line. */}
      <p className="mx-auto mt-4 max-w-[66ch] text-center text-sm leading-relaxed text-bone-dim [text-wrap:balance]">
        {SURVIVOR_COPY}
      </p>

      <div className="mx-auto mt-8 max-w-xl rounded-xl border border-gold/45 bg-gold/[0.06] p-4">
        <p className="font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-gold">
          Saved &middot; advancing
        </p>

        <ul className="mt-3 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
          {survivors.map((dj) => (
            <li key={dj.id}>
              <Competitor dj={dj} result={results[dj.id]} meta={metaFor?.(dj)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function KnockoutBracket({ nights }: { nights: KnockoutNight[] }) {
  const playing = nights.filter((n) => n.matches.length > 0);
  if (playing.length === 0) return null;

  const total = playing.reduce((n, x) => n + x.matches.length, 0);

  return (
    <section
      id="knockouts-one-and-two"
      className="relative mx-auto w-full max-w-5xl px-5 py-12 sm:py-16"
    >
      <p className="label-mono text-center text-gold">
        One round &middot; two nights &middot; {total} matches
      </p>

      <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
        The Knockouts
      </h2>

      {/* No count of judges. The panel is the venue's business and naming a
          number invites somebody to audit it on the night. */}
      <p className="mx-auto mt-5 max-w-[60ch] text-center text-sm leading-relaxed text-bone-dim">
        Head to head. Ten minutes each, scored by the judges and by the energy
        in the room. The top seed draws the bottom seed and it works inward from
        there, so finishing well earned a kinder first match. Win and you go
        through. Lose and your run ends that night.
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-2 rounded-sm bg-gold" />
          Challenger Week 1
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-2 rounded-sm bg-haze" />
          Challenger Week 2
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-2 rounded-sm bg-acid" />
          Straight to the knockouts
        </span>
      </div>

      {playing.map((night, i) => (
        <div key={night.night} className={i > 0 ? "mt-14 sm:mt-16" : "mt-12"}>
          <div className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 border-t border-smoke-2 pt-8">
            <h3 className="font-display text-[clamp(1.5rem,5vw,2.1rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
              {night.label}
            </h3>
            <p className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-gold">
              {night.when}
            </p>
          </div>

          <p className="mt-2 text-center font-mono text-[0.6rem] uppercase tracking-[0.14em] text-bone-dim">
            {night.matches.length} matches &middot;{" "}
            {night.matches.length * 2} competitors
          </p>

          {/* Doors are for the room. This line is for the people playing, and
              a night this full only runs if they are in before it opens. */}
          <p className="mt-2 flex justify-center">
            <span className="rounded-full border border-gold/45 bg-gold/[0.08] px-4 py-1.5 font-mono text-[0.6rem] font-bold uppercase tracking-[0.14em] text-gold">
              DJs, please arrive by {CALL_TIME}
            </span>
          </p>

          <ol className="mt-7 grid gap-x-8 gap-y-5 lg:grid-cols-2">
            {night.matches.map((m) => (
              <BracketMatch key={m.number} match={m} results={night.results} />
            ))}
          </ol>

          {/* Directly under the night it came out of, not at the foot of the
              page. Both calls follow from matches in this grid, and a reader
              who has just found a name struck through here should not have to
              scroll past a whole other night to learn it is not over. */}
          <SurvivorSets night={night} />
        </div>
      ))}
    </section>
  );
}
