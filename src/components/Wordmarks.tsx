import Image from "next/image";

/**
 * The name with one letter on a tired tube (the C in OPEN DECKS): it buzzes
 * out now and then. Screen readers get the plain name.
 */
function Buzzing({ text }: { text: string }) {
  const i = Math.floor(text.length * 0.7);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.slice(0, i)}
        <span className="wm-buzz">{text[i]}</span>
        {text.slice(i + 1)}
      </span>
    </>
  );
}

/**
 * The two marks as components. Type is set live rather than inlined as
 * outlines, so the marks stay selectable, translatable, and weightless; the
 * outlined SVGs in /brand are the print-and-flyer masters.
 */

export function OpenDecksWordmark({
  className = "",
  glow = true,
  children = "Open Decks",
}: {
  className?: string;
  glow?: boolean;
  /** The event name, so staff can rename it without a deploy. */
  children?: React.ReactNode;
}) {
  return (
    <span
      className={`wordmark uppercase ${glow ? "glow-haze" : ""} ${className}`}
    >
      {typeof children === "string" && children.length >= 6 ? <Buzzing text={children} /> : children}
    </span>
  );
}

/**
 * The Warehouse mark — the venue's real logo, not type set to imitate it.
 *
 * The file is the gold-on-transparent variant, so it drops onto the basement
 * background as-is. It already contains "AT THE TAVERN", which is why nothing
 * here draws a lockup line: doing so would print it twice.
 *
 * Sized by the caller through `className` (set a width; height follows the
 * intrinsic ratio), so one asset serves the hero, the footer, and the panel.
 */
export function WarehouseMark({
  className = "",
  priority = false,
}: {
  className?: string;
  /** True only for the hero, where this is above the fold. */
  priority?: boolean;
}) {
  return (
    <Image
      src="/warehouse-logo.png"
      alt="The Warehouse at the Tavern"
      width={1600}
      height={486}
      priority={priority}
      sizes="(max-width: 640px) 60vw, 320px"
      className={`h-auto w-full ${className}`}
    />
  );
}
