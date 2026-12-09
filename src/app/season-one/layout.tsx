/**
 * Season 1, in the look it ran in.
 *
 * The rest of the site moved to Season 2's type; this wrapper puts the
 * archive's pages back on Season 1's faces (see `.s1` in globals.css), so the
 * record of the season reads the way it did at the time.
 */
export default function SeasonOneLayout({ children }: { children: React.ReactNode }) {
  return <div className="s1 flex flex-1 flex-col">{children}</div>;
}
