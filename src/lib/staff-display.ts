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

const TONES: PersonTone[] = [
  { text: "text-haze", chip: "bg-haze/15 text-haze ring-1 ring-haze/40", bar: "border-l-haze" },
  { text: "text-acid", chip: "bg-acid/15 text-acid ring-1 ring-acid/40", bar: "border-l-acid" },
  { text: "text-reflection", chip: "bg-reflection/15 text-reflection ring-1 ring-reflection/40", bar: "border-l-reflection" },
  { text: "text-gold", chip: "bg-gold/15 text-gold ring-1 ring-gold/40", bar: "border-l-gold" },
  { text: "text-amber", chip: "bg-amber/15 text-amber ring-1 ring-amber/40", bar: "border-l-amber" },
  { text: "text-laser", chip: "bg-laser/15 text-laser ring-1 ring-laser/40", bar: "border-l-laser" },
];
const QUIET: PersonTone = { text: "text-bone-dim", chip: "bg-bone/10 text-bone-dim ring-1 ring-bone/20", bar: "border-l-bone/20" };

/**
 * A colour for each person in a list. People with a real email get the bright
 * colours in A-to-Z order of their name (so they don't clash on one page);
 * the assistant and automatic entries are grey.
 */
export function personTones(who: (string | null | undefined)[]): (person: string | null | undefined) => PersonTone {
  const people = [...new Set(who.filter((w): w is string => Boolean(w && w.includes("@") && !isHelper(w))).map(staffName))].sort(
    (a, b) => a.localeCompare(b),
  );
  const tone = new Map(people.map((p, i) => [p, TONES[i % TONES.length]!]));
  return (person) => (person && person.includes("@") && !isHelper(person) ? (tone.get(staffName(person)) ?? QUIET) : QUIET);
}
