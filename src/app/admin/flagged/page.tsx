import { redirect } from "next/navigation";

import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { decryptEmail } from "@/lib/crypto";
import { AdminPage, Panel } from "../Chrome";
import { ownerOnly } from "../OwnerOnly";
import { PillSubmit } from "../SubmitButton";
import { setVoterFlag } from "../actions";
import { SeasonSwitch, pickSeason, seasonHref } from "../SeasonSwitch";
import { seasonStart } from "@/lib/audiences";
import { flagWords } from "@/lib/flag-words";
import { readAll } from "@/lib/season-votes";
import { voterActivity, voterInSeason } from "@/lib/seasons";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { ConfirmForm } from "../ConfirmForm";
import { MANUAL_FLAG, flagSummary } from "./flag-summary";

export const dynamic = "force-dynamic";
export const metadata = { title: "Flagged", robots: { index: false } };

/**
 * Every flagged account, and why.
 *
 * Competitors ask why one of their voters was flagged, and until now the only
 * answer available was scrolling the vote log looking for a marker. That is
 * not an answer anybody can give with confidence, and "we think it was
 * suspicious" is the worst possible thing to tell someone whose friend voted
 * in good faith.
 *
 * So this page states the case for each one: the reason recorded at the time,
 * who the account looked like, when it was made, whether it ever confirmed an
 * email, which competitor it voted for, and whether that vote still counts.
 * Grouped by competitor first, because that is the shape of the question when
 * it arrives.
 *
 * Read-only. Flagging and clearing stay on the voters page, where the audit
 * log already records who did it.
 */

type Voter = {
  id: string;
  email_encrypted: string;
  flag_reason: string | null;
  created_at: string;
  verified_at: string | null;
  created_ip_hash: string | null;
};

