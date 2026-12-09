import Image from "next/image";

import type { Copy } from "@/lib/copy";

/**
 * The sponsors, pressed onto their own records.
 *
 * A logo has to go somewhere, and every obvious answer — a banner, a footer
 * strip — reads as an advert bolted onto the design. A record label is the one
 * surface in this system where a company name genuinely belongs on a deck, so
 * each sponsor gets a pressing of their own.
 *
 * Two details do the real work:
 *
 * The label stock is chosen per sponsor rather than fixed. Supplied artwork is
 * either light or dark, never both, and one tone would make a mark vanish —
 * which is what happened with White Claw's color version on the dark. Both are
 * white knockouts now so both sit on the dark stock, but the choice stays
 * per-sponsor because the next logo to arrive may not be.
 *
 * The vinyl turns; the label does not. Physically that is nonsense, but a
 * rotating logo is an unreadable logo, and no sponsor would sign off on their
 * mark tumbling. The motion belongs to the record, not to their brand.
 */

type Sponsor = {
  key: string;
  name: string;
  src: string;
  /** Natural proportions of the trimmed artwork. */
  width: number;
  height: number;
  /** Which label stock the mark needs to read against. */
  tone: "light" | "dark";
  /** How much of the label the mark fills, as a percentage. */
  fill: number;
};

const SPONSORS: Sponsor[] = [
  {
    key: "aspen-vodka",
    name: "Aspen Vodka",
    src: "/sponsors/aspen-vodka.png",
    width: 396,
    height: 164,
    // White type, so it needs the dark stock.
    tone: "dark",
    fill: 70,
  },
  {
    key: "white-claw",
    name: "White Claw",
    src: "/sponsors/white-claw.png",
    width: 300,
    height: 298,
    // The white knockout version. Every mark here is white, so they all sit on
    // the same dark stock — matching pressings rather than a mismatched set.
    tone: "dark",
    fill: 78,
  },
  {
    key: "flecha-azul",
    name: "Flecha Azul",
    src: "/sponsors/flecha-azul.png",
    // Square, because the artwork was re-canvassed to sit inside a circle.
    //
    // The supplied lockup is a sunburst over a wordmark over a strapline. The
    // strapline is dropped — at label size it was an illegible smudge, and it is
    // a claim line rather than part of the mark. What remains is centered on its
    // own smallest enclosing circle rather than on its bounding box: the widest
    // ink is the wordmark, which sits well below the middle, so a box-centered
    // fit wasted its whole top corner and pushed the sunburst out past the gold
    // ring. Re-centring buys about 9% more logo inside the same label.
    width: 1190,
    height: 1190,
    tone: "dark",
    // With the artwork inscribed in its own canvas this is now literally the
    // share of the label the mark spans — matched to White Claw's, so the three
    // pressings carry the same visual weight.
    fill: 88,
  },
];

/**
 * The signal running through them.
 *
 * A spectrum rather than a sine: a dense field of mirrored vertical bars, so the
 * pair reads as two pressings on the same signal path rather than two logos set
 * side by side. A smooth curve was too decorative and too even — real audio is
 * spiky and comes in bursts, and that is what makes this read as sound instead
 * of as a squiggle.
 *
 * Heights are derived, not stored. Two sine terms give the bursts — loud
 * passages and quiet ones — and a deterministic jitter roughens each bar so no
 * two neighbours match. Every term is pure arithmetic on the bar index, which
 * matters more than it looks: the server and the browser must draw byte-for-byte
 * the same bars, and `Math.random()` would hydrate into a different waveform.
 *
 * Both sine frequencies are whole numbers of cycles across the span, so the
 * envelope meets itself end to end. The field is then drawn twice and slid
 * exactly half its width, which is what makes the loop seamless.
 */
const BAR_COUNT = 150;

/** Half-height of each bar, 0–1, as a fraction of the track. */
function barHeights(): number[] {
  return Array.from({ length: BAR_COUNT }, (_, i) => {
    const t = i / BAR_COUNT;
    const envelope =
      0.34 +
      0.3 * Math.sin(t * Math.PI * 2 * 3 + 0.6) +
      0.16 * Math.sin(t * Math.PI * 2 * 7 + 2.1);
    // A cheap deterministic hash: the fractional part of a large scaled sine.
    const jitter = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    return Math.max(0.05, envelope * (0.4 + 0.8 * jitter));
  });
}

const BARS = barHeights();

function WaveLine() {
  const span = 1000;
  const step = span / BAR_COUNT;
  const mid = 50;
  const reach = 46;

  const field = (offset: number) =>
    BARS.map((h, i) => {
      const x = offset + i * step + step / 2;
      const half = h * reach;
      return (
        <line
          key={`${offset}-${i}`}
          x1={x}
          x2={x}
          y1={mid - half}
          y2={mid + half}
          stroke="url(#sponsorWave)"
          strokeOpacity="0.55"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      );
    });

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-1/2 -z-10 h-32 -translate-y-1/2 overflow-hidden sm:h-40"
      // The fade belongs to the window, not to the film sliding behind it. Put
      // it in the gradient and the soft ends would travel with the bars; here it
      // stays pinned to the edges of the section, which is where it reads.
      style={{
        maskImage:
          "linear-gradient(to right, transparent, #000 16%, #000 84%, transparent)",
        WebkitMaskImage:
          "linear-gradient(to right, transparent, #000 16%, #000 84%, transparent)",
      }}
    >
      <div className="sponsor-wave h-full w-[200%]">
        <svg viewBox="0 0 2000 100" preserveAspectRatio="none" className="h-full w-full">
          <defs>
            {/*
              User-space, not the default objectBoundingBox: a vertical line has
              zero width, and a bounding-box gradient on a zero-width box is
              degenerate — the bars simply don't paint.

              The stops are a palindrome and the ramp repeats every span, so the
              color continues across the join where the field starts over
              instead of snapping from blue back to magenta.
            */}
            <linearGradient
              id="sponsorWave"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2={span}
              y2="0"
              spreadMethod="repeat"
            >
              <stop offset="0%" stopColor="#ff3eb5" />
              <stop offset="25%" stopColor="#b8f135" />
              <stop offset="50%" stopColor="#5fb4ff" />
              <stop offset="75%" stopColor="#b8f135" />
              <stop offset="100%" stopColor="#ff3eb5" />
            </linearGradient>
          </defs>
          {/* The baseline, faint — it holds the bars together as one signal
              across the gap between the two records. */}
          <line
            x1="0"
            x2="2000"
            y1={mid}
            y2={mid}
            stroke="url(#sponsorWave)"
            strokeWidth="1"
            strokeOpacity="0.3"
          />
          {field(0)}
          {field(span)}
        </svg>
      </div>
    </div>
  );
}

