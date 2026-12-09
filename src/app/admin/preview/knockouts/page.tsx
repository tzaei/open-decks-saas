import Link from "next/link";
import { redirect } from "next/navigation";

import { NightTabs } from "@/components/NightTabs";
import { SeasonChallengers } from "@/components/SeasonChallengers";
import { getAdminUser } from "@/lib/admin";
import { isSupabaseConfigured } from "@/lib/data";
import { requestNow } from "@/lib/request-now";
import { publicBattleDjs, type PublicBattle, type PublicChallengers } from "@/lib/s2-challengers";
import { loadKnockoutPreview } from "@/lib/s2-challengers-data";
import { CURRENT_SEASON } from "@/lib/signup-terms";
import { Panel } from "../../Chrome";
import { HINT } from "../../ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Preview: Knockouts", robots: { index: false, follow: false } };

const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Staff only: the front page's Knockouts tab as it will look once the
 * battles are locked and the schedule confirmed, before anyone does either.
 *
 * Not locked yet: worked out from the Open Decks results as they stand
 * (ties by the draw), paired top v bottom with the three-way at the bottom,
 * and spread across the upcoming Knockout nights the way "Spread the
 * battles" would. Already locked: the real battles and the real schedule.
 * Read-only: nothing is saved and nobody is emailed. The same public
 * component the front page uses draws it, so what shows here is what fans get.
 */
export default async function KnockoutsPreviewPage() {
  if (!isSupabaseConfigured()) redirect("/admin");
  const user = await getAdminUser();
  if (!user) redirect("/admin/sign-in");
  const now = await requestNow();
  const preview = await loadKnockoutPreview(CURRENT_SEASON, now);

  return (
    <main id="main" className="flex-1">
      <div
        role="note"
        className="sticky top-0 z-30 border-b border-bone/10 bg-basement/90 px-4 py-2.5 backdrop-blur sm:px-6 lg:px-8"
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2">
          <span className="shrink-0 rounded-full border border-gold/60 px-2.5 py-0.5 font-mono text-[0.68rem] font-bold uppercase tracking-[0.14em] text-gold">
            Preview
          </span>
          <p className="min-w-0 flex-1 basis-56 text-sm leading-snug text-bone-dim">
            How the front page will look once the schedule is confirmed. <span className="text-bone">Only staff can see this.</span>
          </p>
          <Link
            href="/admin/season#challenger-nights"
            className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-haze underline decoration-haze/40 underline-offset-4 hover:decoration-haze"
          >
            ← Season setup
          </Link>
        </div>
      </div>

      {!preview.ok ? (
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
          <Panel title="Couldn't show the preview">
            <p className="text-[0.9375rem] leading-snug text-bone">
              The Knockouts couldn&apos;t be read just now, so there&apos;s nothing to preview. Try reloading in a
              minute. ({preview.error})
            </p>
          </Panel>
        </div>
      ) : (
        <>
          <div className="mx-auto max-w-5xl px-4 pt-5 sm:px-6 lg:px-8">
            <p className="text-[0.9375rem] leading-snug text-bone">{modeWords(preview.mode, preview.nightCount)}</p>
          </div>

          <FrontPageKnockouts data={preview.data} now={now} />

          <div className="mx-auto max-w-5xl px-4 pb-12 sm:px-6 lg:px-8">
            <NightByNight data={preview.data} />
          </div>
        </>
      )}
    </main>
  );
}

function modeWords(mode: "simulated" | "locked" | "locked-spread", nights: number): string {
  if (mode === "locked") {
    return "These are the real locked battles on their real nights. Winners and points show only for nights that are actually published.";
  }
  const spread = nights
    ? `spread across the ${plural(nights, "upcoming Knockout night")} on the Calendar, the way "Spread the battles" does`
    : "with no nights yet, because there are no upcoming Knockout nights on the Calendar";
  return mode === "locked-spread"
    ? `The battles are locked but not on nights yet, so here they're ${spread}.`
    : `Nothing is locked yet. Worked out from the Open Decks results as they stand right now (ties settled by the draw), ${spread}. It changes until the battles are locked.`;
}

