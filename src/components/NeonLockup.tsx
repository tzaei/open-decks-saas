/**
 * The OPEN DECKS sign: OPEN over DECKS in warm tube, the season hung across
 * them in pink script, a pink ring around the lot.
 *
 * One drawing, scaled, never re-laid-out. Everything inside is sized in `em`
 * off the ring, so the sign keeps exactly the proportions and spacing it has
 * on a phone at every size and on every page. Change it here and it changes
 * everywhere.
 *
 * `size` is any CSS length for the ring's diameter. The box the sign takes up
 * is the ring, so the page around it can be laid out like any square.
 */
export function NeonLockup({
  season,
  size,
  as: Tag = "h1",
  className = "",
}: {
  /** The season, as staff wrote it ("Season 2"). */
  season: string;
  /** Ring diameter, e.g. "min(84vw, 20rem)". */
  size: string;
  /** The front page's sign is the page heading; elsewhere it may not be. */
  as?: "h1" | "div";
  className?: string;
}) {
  return (
    <div
      className={`relative isolate flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size, fontSize: `calc(${size} * 0.2)` }}
    >
      <div aria-hidden="true" className="neon-ring pointer-events-none absolute inset-0 -z-10 opacity-80" />
      <Tag
        className="flex flex-col items-center text-center"
        style={{ fontSize: "inherit", fontStretch: "normal" }}
      >
        <span className="neon-amber font-neon text-[1em] font-normal uppercase leading-[0.92] tracking-[0.02em]">
          <span className="block">OPEN</span> <span className="block">DECKS</span>
        </span>
        <span className="neon-pink neon-flicker -mt-[0.06em] ml-[0.5em] block -rotate-6 whitespace-nowrap font-script text-[0.9em] font-normal normal-case leading-none">
          {season}
        </span>
      </Tag>
    </div>
  );
}
