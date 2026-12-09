import { redirect } from "next/navigation";

import { AdminPage, Panel, Pill, Row } from "../Chrome";
import { getAdminUser, getSuperadminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { SignupSearch } from "./SignupSearch";
import { denverNightOf } from "@/lib/dates";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { SeasonSwitch, pickSeason } from "../SeasonSwitch";
import { seasonOfTerms } from "@/lib/seasons";
import { signupsStatus } from "@/lib/signups-state";
import { SubmitButton } from "../SubmitButton";
import { setSignupsState } from "./actions";
import { entryCounts } from "./counts";
import { requestNow } from "@/lib/request-now";
import { loadDrawTarget, nightWords } from "@/lib/draw-target";
import type { DrawFor } from "./draw-for";

export const dynamic = "force-dynamic";
export const metadata = { title: "Check-in & draw", robots: { index: false } };

/**
 * Check-in & draw: the hat.
 *
 * One page for a draw night. Check people in as they arrive; a name can only
 * be drawn once that person is checked in. The old "Who's here" page did the
 * same check-in on a second list and now sends people here.
 *
 * Everyone who has entered, newest first, with the pending ones separated out —
 * on a draw night the only question is who is still in the pool, and making
 * staff scroll past everybody already drawn to find them is how the wrong name
 * gets pulled.
 */
export default async function SignupsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin");
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/sign-in");
  const isSuper = Boolean(await getSuperadminUser());

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("signups")
    .select("*")
    .order("created_at", { ascending: false });

  // The hat is per season. Season 1's entries stay readable but are not in
  // tonight's draw: they signed Season 1's agreement, not this one.
  const params = await searchParams;
  const season = pickSeason(params);
  const all = data ?? [];
  const seasonOf = (e: Record<string, unknown>) =>
    typeof e.season === "number" ? e.season : seasonOfTerms(e.terms_version as string | null);
  const entries = all.filter((e) => seasonOf(e) === season);
  const otherSeason = season === CURRENT_SEASON ? CURRENT_SEASON - 1 : CURRENT_SEASON;
  // Counted the way the list below counts them: declined and duplicate
  // entries aren't entries, so the button and "N entered" agree.
  const otherCount = entryCounts(
    all.filter((e) => seasonOf(e) === otherSeason) as Parameters<typeof entryCounts>[0],
    "",
  ).entered;
  const entryState = await signupsStatus();
  const open = entryState.open;
  const nowMs = await requestNow();
  const today = denverNightOf(new Date(nowMs));
  // Which night check-ins and draws are for: tonight's, or on a day that isn't
  // an Open Decks night, this week's (still before its voting closes). The
  // rows ask staff to confirm anything that isn't tonight.
  const target = season === CURRENT_SEASON ? await loadDrawTarget(CURRENT_SEASON, nowMs) : null;
  const tonight = target && target.kind === "late" ? target.date : today;
  const counts = entryCounts(entries, tonight);
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(":00", "");
  const drawFor: DrawFor | null = target
    ? {
        kind: target.kind,
        eventId: target.kind === "new" ? null : target.night.id,
        label: target.kind === "new" ? "a new night" : target.night.label.trim() || "this week's night",
        day: nightWords(target.date),
        voting:
          target.kind !== "new" && target.night.vote_opens_at && target.night.vote_closes_at
            ? `Voting opens ${fmt(target.night.vote_opens_at)} and closes ${fmt(target.night.vote_closes_at)}.`
            : null,
        votingOpen:
          target.kind === "late" && Boolean(target.night.vote_opens_at) && Date.parse(target.night.vote_opens_at!) <= nowMs,
      }
    : null;

  return (
    <AdminPage
      title="Check-in & draw"
      intro={
        season === CURRENT_SEASON
          ? "Check people in as they arrive, then draw from who's here."
          : `Season ${season}'s entries, kept as the record.`
      }
    >
      <SeasonSwitch
        path="/admin/signups"
        season={season}
        counts={{ [season]: counts.entered, [otherSeason]: otherCount }}
        noun="entries"
      />

      {error && (
        <Panel title="Can't read the entries">
          <p className="text-sm leading-relaxed text-bone-dim">{error.message}</p>
        </Panel>
      )}

      {drawFor && drawFor.kind !== "tonight" && (
        <div role="status" className="rounded-2xl border-2 border-gold/60 bg-gold/[0.08] px-4 py-3.5 sm:px-5">
          <p className="text-base font-bold text-gold">Today isn&apos;t an Open Decks night</p>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-bone">
            {drawFor.kind === "late" ? (
              <>
                Anyone you check in or draw today goes on <strong>{drawFor.label}</strong> ({drawFor.day}), this
                week&apos;s night. You&apos;ll be asked to confirm each one.{drawFor.voting ? ` ${drawFor.voting}` : ""}
              </>
            ) : (
              <>
                There&apos;s no Open Decks night on the calendar today. Drawing someone makes a new night for today, and
                you&apos;ll be asked to confirm it first. To add to a night that&apos;s already happened, its voting must
                still be open.
              </>
            )}
          </p>
        </div>
      )}

      {/* One list, filtered: search, chips, names, straight away. */}
      <Panel padded={false}>
        <SignupSearch
          entries={entries}
          canDelete={isSuper}
          nightKey={tonight}
          nowMs={nowMs}
          drawFor={drawFor}
          readOnly={season !== CURRENT_SEASON}
        />
      </Panel>

      {season === CURRENT_SEASON && (
        <Panel padded={false}>
          <Row
            action={
              isSuper && !entryState.seasonOver ? (
                <form action={setSignupsState}>
                  <input type="hidden" name="open" value={open ? "no" : "yes"} />
                  <SubmitButton tone={open ? "quiet" : "primary"} pendingLabel="Saving…">
                    {open ? "Close entries" : "Open entries"}
                  </SubmitButton>
                </form>
              ) : undefined
            }
          >
            <p className="flex flex-wrap items-center gap-2">
              <Pill tone={open ? "acid" : "dim"}>{open ? "Entries open" : "Entries closed"}</Pill>
            </p>
            <p className="mt-1 text-sm leading-snug text-bone-dim">
              {entryState.seasonOver
                ? `Closed automatically: this season's ${entryState.drawNights} are over, so nobody else can enter. The website says to keep an eye out for next season. Adding another one to the Calendar opens it again.`
                : open
                  ? "The sign-up form is on the website, so anyone can enter."
                  : "The sign-up form is hidden. Nobody already in the hat is affected."}
              {isSuper || entryState.seasonOver ? "" : " Only the owner can change this."}
            </p>
          </Row>
        </Panel>
      )}
    </AdminPage>
  );
}
