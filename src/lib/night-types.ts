/**
 * The kinds of night, in the words staff and the public actually use.
 *
 * The database stores an `event_kind` enum whose values are older than the
 * format ("lottery", "showdown"). Nobody running the room should have to know
 * those, so the admin calendar and the public calendar both translate through
 * this one table. Plain data and pure functions only: it is imported by server
 * pages, a client form and a node:test file.
 */

export const NIGHT_KINDS = ["lottery", "challenger", "showdown", "showcase", "special"] as const;
export type NightKind = (typeof NIGHT_KINDS)[number];

export type NightType = {
  kind: NightKind;
  /** What the manager picks from, in the admin form. */
  label: string;
  /** The short type line on the public calendar card. */
  publicLabel: string;
  /** Prefilled into the name box; the name is what the public sees. */
  defaultName: string;
};

/**
 * Season 1's words. Season 1 really had Challenger weeks and a knockout
 * bracket, so its nights keep those labels. The default names are only
 * prefilled for a new night, and every new night is Season 2's, so they use
 * Season 2's names.
 */
export const NIGHT_TYPES: readonly NightType[] = [
  { kind: "lottery", label: "Draw night", publicLabel: "Draw night", defaultName: "Sign Up & Draw" },
  { kind: "challenger", label: "Challenger night", publicLabel: "Challenger night", defaultName: "Knockout Night" },
  { kind: "showdown", label: "Knockout", publicLabel: "Knockout", defaultName: "Quarter Finals" },
  { kind: "showcase", label: "Showcase", publicLabel: "Showcase", defaultName: "Showcase" },
  { kind: "special", label: "Final / special", publicLabel: "Final", defaultName: "The Final" },
];

/**
 * Season 2's words for the same database kinds. Season 2 runs in four
 * stages, and each has its own kind of night on the calendar:
 *
 *   1. Open Decks nights ("lottery"): DJs drawn from the hat, fans vote.
 *   2. Knockouts ("challenger"): one head-to-head battle for every DJ
 *      still in, judges pick each winner (Season setup → Knockouts). No
 *      round is needed.
 *   3. Quarter Finals & Semi Finals ("showdown"): judges' points, top N go
 *      through. Each one plays a Quarter / Semi Final round from Season setup.
 *   4. The Final Remix ("special"): the last few, one winner (the final
 *      round).
 *
 * Plus "Special" (stored as "showcase") for a night that isn't part of the
 * competition.
 */
export const SEASON2_NIGHT_TYPES: readonly NightType[] = [
  { kind: "lottery", label: "Open Decks night", publicLabel: "Open Decks night", defaultName: "Sign Up & Draw" },
  { kind: "challenger", label: "Knockout night", publicLabel: "Knockout night", defaultName: "Knockout Night" },
  { kind: "showdown", label: "Quarter / Semi Final", publicLabel: "Quarter / Semi Final", defaultName: "Quarter Finals" },
  { kind: "special", label: "The Final Remix", publicLabel: "The Final Remix", defaultName: "The Final Remix" },
  { kind: "showcase", label: "Special", publicLabel: "Special night", defaultName: "Special Night" },
];

/**
 * Staff's own words for Season 2's night types, set on the Calendar page
 * ("Night type names") and stored as site copy. Anything missing or blank
 * keeps the wording above.
 */
export type NightTypeNames = Partial<Record<NightKind, { label?: string; publicLabel?: string }>>;

/** The site_copy key for a type's admin name ("night_type.lottery") or public name ("night_type.lottery.public"). */
export function nightTypeCopyKey(kind: NightKind, which: "label" | "publicLabel"): string {
  return which === "label" ? `night_type.${kind}` : `night_type.${kind}.public`;
}

/** Longest name a type can be given; it sits in a small chip. */
export const NIGHT_TYPE_NAME_MAX = 40;

/**
 * Read the type names out of a copy lookup (getCopy's, or anything that
 * returns "" for an unknown key). Only Season 2's types are editable.
 */
export function nightTypeNamesFrom(read: (key: string) => string | undefined): NightTypeNames {
  const names: NightTypeNames = {};
  for (const t of SEASON2_NIGHT_TYPES) {
    const label = (read(nightTypeCopyKey(t.kind, "label")) ?? "").trim();
    const publicLabel = (read(nightTypeCopyKey(t.kind, "publicLabel")) ?? "").trim();
    names[t.kind] = {
      ...(label ? { label } : {}),
      ...(publicLabel ? { publicLabel } : {}),
    };
  }
  return names;
}

