import { savesAllowed, type RoundRules } from "@/lib/rounds";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A round's rules in the words Chris would say them out loud: "Round 1 ·
 * 3 judges, each scores out of 10 · judges only · top 6 go through". Same
 * facts as summarizeRound (lib/rounds), worded for the admin screens.
 */
export function roundInWords(r: RoundRules): string {
  if (r.kind === "draw") return `${r.name} · DJs drawn from the hat · fans vote, no judges`;
  const judges = r.judges ?? 0;
  const parts = [r.name];
  parts.push(`${plural(judges, "judge")}, ${judges === 1 ? "scoring" : "each scores"} out of ${r.judgeMax ?? 0}`);
  if (r.crowdMax > 0) parts.push(`the crowd scores out of ${r.crowdMax}`);
  parts.push(r.votePointsMax > 0 ? `fan votes add up to ${r.votePointsMax} points` : "judges only");
  if (r.advanceMode === "min_score") {
    parts.push(`${r.minScore ?? 0} points or more ${r.kind === "final" ? "wins" : "goes through"}`);
  } else if (r.kind === "final" && (r.advanceCount ?? 1) === 1) {
    parts.push("highest score wins");
  } else {
    parts.push(`top ${r.advanceCount ?? 0} ${r.kind === "final" ? "win" : "go through"}`);
  }
  const saves = savesAllowed(r);
  if (saves > 0) parts.push(`judges can save up to ${saves}`);
  return parts.join(" · ");
}
