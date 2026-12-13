/**
 * How staff are shown in the admin: a first name instead of an email, and one
 * colour per person so a log is easy to scan. The helper login that makes
 * changes on the owner's behalf shows as "Assistant", never by its address.
 */

const HELPER = /claude/i;

/** The helper login (its address is never shown). */
export const isHelper = (who: string | null | undefined) => Boolean(who && HELPER.test(who));

/** "kevin@taverndenver.com" → "Kevin"; "jamie.grittner@me.com (admin script)" → "Jamie (admin script)". */
export function staffName(who: string | null | undefined): string {
  if (!who) return "Unknown";
  if (isHelper(who)) return "Assistant";
  const m = /^([^@\s]+)@\S+(.*)$/.exec(who.trim());
  if (!m) return who;
  const first = m[1]!.split(/[._+-]/)[0] ?? m[1]!;
  return `${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()}${m[2] ?? ""}`;
}

/** Any text shown in the admin: the helper is "the assistant". */
export const scrubHelper = (text: string) => text.replace(/\bclaude\b/gi, "the assistant");

/** One look per person: text colour, a tinted chip and a bar down the row. */
export type PersonTone = { text: string; chip: string; bar: string };

/** The colours, by name: a person's colour is saved by name, so it never moves. */
export const TONES: Record<string, PersonTone> = {
  haze: { text: "text-haze", chip: "bg-haze/15 text-haze ring-1 ring-haze/40", bar: "border-l-haze" },
  acid: { text: "text-acid", chip: "bg-acid/15 text-acid ring-1 ring-acid/40", bar: "border-l-acid" },
  reflection: { text: "text-reflection", chip: "bg-reflection/15 text-reflection ring-1 ring-reflection/40", bar: "border-l-reflection" },
  gold: { text: "text-gold", chip: "bg-gold/15 text-gold ring-1 ring-gold/40", bar: "border-l-gold" },
  amber: { text: "text-amber", chip: "bg-amber/15 text-amber ring-1 ring-amber/40", bar: "border-l-amber" },
  laser: { text: "text-laser", chip: "bg-laser/15 text-laser ring-1 ring-laser/40", bar: "border-l-laser" },
};
const QUIET: PersonTone = { text: "text-bone-dim", chip: "bg-bone/10 text-bone-dim ring-1 ring-bone/20", bar: "border-l-bone/20" };

/** The email a log entry belongs to ("jamie@x.com (admin script)" → "jamie@x.com"), or null for the assistant and automatic entries. */
export function personKey(who: string | null | undefined): string | null {
  if (!who || isHelper(who)) return null;
  const m = /[^@\s]+@[^\s)]+/.exec(who);
  return m ? m[0].toLowerCase() : null;
}

/** Saved colours: email → colour name. */
export type ColorMap = Record<string, string>;

/**
 * Give everyone not in `saved` a colour, at random from the ones nobody has
 * yet (any colour once all are taken). Never changes a saved colour. Pure:
 * returns the new map and whether anything was added.
 */
export function assignColors(
  saved: ColorMap,
  who: (string | null | undefined)[],
  rand: () => number = Math.random,
): { colors: ColorMap; added: boolean } {
  const colors: ColorMap = { ...saved };
  let added = false;
  for (const key of new Set(who.map(personKey).filter((k): k is string => Boolean(k)))) {
    if (colors[key] && TONES[colors[key]!]) continue;
    const taken = new Set(Object.values(colors));
    const free = Object.keys(TONES).filter((c) => !taken.has(c));
    const pool = free.length ? free : Object.keys(TONES);
    colors[key] = pool[Math.floor(rand() * pool.length)]!;
    added = true;
  }
  return { colors, added };
}

/** The look for a log entry's person; the assistant and automatic entries are grey. */
export function toneFrom(colors: ColorMap): (who: string | null | undefined) => PersonTone {
  return (who) => {
    const key = personKey(who);
    return (key && TONES[colors[key] ?? ""]) || QUIET;
  };
}
