import type { LaterRound } from "@/lib/later-rounds-data";
import { Competitor } from "./KnockoutBracket";

/**
 * What October 21 looks like, before it can be drawn.
 *
 * Two parts, in the order they are played: the three DJs who missed October
 * 14 play off for one place, then the eight play four head to head matches.
 * The eight are tonight's winners seeded on tonight's scores, with the
 * play-off winner in the eighth slot. Until tonight is published the slots
 * say where each seed comes from; afterwards they carry names.
 */

function Slot({ seed, name, meta }: { seed: string; name: string | null; meta?: string }) {
  return (
    <div className="flex items-center gap-3 bg-smoke px-4 py-3">
      <span className="w-8 shrink-0 text-center font-mono text-[0.7rem] tabular-nums text-bone-dim">{seed}</span>
      <span className="min-w-0">
        <span className={`block truncate text-[0.95rem] ${name ? "text-bone" : "text-bone-dim"}`}>
          {name ?? "To be decided"}
        </span>
        {meta && (
          <span className="mt-0.5 block font-mono text-[0.5rem] uppercase tracking-[0.14em] text-bone-dim">
            {meta}
          </span>
        )}
      </span>
    </div>
  );
}

export function NextWeekPreview({ round }: { round: LaterRound | null }) {
  if (!round || round.matches.length === 0) return null;
  const nextShort = round.nextOn?.replace(/^\w+, /, "") ?? "next Wednesday";

  // Tonight's winners, seeded on tonight's scores, once the night is public.
  const winners = round.seeds
    .filter((s) => round.throughIds.includes(s.id))
    .sort(
      (a, b) =>
        (round.results[b.id]?.total ?? 0) - (round.results[a.id]?.total ?? 0) ||
        a.stageName.localeCompare(b.stageName, "en", { sensitivity: "base" }),
    );
  const seedName = (n: number) => winners[n - 1]?.stageName ?? null;
  const known = winners.length === round.matches.length;
  const label = (n: number) => `#${n}`;
  const pending = (n: number) => (known ? seedName(n) : null);
  const fromDate = round.label.replace(/^\w+, /, "");
  const slotMeta = (n: number) => (known ? `Won ${fromDate} · seed ${n}` : `Seed ${n} from ${fromDate}`);

  const matches: [number, number | "playoff"][] = [
    [1, "playoff"],
    [2, 7],
    [3, 6],
    [4, 5],
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-10">
      <p className="label-mono text-center text-gold">{round.nextOn ?? "Next Wednesday"}</p>
      <h3 className="mt-2 text-center font-display text-[clamp(1.6rem,5vw,2.2rem)] font-extrabold uppercase leading-none text-bone">
        Down to four
      </h3>
      <p className="mx-auto mt-4 max-w-[60ch] text-center text-sm leading-relaxed text-bone-dim">
        The night opens with a play-off for the last place in the eight. Then
        four head to head matches: tonight&apos;s winners are seeded on
        tonight&apos;s scores, highest against lowest, and the play-off winner
        takes the last place. The four winners play the Final Remix on
        October 28.
      </p>

      <p className="mt-8 text-center font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-acid">
        First · the play-off
      </p>
      <div className="mx-auto mt-3 max-w-sm rounded-xl border border-gold/40 bg-gold/[0.05] p-3">
        <p className="text-center font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-gold">
          Three DJs · one place
        </p>
        <ul className="mt-3 flex flex-col gap-px overflow-hidden rounded-lg border border-smoke-2">
          {round.deferred.map((d) => (
            <li key={d.id}>
              <Competitor dj={d} meta={`${d.how === "saved" ? "Saved" : "Won"} Oct 7 · ${d.total}`} />
            </li>
          ))}
        </ul>
        <p className="mt-3 flex items-center justify-center gap-2 text-[0.8rem] text-bone">
          <span aria-hidden="true" className="text-acid">&rarr;</span>
          The winner takes the last place in the eight.
        </p>
      </div>

      <p className="mt-10 text-center font-mono text-[0.55rem] font-bold uppercase tracking-[0.16em] text-acid">
        Then · four matches, {nextShort}
      </p>
      <ol className="mt-2 grid gap-4 sm:grid-cols-2">
        {matches.map(([a, b], i) => (
          <li key={i}>
            <p className="mb-1.5 font-mono text-[0.5rem] uppercase tracking-[0.16em] text-bone-dim">
              Match {i + 1}
            </p>
            <div className="overflow-hidden rounded-lg border border-smoke-2">
              <div className="flex flex-col gap-px bg-smoke-2">
                <Slot seed={label(a)} name={pending(a)} meta={slotMeta(a)} />
                {b === "playoff" ? (
                  <Slot
                    seed="#8"
                    name="Play-off winner"
                    meta={round.deferred.map((d) => d.stageName).join(", ").replace(/, ([^,]*)$/, " or $1")}
                  />
                ) : (
                  <Slot seed={label(b)} name={pending(b)} meta={slotMeta(b)} />
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