function SponsorDisc({ sponsor }: { sponsor: Sponsor }) {
  const light = sponsor.tone === "light";
  return (
    <figure className="flex w-full flex-col items-center gap-2">
      {/* Fluid rather than fixed. Every record has to stay on one line at
          every width — the waveform runs through them, and the moment the row
          wraps the line ends up threading the captions instead. */}
      <div className="relative aspect-square w-full max-w-[5rem] sm:max-w-[8rem] lg:max-w-[10.5rem]">
        {/* The vinyl, turning. Dyed with the hero's own sweep so these read as
            the same object as the record behind the headline — a sponsor
            pressing, not a logo in a circle. */}
        <div className="sponsor-record absolute inset-0">
          {/* The dye. Same recipe as the hero platter, held back so the mark on
              the label stays the brightest thing here. */}
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: `conic-gradient(from 0deg,
                #14060f 0deg, #ff2ea8 38deg, #8d1568 76deg, #2a0a20 104deg,
                #0f1408 138deg, #a8e625 178deg, #4c7016 210deg, #0d1410 238deg,
                #1b6bb8 282deg, #4fa6f5 306deg, #14304d 334deg, #14060f 360deg)`,
              opacity: 0.62,
            }}
          />
          {/* Sink the middle and the rim, so the color survives as a band
              across the playing surface — where light actually lands. */}
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: `radial-gradient(circle at 50% 50%,
                #0b0b0e 0%, rgba(11,11,14,0.97) 30%, rgba(11,11,14,0.45) 46%,
                rgba(11,11,14,0.3) 66%, rgba(11,11,14,0.62) 88%, rgba(11,11,14,0.92) 100%)`,
            }}
          />
          <svg viewBox="0 0 200 200" className="relative h-full w-full" aria-hidden="true">
            {Array.from({ length: 30 }, (_, i) => 95 - i * 1.9).map((r) => (
              <circle
                key={r}
                cx="100"
                cy="100"
                r={r}
                fill="none"
                stroke="#000"
                strokeOpacity="0.42"
                strokeWidth="1"
              />
            ))}
            <circle
              cx="100"
              cy="100"
              r="98"
              fill="none"
              stroke="#4a4a59"
              strokeWidth="1.2"
              opacity="0.6"
            />
          </svg>
        </div>

        {/* The label, held still so the mark stays readable. */}
        <div
          className={`absolute left-1/2 top-1/2 flex h-[54%] w-[54%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full ring-1 ring-gold/60 ${
            light ? "bg-bone" : "bg-[#241c11]"
          }`}
        >
          <Image
            src={sponsor.src}
            alt={sponsor.name}
            width={sponsor.width}
            height={sponsor.height}
            style={{ maxWidth: `${sponsor.fill}%`, maxHeight: `${sponsor.fill}%` }}
            className="h-auto w-auto object-contain"
          />
          {/* No spindle hole: it would punch a dot through the middle of
              someone's registered mark, which is the one thing a brand team
              will always send back. The label reads as a label without it. */}
        </div>
      </div>

      <figcaption className="text-center font-mono text-[0.5rem] uppercase tracking-[0.14em] text-bone-dim/70 sm:text-[0.52rem] sm:tracking-[0.16em]">
        {sponsor.name}
      </figcaption>
    </figure>
  );
}

export function Sponsors({ t }: { t: Copy }) {
  return (
    <section
      id="sponsors"
      aria-labelledby="sponsors-heading"
      className="mx-auto -mb-10 -mt-2 flex w-full max-w-6xl flex-col items-center gap-8 px-5 pb-0 sm:-mb-12 sm:-mt-3 sm:gap-10"
    >
      {/* A pill, not another line of mono. The "next up" line sits directly
          above this in the same face, weight and color, and the two were
          reading as one block — a different shape separates them faster than a
          different color alone. Gold because sponsorship is an official
          relationship, the same job gold does for the venue and the prize. */}
      <h2
        id="sponsors-heading"
        className="rainbow-label rounded-full px-4 py-1.5 font-mono text-[0.58rem] font-bold uppercase tracking-[0.28em]"
      >
        <span>{t("sponsors.label")}</span>
      </h2>

      <div className="relative isolate w-full">
        <WaveLine />
        {/* One row, one column per sponsor. The waveform threads the
            pressings, so a wrap would leave it running through the captions of
            the row above. The width narrows with the count, so three records
            keep the spacing four had rather than drifting apart. */}
        <ul className="relative mx-auto grid w-full max-w-2xl grid-cols-3 place-items-center gap-x-2.5 sm:gap-x-6">
          {SPONSORS.map((s) => (
            <li key={s.key} className="flex w-full justify-center">
              <SponsorDisc sponsor={s} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
