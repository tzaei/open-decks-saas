import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";
import { voterActivity, type SeasonActivity } from "./seasons";

type Client = ReturnType<typeof createSupabaseAdminClient>;

/**
 * Every row of a query, a page at a time.
 *
 * A single select stops at the project's row cap (1,000), which silently
 * truncated the voter page's counts: "50,000" in `.limit()` is a request, not
 * a promise. Pages until a short page comes back, or `max` rows.
 */
export async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  max = 200_000,
): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; from < max; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < size) break;
  }
  return out;
}

/** Every DJ's season (djs.season), by id. A vote belongs to its DJ's season. */
export async function djSeasons(supabase: Client): Promise<Map<string, number>> {
  const rows = await readAll<{ id: string; season: number | null }>((from, to) =>
    supabase.from("djs").select("id, season").order("id").range(from, to),
  );
  return new Map(rows.map((d) => [d.id, d.season ?? 1]));
}

/**
 * What every voter did in each season: how many votes and when the last was,
 * counted through the DJ each vote was for.
 */
export async function allVoterActivity(
  supabase: Client,
): Promise<{ activity: Map<string, Map<number, SeasonActivity>>; djSeason: Map<string, number> }> {
  const [djSeason, votes] = await Promise.all([
    djSeasons(supabase),
    readAll<{ voter_id: string; dj_id: string; created_at: string }>((from, to) =>
      supabase.from("votes").select("voter_id, dj_id, created_at").order("id").range(from, to),
    ),
  ]);
  return { activity: voterActivity(votes, djSeason), djSeason };
}