/** Season 2's types with staff's names applied. */
export function season2NightTypes(names?: NightTypeNames): readonly NightType[] {
  if (!names) return SEASON2_NIGHT_TYPES;
  return SEASON2_NIGHT_TYPES.map((t) => ({
    ...t,
    label: names[t.kind]?.label?.trim() || t.label,
    publicLabel: names[t.kind]?.publicLabel?.trim() || t.publicLabel,
  }));
}

/**
 * The night types to show for a night of `season`: Season 2's four on a
 * Season 2 (or later) night, Season 1's five on a Season 1 night. A night
 * with no season recorded reads as Season 1, which is what it was before
 * nights carried one. `names` are staff's own words for Season 2's types.
 */
export function nightTypesFor(season: number | null | undefined, names?: NightTypeNames): readonly NightType[] {
  return (season ?? 1) >= 2 ? season2NightTypes(names) : NIGHT_TYPES;
}

/** The admin label for a night of `season`. An unknown kind reads as a special night. */
export function nightTypeLabelFor(kind: string, season: number | null | undefined, names?: NightTypeNames): string {
  if ((season ?? 1) < 2) return nightTypeLabel(kind);
  const types = season2NightTypes(names);
  const special = types.find((t) => t.kind === "showcase")!.label;
  return types.find((t) => t.kind === kind)?.label ?? special;
}

/** The public label for a night of `season`. Same rule as nightTypeLabelFor. */
export function nightTypePublicLabelFor(
  kind: string,
  season: number | null | undefined,
  names?: NightTypeNames,
): string {
  if ((season ?? 1) < 2) return nightTypePublicLabel(kind);
  const types = season2NightTypes(names);
  const special = types.find((t) => t.kind === "showcase")!.publicLabel;
  return types.find((t) => t.kind === kind)?.publicLabel ?? special;
}

/**
 * The night type a Season setup round is played as: draw nights are the
 * "lottery" kind (Open Decks nights), a scored round is a Quarter or Semi
 * Final ("showdown") and the final is The Final Remix ("special"), as in
 * SEASON2_NIGHT_TYPES. Knockout nights have no round.
 */
export function nightKindForRound(roundKind: "draw" | "scored" | "final"): NightKind {
  return roundKind === "draw" ? "lottery" : roundKind === "final" ? "special" : "showdown";
}

export const DEFAULT_ROOM = "The Warehouse";
export const DEFAULT_DOORS = "19:30";
export const DEFAULT_STARTS = "20:00";

export function isNightKind(value: unknown): value is NightKind {
  return typeof value === "string" && (NIGHT_KINDS as readonly string[]).includes(value);
}

/** The type entry for a kind. Unknown kinds read as a special night. */
export function nightType(kind: string): NightType {
  return NIGHT_TYPES.find((t) => t.kind === kind) ?? NIGHT_TYPES[NIGHT_TYPES.length - 1]!;
}

export function nightTypeLabel(kind: string): string {
  return nightType(kind).label;
}

export function nightTypePublicLabel(kind: string): string {
  return nightType(kind).publicLabel;
}

export function defaultNightName(kind: string): string {
  return nightType(kind).defaultName;
}

/** Find a kind from its friendly label, either wording, any case. */
export function kindFromLabel(label: string): NightKind | null {
  const wanted = label.trim().toLowerCase();
  const hit = NIGHT_TYPES.find(
    (t) => t.label.toLowerCase() === wanted || t.publicLabel.toLowerCase() === wanted,
  );
  return hit?.kind ?? null;
}

/** A readable, unique-enough slug for a new night: "2027-01-13-knockout". */
export function nightSlug(date: string, kind: string): string {
  const word = nightType(kind)
    .publicLabel.toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${date}-${word}`;
}

const wallClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Denver",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A UTC instant as the venue's wall clock: { date: "YYYY-MM-DD", time: "HH:MM" }. */
export function denverDateTime(when: string | Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    wallClock.formatToParts(new Date(when)).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** "8 PM", or "8:30 PM" when it isn't on the hour, in Denver time. */
export function denverClock(when: string | Date): string {
  return new Date(when)
    .toLocaleString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" })
    .replace(":00", "");
}

/** A wall-clock "HH:MM" read aloud: "20:00" → "8 PM", "20:30" → "8:30 PM". */
export function clockLabel(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m[2] === "00" ? `${h12} ${suffix}` : `${h12}:${m[2]} ${suffix}`;
}

/**
 * Whether a night's round needs its own chip next to the type chip. Not when
 * it only repeats what is already there: "Draw night" + "Draw nights", or
 * "Round" + "Round 1" on a night called "Round 1".
 */
export function roundChipAddsSomething(roundName: string, typeLabel: string, nightLabel: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/s$/, "");
  const r = norm(roundName);
  return r !== "" && r !== norm(typeLabel) && r !== norm(nightLabel);
}