/** The front page's board section, opened on its Knockouts tab, as fans will see it. */
function FrontPageKnockouts({ data, now }: { data: PublicChallengers | null; now: number }) {
  const elsewhere = (
    <p className="mx-auto max-w-md text-center text-sm leading-relaxed text-bone-dim">
      Not part of this preview. This tab looks the same as it does on the front page now.
    </p>
  );
  return (
    <div className="s2 relative isolate mt-5 overflow-hidden border-y border-bone/10">
      <div aria-hidden="true" className="brick-wall pointer-events-none absolute inset-0 -z-20" />
      <section className="relative mx-auto w-full max-w-6xl px-5 pb-16 pt-6 sm:px-8">
        <div className="flex flex-col items-center text-center">
          <p className="label-mono text-haze">Season {CURRENT_SEASON} · on the board</p>
          <h2 className="neon-amber mt-3 font-neon text-[clamp(2.6rem,8vw,4.25rem)] font-normal leading-[0.95] tracking-[0.02em] [font-stretch:normal]">
            Knockouts
          </h2>
          <p className="mt-4 max-w-md text-xs leading-relaxed text-bone-dim">
            Voting is over and the battles are set: every DJ still in plays one. From here on it&apos;s judges only.
            Tap a DJ to see their profile.
          </p>
        </div>
        <div className="mt-8">
          <NightTabs
            connected
            param="stage"
            values={["open-decks", "challengers", "knockouts", "final"]}
            tabs={[
              { number: 1, label: "Open Decks nights", short: "Open Decks", type: null, date: "Fans vote", state: "closed", note: "Votes are in" },
              {
                number: 2,
                label: "Knockouts",
                short: "Knockouts",
                type: null,
                date: "One battle each",
                state: "upcoming",
                note: data ? (data.confirmed ? "Nights set" : "Seeded") : "After all Open Decks nights",
              },
              { number: 3, label: "Quarter & Semi Finals", short: "Quarter & Semis", type: null, date: "Judges' points", state: "upcoming", note: "After the Knockouts" },
              { number: 4, label: "The Final Remix", short: "Final Remix", type: null, date: "The last few DJs", state: "upcoming", note: "A winner is crowned" },
            ]}
            initial={2}
            panels={[
              <div key="open-decks">{elsewhere}</div>,
              <SeasonChallengers key="bracket" data={data} now={now} />,
              <div key="knockouts">{elsewhere}</div>,
              <div key="final">{elsewhere}</div>,
            ]}
          />
        </div>
      </section>
    </div>
  );
}

/** Each Knockout night with its battles in running order, for checking the spread. */
function NightByNight({ data }: { data: PublicChallengers | null }) {
  const groups: { key: string; title: string; battles: PublicBattle[] }[] = data
    ? [
        ...data.nights.map((n) => ({ key: n.id, title: `${n.label} · ${longDay(n.startsAt)}`, battles: n.battles })),
        ...(data.unscheduled.length ? [{ key: "none", title: "No night yet", battles: data.unscheduled }] : []),
      ]
    : [];
  return (
    <div className="mt-8">
      <Panel
        title="Night by night"
        hint="Each Knockout night's battles in running order: the first battle plays first, and each night ends on its strongest battle."
        padded={false}
      >
        {groups.length === 0 ? (
          <p className={`px-4 py-4 sm:px-5 ${HINT}`}>Nobody to pair yet: at least two DJs have to be still in.</p>
        ) : (
          groups.map((g) => (
            <section key={g.key} className="border-t border-bone/10 first:border-t-0">
              <h3 className="px-4 pt-3 text-[1rem] font-bold text-bone sm:px-5">
                {g.title} <span className="font-normal text-bone-dim">· {plural(g.battles.length, "battle")}</span>
              </h3>
              <ol className="mt-1 divide-y divide-bone/[0.07]">
                {g.battles.map((b, i) => (
                  <li key={b.id} className="flex gap-3 px-4 py-2.5 sm:px-5">
                    <span className="w-6 shrink-0 text-[0.9375rem] font-semibold text-bone-dim">{i + 1}.</span>
                    <span className="min-w-0 flex-1 text-[0.9375rem] leading-snug text-bone [overflow-wrap:anywhere]">
                      {publicBattleDjs(b).map((d, k) => (
                        <span key={d.id}>
                          {k > 0 && <span className="mx-1.5 text-bone-dim">vs</span>}
                          <span className="mr-1 text-sm font-semibold text-haze">#{d.seed}</span>
                          {d.name}
                        </span>
                      ))}
                      {b.c && <span className="ml-1.5 text-sm text-bone-dim">· three-way</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))
        )}
      </Panel>
    </div>
  );
}
