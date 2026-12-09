/**
 * The door's DJ list: everyone battling tonight in A–Z order, each with their
 * battle and opponents, and a forgiving name search. Shared by the door
 * tickets sheet and DJ check-in (staff pages and door devices). No server code.
 */

export type DoorListBattle = { id: string; n: number; djs: { id: string; name: string; tickets: number }[] };
export type DoorListDj = { id: string; name: string; tickets: number; battle: number; vs: string };

/** "Jay Nin9s" → "jaynin9s": capitals, spaces and symbols don't matter when searching. */
export const searchKey = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** The letter a name is filed under: its first letter, "#" for a number or symbol. */
export function letterOf(name: string): string {
  const k = searchKey(name);
  return k && /[a-z]/.test(k[0]!) ? k[0]!.toUpperCase() : "#";
}

export function alphabetical(battles: DoorListBattle[]): DoorListDj[] {
  return battles
    .flatMap((b) =>
      b.djs.map((d) => ({
        id: d.id,
        name: d.name,
        tickets: d.tickets,
        battle: b.n,
        vs: b.djs
          .filter((o) => o.id !== d.id)
          .map((o) => o.name)
          .join(" & "),
      })),
    )
    .sort((x, y) => {
      const lx = letterOf(x.name);
      const ly = letterOf(y.name);
      // Numbers and symbols ("#") go after Z.
      if (lx !== ly) return lx === "#" ? 1 : ly === "#" ? -1 : lx.localeCompare(ly);
      return x.name.localeCompare(y.name, "en", { sensitivity: "base", numeric: true });
    });
}

/** Whether a DJ matches what was typed: anywhere in the name, ignoring case, spaces and symbols. */
export function matchesSearch(name: string, typed: string): boolean {
  const q = searchKey(typed);
  return !q || searchKey(name).includes(q);
}
