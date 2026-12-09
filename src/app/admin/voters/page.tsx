import Link from "next/link";
import { redirect } from "next/navigation";

import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { looksDisposable } from "@/lib/voting";
import { decryptEmail } from "@/lib/crypto";
import { removeVoterVotes, setVoterFlag } from "../actions";
import { ConfirmForm } from "../ConfirmForm";
import { AdminPage } from "../Chrome";
import { PillSubmit } from "../SubmitButton";
import { SeasonSwitch, pickSeason, seasonHref } from "../SeasonSwitch";
import { seasonStart } from "@/lib/audiences";
import { allVoterActivity, readAll } from "@/lib/season-votes";
import { voterInSeason } from "@/lib/seasons";
import { flagWords } from "@/lib/flag-words";
import { flagSummary } from "../flagged/flag-summary";
import { FlagVoter } from "./FlagVoter";
import { CURRENT_SEASON } from "@/lib/signup-terms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Voters", robots: { index: false } };

/**
 * Who is voting.
 *
 * Emails are decrypted here and nowhere else on the public site — this page and
 * the CSV export are the only two readers. Shown because "who is this account"
 * is the question an admin actually has when a signal fires, and a hash can't
 * answer it.
 */
export default async function VotersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  if (!(await getAdminUser())) redirect("/admin/sign-in");
  const isSuper = Boolean(await getSuperadminUser());

  /*
   * Voters are people, not season rows: one account per email, kept across
   * seasons. What they did is per season: a vote counts toward the season of
   * the DJ it was for (djs.season). So each season lists the accounts that
   * voted in it, with that season's count and last vote, plus accounts that
   * never voted, by the date they were made (seasonStart). Someone who voted
   * in both seasons is on both lists, with each season's own numbers.
   *
   * Every row is read, a page at a time: the old single select stopped at
   * the 1,000-row cap, so counts were short once the vote table outgrew it.
   */
  const params = await searchParams;
  const season = pickSeason(params);
  // Find one person: part of their email, from a "Search" box.
  const query = (typeof params.q === "string" ? params.q : "").trim().toLowerCase();
  const isCurrent = season === CURRENT_SEASON;
  const supabase = createSupabaseAdminClient();

  const [voters, { activity }, since] = await Promise.all([
    readAll<{
      id: string;
      email_encrypted: string;
      verified_at: string | null;
      marketing_opt_in: boolean;
      flagged: boolean;
      flag_reason: string | null;
      created_at: string;
      created_ip_hash: string | null;
    }>((from, to) =>
      supabase
        .from("voters")
        .select("id, email_encrypted, verified_at, marketing_opt_in, flagged, flag_reason, created_at, created_ip_hash")
        .order("created_at", { ascending: false })
        .range(from, to),
    ),
    allVoterActivity(supabase),
    seasonStart(),
  ]);

  const inSeason = (s: number) => voters.filter((v) => voterInSeason(v, activity, s, since, CURRENT_SEASON));
  const counts = Object.fromEntries([CURRENT_SEASON, CURRENT_SEASON - 1].filter((s) => s >= 1).map((s) => [s, inSeason(s).length]));

  const rows = inSeason(season).map((voter) => {
    const mine = activity.get(voter.id)?.get(season);
    let email = "(unreadable)";
    try {
      email = decryptEmail(voter.email_encrypted);
    } catch {
      // A row encrypted under a rotated key shouldn't break the whole page.
    }
    return {
      ...voter,
      email,
      disposable: email !== "(unreadable)" && looksDisposable(email),
      votes: mine?.votes ?? 0,
      last: mine?.last ?? null,
      // Votes in other seasons, so "0 votes" here isn't read as "never voted".
      elsewhere: [...(activity.get(voter.id)?.entries() ?? [])]
        .filter(([s]) => s !== season)
        .map(([s, a]) => `${a.votes} in Season ${s}`),
    };
  });

  const shownRows = query ? rows.filter((r) => r.email.toLowerCase().includes(query)) : rows;
  const verified = rows.filter((r) => r.verified_at).length;
  const flaggedRows = rows.filter((r) => r.flagged);
  const flaggedVotes = flaggedRows.reduce((sum, r) => sum + r.votes, 0);
  const disposable = rows.filter((r) => r.disposable).length;

  return (
    <AdminPage
      title="Who's voting"
      width="max-w-6xl"
      intro={`Everyone who voted for a Season ${season} DJ, with their Season ${season} votes. One account per email address, so someone who voted in both seasons is on both lists.`}
      action={
        isSuper ? (
        <Link
          href={seasonHref("/api/admin/export-voters", season)}
          className="inline-flex min-h-11 items-center rounded-full border border-bone/20 px-5 text-sm font-semibold text-bone transition-colors hover:border-gold hover:text-gold"
        >
          Download Season {season} list
        </Link>
        ) : undefined
      }
    >
      <SeasonSwitch path="/admin/voters" season={season} counts={counts} noun="voters" />

      {isCurrent && isSuper && (
        <p className="text-base leading-relaxed text-bone-dim">
          {`Flag stops an account voting until the flag is cleared. Remove votes takes away only that account's Season ${season} votes and can't be undone.`}
        </p>
      )}

      <form method="get" className="flex gap-2">
        {season !== CURRENT_SEASON && <input type="hidden" name="season" value={season} />}
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Find someone by email…"
          className="min-h-11 min-w-0 flex-1 rounded-full border border-bone/15 bg-basement px-4 text-base text-bone outline-none focus:border-haze"
        />
        <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-5 text-sm font-semibold text-bone hover:border-bone">
          Search
        </button>
      </form>
      {query && (
        <p className="text-base text-bone-dim">
          {shownRows.length === 0 ? "Nobody matches" : `${shownRows.length} ${shownRows.length === 1 ? "match" : "matches"}`} for &ldquo;{query}&rdquo;.{" "}
          <Link href={seasonHref("/admin/voters", season)} className="underline">Show everyone</Link>
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label={`Season ${season} accounts`} value={rows.length} />
        <Stat label="Confirmed their email" value={verified} />
        <Stat label="Throwaway addresses" value={disposable} warn />
        <p
          className={`col-span-2 text-base sm:col-span-3 ${flaggedRows.length ? "text-gold" : "text-bone-dim"}`}
        >
          {flagSummary(flaggedRows.length, flaggedVotes)}
          {flaggedRows.length > 0 && isSuper && (
            <>
              {" · "}
              <Link href={seasonHref("/admin/flagged", season)} className="underline underline-offset-2">
                See why
              </Link>
            </>
          )}
        </p>
      </section>

      {shownRows.length === 0 && !query ? (
        <p className="rounded-xl border border-bone/12 bg-panel p-6 text-center text-base text-bone-dim">
          {isCurrent
            ? `Nobody has voted for a Season ${season} DJ yet. People appear here the first time they confirm their email to vote.`
            : `Nobody voted in Season ${season}.`}
        </p>
      ) : (
        <>
          {/* Phone: a card per voter. The columns that matter on a small screen
              are who they are and whether anything is wrong with them. */}
          <ul className="mt-6 flex flex-col gap-2 sm:hidden">
          {shownRows.map((voter) => (
            <li
              key={voter.id}
              className={`rounded-xl border p-3 ${
                voter.flagged ? "border-gold/50 bg-gold/[0.06]" : "border-smoke-2 bg-smoke"
              }`}
            >
              <p className="break-all text-base text-bone">{voter.email}</p>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold text-bone">
                  {voter.votes} Season {season} {voter.votes === 1 ? "vote" : "votes"}
                </span>
                {voter.elsewhere.length > 0 && (
                  <span className="text-bone-dim">(also {voter.elsewhere.join(", ")})</span>
                )}
                <span className="text-bone-dim">joined {day(voter.created_at)}</span>
                {!voter.verified_at && <span className="text-bone-dim">email not confirmed</span>}
                {voter.disposable && <span className="text-gold">throwaway address</span>}
              </div>
              <Status voter={voter} />

              {isCurrent && isSuper && (
              <div className="mt-3 flex gap-2 border-t border-bone/10 pt-3">
                {voter.flagged ? (
                  <ConfirmForm action={setVoterFlag} message={clearMessage(voter.email)} className="flex-1">
                    <input type="hidden" name="id" value={voter.id} />
                    <input type="hidden" name="flagged" value="false" />
                    <PillSubmit>Clear flag</PillSubmit>
                  </ConfirmForm>
                ) : (
                  <div className="flex-1">
                    <FlagVoter id={voter.id} email={voter.email} />
                  </div>
                )}
                {voter.votes > 0 && (
                  <ConfirmForm
                    action={removeVoterVotes}
                    message={voidMessage(voter.votes, season)}
                    className="flex-1"
                  >
                    <input type="hidden" name="id" value={voter.id} />
                    <input type="hidden" name="season" value={season} />
                    <PillSubmit>Remove votes</PillSubmit>
                  </ConfirmForm>
                )}
              </div>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-8 hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[52rem] border-collapse text-left">
            <thead>
              <tr className="border-b border-bone/10">
                {["Email", "Joined", `Season ${season} votes`, "Last vote", "Status", ""].map((h) => (
                  <th key={h} className="py-2 pr-4 text-sm font-normal text-bone-dim">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownRows.map((voter) => (
                <tr
                  key={voter.id}
                  className={`border-b border-bone/10 ${
                    voter.flagged
                      ? "bg-gold/[0.05]"
                      : flagWords(voter.flag_reason, false) !== "OK"
                        ? "bg-reflection/[0.05]"
                        : ""
                  }`}
                >
                  <td className="max-w-[18rem] truncate py-2.5 pr-4 text-sm text-bone">
                    {voter.email}
                    {voter.disposable && (
                      <span className="ml-2 rounded bg-gold/20 px-1.5 py-0.5 text-sm text-gold">throwaway</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-sm text-bone-dim">{day(voter.created_at)}</td>
                  <td className="py-2.5 pr-4 text-sm text-bone">
                    {voter.votes}
                    {voter.elsewhere.length > 0 && (
                      <span className="block text-sm text-bone-dim">also {voter.elsewhere.join(", ")}</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-sm text-bone-dim">{voter.last ? when(voter.last) : "-"}</td>
                  <td className="py-2.5 pr-4">
                    <Status voter={voter} />
                  </td>
                  <td className="py-2.5">
                    {isCurrent && isSuper && (
                    <div className="flex gap-2">
                      {voter.flagged ? (
                        <ConfirmForm action={setVoterFlag} message={clearMessage(voter.email)}>
                          <input type="hidden" name="id" value={voter.id} />
                          <input type="hidden" name="flagged" value="false" />
                          <PillSubmit full={false}>Clear flag</PillSubmit>
                        </ConfirmForm>
                      ) : (
                        <FlagVoter id={voter.id} email={voter.email} full={false} />
                      )}
                      {voter.votes > 0 && (
                        <ConfirmForm action={removeVoterVotes} message={voidMessage(voter.votes, season)}>
                          <input type="hidden" name="id" value={voter.id} />
                          <input type="hidden" name="season" value={season} />
                          <PillSubmit full={false}>Remove votes</PillSubmit>
                        </ConfirmForm>
                      )}
                    </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </>
      )}
    </AdminPage>
  );
}

function Stat({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: number;
  warn?: boolean;
}) {
  return (
    <div className="rounded-xl border border-bone/12 bg-panel p-4">
      <p
        className={`font-display text-3xl font-extrabold leading-none ${
          warn && value > 0 ? "text-gold" : "text-bone"
        }`}
      >
        {value.toLocaleString()}
      </p>
      <p className="mt-2 text-sm text-bone-dim">
        {label}
      </p>
    </div>
  );
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", month: "short", day: "numeric", year: "numeric" });
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function clearMessage(email: string): string {
  return `Clear the flag on ${email}? They can vote again straight away.`;
}

function voidMessage(votes: number, season: number): string {
  return `Remove this account's ${votes} Season ${season} ${votes === 1 ? "vote" : "votes"}? They come off the DJs' totals. Votes from other seasons are not touched. This cannot be undone.`;
}

/** Flagged, worth a look, or fine: in words, with the stored detail under it. */
function Status({ voter }: { voter: { flagged: boolean; flag_reason: string | null; verified_at: string | null } }) {
  const words = flagWords(voter.flag_reason, voter.flagged);
  const tone = voter.flagged ? "text-gold" : words === "OK" ? "text-acid" : "text-reflection";
  return (
    <p className={`mt-1 text-sm ${tone}`}>
      {words === "OK" && !voter.verified_at ? <span className="text-bone-dim">Not confirmed yet</span> : words}
    </p>
  );
}
