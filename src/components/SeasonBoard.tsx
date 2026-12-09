import { NeonDjCard } from "./NeonDjCard";
import type { Night } from "@/lib/nights";
import type { NightMember } from "@/lib/nights-data";
import type { PublicDj, Settings, Standing } from "@/lib/types";

/**
 * One night's board: the DJs on that night, as neon cards.
 *
 * Before the night's voting opens nobody has a place, so it is A to Z and
 * carries no ranks. Once it opens, cards order by their place on their own
 * night (never against other nights) and show it, unless ranks are hidden in
 * Settings or the night is still level. See `loadSeasonNights`.
 *
 * Without a night (no voting window yet) it is a plain A to Z grid.
 *
 * A judged night (every night after the draws) has no voting at all: A to Z,
 * no ranks, no vote buttons, each card saying "Judged night" or, once the
 * results are published, Through or Out.
 */
export function SeasonBoard({
  djs,
  night,
  standings,
  settings,
  now,
}: {
  /** Everyone on the board; the night picks its own. */
  djs: PublicDj[];
  night: Night<NightMember> | null;
  /** For DJs with no night, their windows. */
  standings: Standing[];
  settings: Settings;
  /** Request time, from the page. */
  now: number;
}) {
  const djById = new Map(djs.map((d) => [d.id, d]));
  const byId = new Map(standings.map((s) => [s.id, s]));
  const judged = Boolean(night?.judged);
  const showRank = !judged && Boolean(night?.ranked) && settings.tally_visibility !== "hidden";

  const ordered: PublicDj[] = night
    ? night.djs.map((s) => djById.get(s.id)).filter((d): d is PublicDj => Boolean(d))
    : [...djs].sort((a, b) => a.stage_name.localeCompare(b.stage_name, "en", { sensitivity: "base" }));

  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
      {ordered.map((dj) => {
        if (judged && night) {
          return (
            <li key={dj.id} className="h-full">
              <NeonDjCard dj={dj} judged={{ result: night.results.get(dj.id) ?? null }} />
            </li>
          );
        }
        const s = byId.get(dj.id);
        // The card follows its night: a DJ who has gone on to a later night
        // still reads as final on the night that's over.
        const m = night?.djs.find((d) => d.id === dj.id);
        const openIso = night?.opensAt ?? s?.voting_opens_at ?? null;
        const opens = openIso ? Date.parse(openIso) : NaN;
        const closesIso = night?.closesAt ?? s?.voting_closes_at ?? null;
        const closes = closesIso ? Date.parse(closesIso) : NaN;
        const closed = Number.isFinite(closes) && closes <= now;
        const pending = !closed && Number.isFinite(opens) && opens > now;
        return (
          <li key={dj.id} className="h-full">
            <NeonDjCard
              dj={dj}
              rank={showRank ? (night?.ranks.get(dj.id) ?? null) : null}
              opensAt={pending ? openIso : null}
              closed={closed}
              finalVotes={closed ? ((m ? m.final_votes : s?.final_votes) ?? null) : null}
            />
          </li>
        );
      })}
    </ul>
  );
}
