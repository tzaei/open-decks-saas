import type { LaterRound } from "@/lib/knockout-data";

/**
 * The rest of the bracket, drawn empty.
 *
 * Every slot here belongs to somebody who has not won it yet, so every slot is
 * blank. That is the point rather than a shortcoming: a competitor looking at
 * this should see how many Wednesdays stand between them and the money, and a
 * room should see that the thing narrows to two people on one stage.
 *
 * Round three carries no slots because nobody has decided how many reach it.
 * The semi-final and the final do, because four and two are what those words
 * mean whatever happens above them.
 */

function Slot({ dim = false }: { dim?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`block h-8 rounded-md border border-dashed ${
        dim ? "border-bone/12" : "border-bone/25"
      }`}
    />
  );
}

export function RoadToFinal({
  rounds,
  prize,
}: {
  rounds: LaterRound[];
  /** "$12,000", read from the copy store so one number runs the whole site. */
  prize: string;
}) {
  if (rounds.length === 0) return null;

  return (
    <section className="relative mx-auto w-full max-w-5xl px-5 pb-14 sm:pb-16">
      <div className="border-t border-smoke-2 pt-10">
        <p className="label-mono text-center text-bone-dim">
          After the knockouts
        </p>
        <h3 className="mt-2 text-center font-display text-[clamp(1.6rem,5vw,2.3rem)] font-extrabold uppercase leading-none tracking-[0.01em] text-bone">
          The road to the final
        </h3>
        <p className="mx-auto mt-4 max-w-[54ch] text-center text-sm leading-relaxed text-bone-dim">
          Every place on these nights is still open. Nothing below has a name in
          it yet, and nothing will until it is won.
        </p>

        <ol className="mt-9 grid gap-4 sm:grid-cols-3">
          {rounds.map((round, i) => {
            const isFinal = i === rounds.length - 1;
            return (
              <li
                key={round.label}
                className={`flex flex-col rounded-xl border p-5 ${
                  isFinal
                    ? "border-gold/45 bg-gold/[0.05]"
                    : "border-smoke-2 bg-smoke/40"
                }`}
              >
                <p
                  className={`font-mono text-[0.55rem] uppercase tracking-[0.16em] ${
                    isFinal ? "text-gold" : "text-bone-dim"
                  }`}
                >
                  {round.when}
                </p>

                <h4
                  className={`mt-2 font-display text-[1.45rem] font-extrabold uppercase leading-none tracking-[0.01em] ${
                    isFinal ? "text-gold" : "text-bone"
                  }`}
                >
                  {round.label}
                </h4>

                {round.tagline && (
                  <p className="mt-3 text-xs leading-relaxed text-bone-dim">
                    {round.tagline}
                  </p>
                )}

                {/* The shape of the night, where it is known. Slots narrow as
                    the page moves right, which is the whole story told without
                    a sentence. */}
                <div className="mt-5 flex flex-1 flex-col justify-end gap-2">
                  {round.slots === null ? (
                    <p className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
                      Field set by the round before it
                    </p>
                  ) : (
                    <>
                      <p className="font-mono text-[0.55rem] uppercase tracking-[0.14em] text-bone-dim">
                        {round.slots} left
                      </p>
                      <div className="flex flex-col gap-2">
                        {Array.from({ length: round.slots }, (_, s) => (
                          <Slot key={s} dim={!isFinal} />
                        ))}
                      </div>
                    </>
                  )}

                  {isFinal && (
                    <p className="mt-3 border-t border-gold/25 pt-3 text-center font-display text-[1.6rem] font-extrabold leading-none text-gold">
                      {prize}
                      <span className="mt-1.5 block font-mono text-[0.5rem] font-bold uppercase tracking-[0.16em] text-bone-dim">
                        Best DJ in Denver
                      </span>
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
