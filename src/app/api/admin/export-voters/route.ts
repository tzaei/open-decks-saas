import { getSuperadminUser } from "@/lib/admin";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { decryptEmail } from "@/lib/crypto";
import { seasonStart } from "@/lib/audiences";
import { allVoterActivity, readAll } from "@/lib/season-votes";
import { seasonFromParam, voterInSeason } from "@/lib/seasons";
import { CURRENT_SEASON } from "@/lib/signup-terms";

export const dynamic = "force-dynamic";

/**
 * Voter CSV export, one season at a time.
 *
 * This is the one place stored emails are decrypted, so it is admin-gated and
 * limited to verified voters. Only people who opted in are marked as such —
 * the column is exported so the venue can filter before mailing anyone.
 *
 * `?season=1` exports Season 1; no param is the current season. A voter is in
 * a season's file when they voted for one of its DJs (djs.season), or never
 * voted and joined during it (by date, seasonStart). The vote count is that
 * season's only. Same rule as the Voters page, so the file matches the page.
 */
export async function GET(request: Request) {
  const user = await getSuperadminUser();
  if (!user) {
    return new Response("Not authorized.", { status: 401 });
  }

  const season = seasonFromParam(new URL(request.url).searchParams.get("season") ?? undefined, CURRENT_SEASON);
  const supabase = createSupabaseAdminClient();

  let data: {
    id: string;
    email_encrypted: string;
    verified_at: string | null;
    marketing_opt_in: boolean;
    created_at: string;
    flagged: boolean;
  }[];
  let activity: Awaited<ReturnType<typeof allVoterActivity>>["activity"];
  let since: string | null;
  try {
    [data, { activity }, since] = await Promise.all([
      readAll<(typeof data)[number]>((from, to) =>
        supabase
          .from("voters")
          .select("id, email_encrypted, verified_at, marketing_opt_in, created_at, flagged")
          .not("verified_at", "is", null)
          .order("created_at", { ascending: true })
          .range(from, to),
      ),
      allVoterActivity(supabase),
      seasonStart(),
    ]);
  } catch (error) {
    return new Response(`Export failed: ${(error as Error).message}`, { status: 500 });
  }

  const header = `email,verified_at,marketing_opt_in,flagged,created_at,season_${season}_votes`;
  const lines = data
    .filter((row) => voterInSeason(row, activity, season, since, CURRENT_SEASON))
    .map((row) => {
      let email = "(unreadable)";
      try {
        email = decryptEmail(row.email_encrypted);
      } catch {
        // A row encrypted under a rotated key should not sink the whole export.
      }
      return [
        csvCell(email),
        row.verified_at ?? "",
        row.marketing_opt_in ? "yes" : "no",
        row.flagged ? "yes" : "no",
        row.created_at,
        activity.get(row.id)?.get(season)?.votes ?? 0,
      ].join(",");
    });

  const csv = [header, ...lines].join("\n");
  const stamp = new Date().toISOString().slice(0, 10);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="open-decks-season-${season}-voters-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
