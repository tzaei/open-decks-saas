import { Platter } from "./Platter";

/**
 * Records running down the page, cropped by the viewport edges.
 *
 * These fill the empty margins on wide screens without competing with content:
 * they alternate sides, each is a single flat color rather than the hero's
 * dyed sweep, and they sit well back in opacity. Hidden below `lg` — a phone
 * has no side margins to fill, and each one is an animation loop it shouldn't
 * be asked to run.
 *
 * Unlike the hero platter and its immediate neighbours, these do react to
 * scroll: down here the nudge reads as the page having momentum, rather than
 * everything lurching at once behind the headline.
 */

const DECKS = [
  { side: "right" as const, top: "4%", size: "30vw", offset: "-15%", color: "#ff3eb5" },
  { side: "left" as const, top: "26%", size: "26vw", offset: "-13%", color: "#b8f135" },
  { side: "right" as const, top: "48%", size: "28vw", offset: "-14%", color: "#5fb4ff" },
  { side: "left" as const, top: "68%", size: "24vw", offset: "-12%", color: "#ff3eb5" },
  { side: "right" as const, top: "86%", size: "26vw", offset: "-13%", color: "#b8f135" },
];

export function SideDecks() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden lg:block"
    >
      {DECKS.map((deck, index) => (
        <Platter
          key={index}
          side={deck.side}
          variant="solid"
          color={deck.color}
          className="opacity-[0.38]"
          style={{
            top: deck.top,
            width: deck.size,
            [deck.side]: deck.offset,
          }}
        />
      ))}
    </div>
  );
}
