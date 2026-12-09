import Link from "next/link";

import type { FinalRemixResult, QuarterFinal } from "@/lib/later-rounds-data";
import { thumbUrl } from "@/lib/thumb";
import type { WarehouseEvent } from "@/lib/types";

/**
 * The Final Remix: the six left, and the night they play.
 *
 * Its own section rather than the last card of the points night, because it is
 * the thing everybody on the page is here for now. Gold because gold is the
 * official colour in this palette, and these six are the official field.
 *
 * Listed A to Z, not by their October 21 score: nobody carries a total into
 * the final, so an order by points would read as a head start nobody has.
 *
 * Once the winner is called and published it becomes the result: the winner
 * leads, and the six are listed by their Final Remix score. Until staff press
 * publish nothing here changes, however much is entered on the admin sheet.
 */
export function FinalRemix({
  qf,
  event,
  final,
}: {
  qf: QuarterFinal | null;
  event: WarehouseEvent | null;
  final?: FinalRemixResult | null;
}) {
  const field = qf?.points?.field ?? [];
  const results = qf?.points?.results ?? {};
  const finalists = field
    .filter((f) => qf?.finalistIds.includes(f.id))
    .sort((a, b) => a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }));
  if (finalists.length === 0) return null;

  const finalResults = final?.results ?? {};
  const winner = final?.winnerId ? finalists.find((f) => f.id === final.winnerId) : undefined;
  if (winner) {
    const byScore = finalists
      .slice()
      .sort(
        (a, b) =>
          Number(b.id === winner.id) - Number(a.id === winner.id) ||
          (finalResults[b.id]?.total ?? -1) - (finalResults[a.id]?.total ?? -1) ||
          a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }),
      );
    return <FinalResult winner={winner} six={byScore} results={finalResults} />;
  }

  const starts = event?.starts_at ? new Date(event.starts_at) : null;
  const day = starts
    ? starts.toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "long", month: "long", day: "numeric" })
    : "Wednesday, October 28";
  const time = starts
    ? starts.toLocaleTimeString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" }).replace(":00", "")
    : "10 PM";

  return (
    <section id="knockouts" className="relative mx-auto w-full max-w-5xl px-5 py-12 sm:py-16">
      <p className="label-mono text-center text-gold">The Final Remix</p>

      <h2 className="week-rainbow mt-3 text-center font-display text-[clamp(2.6rem,9vw,4.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
        The Final Six
      </h2>

      <div className="mx-auto mt-8 max-w-xl rounded-xl border border-gold/50 bg-gold/[0.06] px-5 py-5 text-center">
        <p className="font-display text-[clamp(1.5rem,5vw,2.1rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
          {day}
        </p>
        <p className="mt-2 font-mono text-[0.62rem] uppercase tracking-[0.16em] text-gold">
          {event?.room ?? "The Warehouse"}
        </p>
        {/* The same three facts the finalists' letter gives them, in the same words. */}
        <dl className="mx-auto mt-5 grid max-w-md grid-cols-3 divide-x divide-gold/30 overflow-hidden rounded-lg border border-gold/40">
          {[
            ["Check in", "9 to 9:30 PM"],
            ["Show", `${time} to 2 AM`],
            ["Sets", "30 minutes"],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 px-2 py-3">
              <dt className="font-mono text-[0.52rem] uppercase tracking-[0.16em] text-bone-dim">{label}</dt>
              <dd className="mt-1 text-sm font-bold text-gold">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mx-auto mt-5 max-w-[52ch] text-sm leading-relaxed text-bone-dim">
          Six DJs and a full room of up to <span className="text-bone">1,000 people</span>,
          with the night advertised on the radio. By the end of it, one of them will be{" "}
          <span className="text-bone">Best DJ in Denver</span>.
        </p>
      </div>

      <ul className="mx-auto mt-8 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-3">
        {finalists.map((dj) => {
          const total = results[dj.id]?.total;
          return (
            <li key={dj.id}>
              <Link
                href={`/djs/${dj.slug}`}
                className="flex h-full flex-col items-center gap-3 rounded-xl border border-gold/70 bg-gold/[0.08] px-3 py-5 text-center transition-colors hover:border-gold hover:bg-gold/[0.14]"
              >
                <span className="relative h-20 w-20 overflow-hidden rounded-full border-2 border-gold bg-basement">
                  {dj.photoUrl && (
                    // A plain img for the same reason as the bracket rows: no
                    // deploy stamp, so the faces stay cached between deploys.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(dj.photoUrl)!}
                      alt=""
                      width={80}
                      height={80}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  )}
                </span>
                <span className="font-display text-lg font-extrabold uppercase leading-none tracking-[0.02em] text-gold">
                  {dj.stageName}
                </span>
                {typeof finalResults[dj.id]?.total === "number" ? (
                  <span className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
                    Final · {finalResults[dj.id]!.total} points
                  </span>
                ) : typeof total === "number" ? (
                  <span className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
                    Oct 21 · {total} points
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Finalist = NonNullable<QuarterFinal["points"]>["field"][number];

function Face({ dj, size }: { dj: Finalist; size: number }) {
  return (
    <span
      className="relative shrink-0 overflow-hidden rounded-full border-2 border-gold bg-basement"
      style={{ width: size, height: size }}
    >
      {dj.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbUrl(dj.photoUrl)!}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      )}
    </span>
  );
}

/*
 * Fireworks, drawn in CSS so they need no script and run the moment the page
 * paints. Each burst is twelve sparks thrown out from one point; the bursts
 * are staggered so the sky is never empty and never all at once. Gold leads,
 * with the site's three lights for colour. Reduced motion removes them.
 */
const BURSTS = [
  { left: "12%", top: "18%", color: "#e7b857", delay: "0s", size: 1 },
  { left: "86%", top: "14%", color: "#ff3eb5", delay: "0.7s", size: 0.85 },
  { left: "24%", top: "58%", color: "#b8f135", delay: "1.4s", size: 0.7 },
  { left: "76%", top: "52%", color: "#e7b857", delay: "2.1s", size: 1.1 },
  { left: "50%", top: "8%", color: "#5fb4ff", delay: "2.8s", size: 0.8 },
  { left: "6%", top: "78%", color: "#ff3eb5", delay: "3.5s", size: 0.75 },
  { left: "94%", top: "80%", color: "#e7b857", delay: "1.1s", size: 0.9 },
] as const;

function Fireworks() {
  return (
    <div aria-hidden="true" className="fireworks pointer-events-none absolute inset-0 overflow-hidden">
      {BURSTS.map((b, i) => (
        <span
          key={i}
          className="firework"
          style={
            {
              left: b.left,
              top: b.top,
              "--fw-color": b.color,
              "--fw-delay": b.delay,
              "--fw-size": b.size,
            } as React.CSSProperties
          }
        >
          {Array.from({ length: 12 }, (_, k) => (
            <span key={k} className="firework-spark" style={{ "--fw-angle": `${k * 30}deg` } as React.CSSProperties} />
          ))}
        </span>
      ))}
    </div>
  );
}

/** The night decided: the winner, then all six on their Final Remix score. */
function FinalResult({
  winner,
  six,
  results,
}: {
  winner: Finalist;
  six: Finalist[];
  results: Record<string, { total: number | null }>;
}) {
  const winnerTotal = results[winner.id]?.total;
  return (
    <section id="knockouts" className="winner-stage relative w-full overflow-hidden px-5 py-14 sm:py-20">
      <Fireworks />

      <div className="relative mx-auto max-w-5xl">
        <p className="label-mono text-center text-gold">Season 1 · The Final Remix · October 28</p>

        <h2 className="gold-foil mt-3 text-center font-display text-[clamp(2.8rem,10vw,5.5rem)] font-extrabold uppercase leading-[0.85] tracking-[0.01em]">
          Best DJ in Denver
        </h2>

        <Link
          href={`/djs/${winner.slug}`}
          className="winner-card relative mx-auto mt-10 flex max-w-md flex-col items-center gap-4 overflow-hidden rounded-2xl border-2 border-gold px-6 py-9 text-center"
        >
          {/* The crown: three points and a band, gold on gold. */}
          <svg viewBox="0 0 64 36" width="64" height="36" aria-hidden="true" className="winner-crown">
            <path d="M4 32 L8 8 L22 22 L32 2 L42 22 L56 8 L60 32 Z" fill="#e7b857" />
            <rect x="4" y="30" width="56" height="5" rx="1.5" fill="#b88f38" />
            <circle cx="8" cy="8" r="3" fill="#f6d98f" />
            <circle cx="32" cy="3" r="3" fill="#f6d98f" />
            <circle cx="56" cy="8" r="3" fill="#f6d98f" />
          </svg>
          <span className="winner-halo rounded-full">
            <Face dj={winner} size={140} />
          </span>
          <span className="gold-foil font-display text-[clamp(2.2rem,8vw,3.4rem)] font-extrabold uppercase leading-none tracking-[0.02em]">
            {winner.stageName}
          </span>
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.18em] text-bone">
            Winner of the Final Remix{typeof winnerTotal === "number" ? ` · ${winnerTotal} points` : ""}
          </span>
          <span className="rounded-full border border-gold/60 bg-gold/15 px-4 py-1.5 font-mono text-[0.58rem] font-bold uppercase tracking-[0.16em] text-gold">
            $12,000 grand prize
          </span>
        </Link>

        <p className="mt-12 text-center font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-gold">
          The Final Six · scored on the night
        </p>
        <ol className="mx-auto mt-3 flex max-w-xl flex-col gap-px overflow-hidden rounded-lg border border-gold/50">
          {six.map((dj) => {
            const total = results[dj.id]?.total;
            const won = dj.id === winner.id;
            return (
              <li key={dj.id}>
                <Link
                  href={`/djs/${dj.slug}`}
                  className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${
                    won ? "bg-gold/[0.16] hover:bg-gold/[0.22]" : "bg-smoke hover:bg-smoke-2"
                  }`}
                >
                  <Face dj={dj} size={36} />
                  <span
                    className={`min-w-0 flex-1 truncate font-display text-base font-extrabold uppercase tracking-[0.02em] ${
                      won ? "text-gold" : "text-bone"
                    }`}
                  >
                    {dj.stageName}
                  </span>
                  {won && (
                    <span className="font-mono text-[0.5rem] font-bold uppercase tracking-[0.14em] text-gold">
                      Winner
                    </span>
                  )}
                  <span className="w-12 text-right font-mono text-sm tabular-nums text-bone">
                    {typeof total === "number" ? total : "—"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
