/**
 * Suspicion signals for the vote log.
 *
 * The hard part is that the most alarming-looking pattern — dozens of votes
 * from one IP in an hour — is exactly what a packed Wednesday at The Warehouse
 * produces from venue wifi. So nothing here blocks anything. Each signal is
 * scored, explained in plain language, and left for a human to judge.
 *
 * Pure functions on plain rows, so they can be tested without a database.
 */

export type VoteRow = {
  id: string;
  dj_id: string;
  voter_id: string;
  ip_hash: string | null;
  vote_date: string;
  created_at: string;
  user_agent: string | null;
};

export type VoterRow = {
  id: string;
  created_at: string;
  flagged: boolean;
  flag_reason: string | null;
  created_ip_hash: string | null;
};

export type Severity = "watch" | "suspicious";

export type Signal = {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** Votes this signal points at, so an admin can act on them. */
  voteIds: string[];
};

/** Machine-gun timing: humans don't vote five times in ten seconds. */
function burstSignals(votes: VoteRow[]): Signal[] {
  const byIp = new Map<string, VoteRow[]>();
  for (const vote of votes) {
    if (!vote.ip_hash) continue;
    const list = byIp.get(vote.ip_hash) ?? [];
    list.push(vote);
    byIp.set(vote.ip_hash, list);
  }

  const signals: Signal[] = [];
  for (const [ip, list] of byIp) {
    const sorted = [...list].sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
    );
    for (let i = 0; i + 4 < sorted.length; i++) {
      const span =
        (Date.parse(sorted[i + 4].created_at) - Date.parse(sorted[i].created_at)) /
        1000;
      if (span <= 20) {
        signals.push({
          id: `burst:${ip}`,
          severity: "suspicious",
          title: "Five votes in under 20 seconds",
          detail:
            `Five votes arrived from one network in ${Math.round(span)} seconds. ` +
            `A queue of people on venue wifi doesn't usually move that fast.`,
          voteIds: sorted.slice(i, i + 5).map((v) => v.id),
        });
        break;
      }
    }
  }
  return signals;
}

/**
 * Same device fingerprint, many accounts — but only when the network spread
 * agrees. A shared user agent alone is not evidence of anything: half the room
 * is carrying the same iPhone.
 */
function userAgentSignals(votes: VoteRow[]): Signal[] {
  const byAgent = new Map<string, VoteRow[]>();
  for (const vote of votes) {
    const agent = vote.user_agent?.trim();
    if (!agent) continue;
    const list = byAgent.get(agent) ?? [];
    list.push(vote);
    byAgent.set(agent, list);
  }

  const signals: Signal[] = [];
  for (const [agent, list] of byAgent) {
    const voters = new Set(list.map((v) => v.voter_id));
    const networks = new Set(list.map((v) => v.ip_hash).filter(Boolean));

    // An identical user agent on its own means almost nothing.
    //
    // On opening night this fired on ten accounts sharing
    // "iPhone; CPU iPhone OS 18_7 … Safari" — the most common phone string in
    // the country. They were on nine different networks, voting for six
    // different DJs, across seven hours, and one of them was the manager
    // working the door. Ten people with iPhones, reported to staff as a script.
    //
    // A false accusation is more expensive here than a missed one: acting on it
    // means voiding a real person's vote in a competition with a prize
    // attached. So the device string is only worth raising when the network
    // spread does not look like a crowd — one script runs from one or two
    // connections however many accounts it drives, while twenty real people on
    // the same phone model arrive from twenty different places.
    const concentrated = networks.size <= Math.max(2, Math.floor(voters.size / 4));

    if (voters.size >= 8 && concentrated) {
      signals.push({
        id: `agent:${agent.slice(0, 40)}`,
        severity: "suspicious",
        title: `${voters.size} accounts, one device, ${networks.size} network${networks.size === 1 ? "" : "s"}`,
        detail:
          `These votes share a browser and device string and arrive from only ` +
          `${networks.size} network${networks.size === 1 ? "" : "s"}. A crowd on the same phone model ` +
          `spreads across many connections; this does not.`,
        voteIds: list.map((v) => v.id),
      });
    }
    if (/curl|python|wget|node-fetch|axios|bot|headless/i.test(agent)) {
      signals.push({
        id: `tool:${agent.slice(0, 40)}`,
        severity: "suspicious",
        title: "Votes from an automated client",
        detail: `The browser identifies itself as "${agent.slice(0, 60)}", that's a script, not a phone.`,
        voteIds: list.map((v) => v.id),
      });
    }
  }
  return signals;
}

/** Lots of brand-new accounts voting immediately, all from one network. */
function freshAccountSignals(votes: VoteRow[], voters: VoterRow[]): Signal[] {
  const voterById = new Map(voters.map((v) => [v.id, v]));
  const byIp = new Map<string, Set<string>>();

  for (const vote of votes) {
    if (!vote.ip_hash) continue;
    const voter = voterById.get(vote.voter_id);
    if (!voter) continue;
    const ageMinutes =
      (Date.parse(vote.created_at) - Date.parse(voter.created_at)) / 60_000;
    if (ageMinutes > 5) continue; // Signed up and voted within five minutes.
    const set = byIp.get(vote.ip_hash) ?? new Set<string>();
    set.add(vote.voter_id);
    byIp.set(vote.ip_hash, set);
  }

  const signals: Signal[] = [];
  for (const [ip, voterSet] of byIp) {
    if (voterSet.size >= 10) {
      signals.push({
        id: `fresh:${ip}`,
        severity: "suspicious",
        title: `${voterSet.size} accounts created and used within minutes`,
        detail:
          `From one network, ${voterSet.size} brand-new addresses each signed up ` +
          `and voted inside five minutes. Worth a look before the night's counted.`,
        voteIds: votes
          .filter((v) => v.ip_hash === ip && voterSet.has(v.voter_id))
          .map((v) => v.id),
      });
    }
  }
  return signals;
}

/** Busy network — expected on a show night, surfaced but not alarming. */
function sharedNetworkSignals(votes: VoteRow[]): Signal[] {
  const byIp = new Map<string, VoteRow[]>();
  for (const vote of votes) {
    if (!vote.ip_hash) continue;
    const list = byIp.get(vote.ip_hash) ?? [];
    list.push(vote);
    byIp.set(vote.ip_hash, list);
  }

  return [...byIp.entries()]
    .filter(([, list]) => list.length >= 15)
    .map(([ip, list]) => ({
      id: `network:${ip}`,
      severity: "watch" as const,
      title: `${list.length} votes from one network`,
      detail:
        "Normal on a show night, everyone at the venue shares one address. " +
        "Only worth acting on if the timing or devices also look wrong.",
      voteIds: list.map((v) => v.id),
    }));
}

export function analyzeVotes(votes: VoteRow[], voters: VoterRow[]): Signal[] {
  const signals = [
    ...burstSignals(votes),
    ...userAgentSignals(votes),
    ...freshAccountSignals(votes, voters),
    ...sharedNetworkSignals(votes),
  ];

  // Loudest first: an admin scanning this should hit the real problems first.
  const order: Record<Severity, number> = { suspicious: 0, watch: 1 };
  return signals.sort(
    (a, b) => order[a.severity] - order[b.severity] || b.voteIds.length - a.voteIds.length,
  );
}