type Vote = {
  voter_id: string;
  dj_id: string;
  vote_date: string;
  created_at: string;
  ip_hash: string | null;
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** The reason, split into a kind and the detail after the colon. */
function readReason(raw: string | null): { kind: string; detail: string } {
  const text = (raw ?? "").trim();
  if (!text) return { kind: "unknown", detail: "No reason was recorded." };
  const at = text.indexOf(":");
  if (at < 0) return { kind: text, detail: "" };
  return { kind: text.slice(0, at).trim(), detail: text.slice(at + 1).trim() };
}

const KIND_LABEL: Record<string, string> = {
  "duplicate-identity":
    "The address is a near-copy of another one that had already voted, differing by a character or using the same name at a different domain.",
  auto: "Several brand-new accounts voted for the same competitor from one network within minutes of each other.",
  voided: "Part of the week one cluster review. These votes were removed from the counts.",
  unknown: "Flagged by hand, with no reason recorded.",
  "disposable-domain": "The address is at a throwaway email service, the kind used to make accounts in bulk.",
  [MANUAL_FLAG]: "Flagged by a member of staff from the Voters page.",
};

function safeEmail(encrypted: string): string {
  try {
    return decryptEmail(encrypted);
  } catch {
    return "(address unreadable — encrypted under a rotated key)";
  }
}

export default async function FlaggedPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const blocked = await ownerOnly("/admin/flagged", "Flagged");
  if (blocked) return blocked;

  const params = await searchParams;
  const season = pickSeason(params);
  const isCurrent = season === CURRENT_SEASON;

  const supabase = createSupabaseAdminClient();

  const { data: flaggedRows } = await supabase
    .from("voters")
    .select("id, email_encrypted, flag_reason, created_at, verified_at, created_ip_hash")
    .eq("flagged", true)
    .order("created_at", { ascending: false });
  const allFlagged = (flaggedRows ?? []) as Voter[];

  // Their votes, in batches — `in` on 82 ids at once is fine, but the vote
  // table is the one that has already been truncated by a 1000-row cap once
  // this season, so it is read deliberately.
  const allVotes: Vote[] = [];
  for (let i = 0; i < allFlagged.length; i += 50) {
    const slice = allFlagged.slice(i, i + 50).map((f) => f.id);
    // Paged too: fifty accounts voting daily can pass the 1,000-row cap.
    const data = await readAll<Vote>((from, to) =>
      supabase
        .from("votes")
        .select("voter_id, dj_id, vote_date, created_at, ip_hash")
        .in("voter_id", slice)
        .order("created_at")
        .range(from, to),
    );
    allVotes.push(...data);
  }

  const [{ data: djRows }, since] = await Promise.all([
    supabase.from("djs").select("id, stage_name, slug, season"),
    seasonStart(),
  ]);
  const djName = new Map((djRows ?? []).map((d) => [d.id as string, d.stage_name as string]));
  const djSeason = new Map((djRows ?? []).map((d) => [d.id as string, (d.season as number | null) ?? 1]));

  /*
   * One season at a time. A flag is on the account, not on a season (the
   * voters table has one flag per person), so an account is listed under a
   * season when it voted for one of that season's DJs (djs.season), or, with
   * no vote still counting, by the date it was made (seasonStart). Its votes
   * and every count on the page are that season's only.
   */
  const activity = voterActivity(allVotes, djSeason);
  const flaggedIn = (s: number) =>
    allFlagged.filter((v) => voterInSeason(v, activity, s, since, CURRENT_SEASON));
  const flagged = flaggedIn(season);
  const counts = Object.fromEntries(
    [CURRENT_SEASON, CURRENT_SEASON - 1].filter((s) => s >= 1).map((s) => [s, flaggedIn(s).length]),
  );
  const votes = allVotes.filter((v) => djSeason.get(v.dj_id) === season);
  const onlyDj =
    typeof params.dj === "string" && djSeason.get(params.dj) === season ? params.dj : null;
  const hrefFor = (dj: string | null) => seasonHref("/admin/flagged", season, { dj });

  // How many accounts share each signup network, so "one network" can be shown
  // as a number rather than asserted.
  const networkCount = new Map<string, number>();
  for (const v of flagged) {
    if (!v.created_ip_hash) continue;
    networkCount.set(v.created_ip_hash, (networkCount.get(v.created_ip_hash) ?? 0) + 1);
  }

  const votesByVoter = new Map<string, Vote[]>();
  for (const v of votes) {
    votesByVoter.set(v.voter_id, [...(votesByVoter.get(v.voter_id) ?? []), v]);
  }

  // Which competitors are affected, and by how much.
  const affected = new Map<string, number>();
  for (const v of votes) {
    affected.set(v.dj_id, (affected.get(v.dj_id) ?? 0) + 1);
  }
  const affectedList = [...affected.entries()]
    .map(([id, count]) => ({ id, name: djName.get(id) ?? "Unknown", count }))
    .sort((a, b) => b.count - a.count);

  const shown = onlyDj
    ? flagged.filter((v) => (votesByVoter.get(v.id) ?? []).some((x) => x.dj_id === onlyDj))
    : flagged;

  const byKind = new Map<string, number>();
  for (const v of flagged) {
    const { kind } = readReason(v.flag_reason);
    byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
  }

  return (
    <AdminPage
      title="Flagged accounts"
      width="max-w-5xl"
      intro={`Every flagged account that voted in Season ${season}, with the reason written down at the time and what it voted for. This is the page to read from when a competitor asks why one of their voters was flagged. A flagged account can't vote until the flag is cleared on the Voters page.`}
    >
      <SeasonSwitch path="/admin/flagged" season={season} counts={counts} noun="flagged" />

      <Panel title="What was flagged, and why">
        <p className={`text-lg font-semibold ${flagged.length ? "text-gold" : "text-bone"}`}>
          {flagSummary(flagged.length, votes.length)}
        </p>

        {byKind.size > 0 && (
        <div className="mt-5 flex flex-col gap-3 border-t border-bone/10 pt-4">
          {[...byKind.entries()].map(([kind, count]) => (
            <div key={kind}>
              <p className="text-sm text-haze font-medium">
                {flagWords(kind, true)} · {count}
              </p>
              {KIND_LABEL[kind] && (
                <p className="mt-1 text-sm leading-relaxed text-bone-dim">{KIND_LABEL[kind]}</p>
              )}
            </div>
          ))}
        </div>
        )}

        {/* A flag is not a deletion. Worth stating plainly on the page staff
            will read from when answering a competitor. */}
        <p className="mt-5 rounded-lg border border-gold/30 bg-gold/[0.06] px-4 py-3 text-sm leading-relaxed text-bone">
          {`A flag stops the account voting and marks it for a look. It does not remove a vote on its own: the ${votes.length} Season ${season} ${votes.length === 1 ? "vote" : "votes"} listed below still count. Votes only come off when someone removes them on the Voters page, and that is recorded in the activity log.`}
        </p>
      </Panel>

      {affectedList.length > 0 && (
        <Panel title="Competitors with flagged votes">
          <p className="-mt-1 mb-4 text-sm leading-relaxed text-bone-dim">
            Only these competitors have a flagged account among their live
            votes. Tap one to see just those accounts.
          </p>
          <ul className="flex flex-wrap gap-2">
            <li>
              <a
                href={hrefFor(null)}
                className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm ${
                  onlyDj
                    ? "border-bone/20 text-bone-dim hover:border-bone hover:text-bone"
                    : "border-haze bg-haze font-semibold text-basement"
                }`}
              >
                Everyone {flagged.length}
              </a>
            </li>
            {affectedList.map((d) => (
              <li key={d.id}>
                <a
                  href={hrefFor(d.id)}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm ${
                    onlyDj === d.id
                      ? "border-haze bg-haze font-semibold text-basement"
                      : "border-bone/20 text-bone-dim hover:border-bone hover:text-bone"
                  }`}
                >
                  {d.name} {d.count}
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title={onlyDj ? `Flagged accounts that voted for ${djName.get(onlyDj) ?? "this DJ"}` : "Every flagged account"}>
        {shown.length === 0 ? (
          <p className="text-base text-bone-dim">
            {isCurrent
              ? `No flagged accounts in Season ${season}. Nothing to do here.`
              : `No flagged accounts in Season ${season}.`}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {shown.map((v) => {
              const { kind, detail } = readReason(v.flag_reason);
              const theirVotes = votesByVoter.get(v.id) ?? [];
              const sharing = v.created_ip_hash
                ? (networkCount.get(v.created_ip_hash) ?? 1)
                : 1;

              return (
                <li key={v.id} className="rounded-xl border border-gold/30 border-l-4 border-l-gold bg-basement/60 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <span className="break-all text-base font-bold text-bone">
                      {safeEmail(v.email_encrypted)}
                    </span>
                    <span className="shrink-0 rounded-full border border-haze/40 bg-haze/[0.08] px-2.5 py-0.5 text-sm text-haze font-medium">
                      {flagWords(v.flag_reason, true)}
                    </span>
                  </div>

                  {detail && (
                    <p className="mt-2 text-[0.9375rem] leading-relaxed text-bone">
                      <span className="font-semibold text-gold">Why: </span>
                      {kind.toLowerCase() === MANUAL_FLAG ? `Reason given: ${detail}` : detail}
                    </p>
                  )}

                  <dl className="mt-3 grid gap-x-6 gap-y-2 rounded-lg bg-bone/[0.04] px-3 py-2.5 text-sm font-medium sm:grid-cols-3">
                    <div>
                      <dt className="text-bone-dim">Account made</dt>
                      <dd className="mt-0.5 text-bone">{when(v.created_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-bone-dim">Email confirmed</dt>
                      <dd
                        className={`mt-0.5 ${v.verified_at ? "text-bone" : "text-gold"}`}
                      >
                        {v.verified_at ? when(v.verified_at) : "Never"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-bone-dim">Signed up from</dt>
                      <dd className="mt-0.5 text-bone">
                        {v.created_ip_hash
                          ? sharing > 1
                            ? `A network shared with ${sharing - 1} other flagged ${
                                sharing - 1 === 1 ? "account" : "accounts"
                              }`
                            : "A network of its own"
                          : "Not recorded"}
                      </dd>
                    </div>
                  </dl>

                  {/* Let a real person vote again (a family on one wifi, say),
                      after a confirm. This season only: a finished season is a
                      record. Owner-only page, and the action is audited. */}
                  {isCurrent && (
                    <ConfirmForm
                      action={setVoterFlag}
                      message={`Clear the flag on ${safeEmail(v.email_encrypted)}? They can vote again straight away.`}
                      className="mt-3"
                    >
                      <input type="hidden" name="id" value={v.id} />
                      <input type="hidden" name="flagged" value="false" />
                      <PillSubmit full={false}>Clear flag: let them vote</PillSubmit>
                    </ConfirmForm>
                  )}

                  <div className="mt-3 rounded-lg border border-bone/10 bg-basement px-4 py-3">
                    <p className="text-sm text-bone-dim font-medium">
                      Votes that still count
                    </p>
                    {theirVotes.length === 0 ? (
                      <p className="mt-1.5 text-sm text-bone-dim">
                        None. This account has no vote in the counts, either
                        because it never cast one or because its votes were
                        voided.
                      </p>
                    ) : (
                      <ul className="mt-2 flex flex-col gap-1.5">
                        {theirVotes
                          .slice()
                          .sort((a, b) => a.created_at.localeCompare(b.created_at))
                          .map((vote, i) => (
                            <li
                              key={`${vote.voter_id}-${i}`}
                              className="flex flex-wrap items-baseline gap-x-3 text-sm"
                            >
                              <span className="font-semibold text-bone">
                                {djName.get(vote.dj_id) ?? "Unknown DJ"}
                              </span>
                              <span className="text-sm text-bone-dim font-medium">
                                {when(vote.created_at)} · counted for{" "}
                                {new Date(`${vote.vote_date}T12:00:00Z`).toLocaleDateString("en-US", {
                                  timeZone: "UTC",
                                  month: "short",
                                  day: "numeric",
                                })}
                              </span>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </AdminPage>
  );
}
