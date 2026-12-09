import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAdminUser } from "@/lib/admin";
import { sampleAutoEmail } from "@/lib/auto-email-samples";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { readAutoSettings } from "@/lib/voting-mail";
import { getCopy } from "@/lib/copy";
import {
  campaignHtml,
  signupConfirmationS2,
  verificationHtml,
} from "@/lib/email";
import { parseBody } from "@/lib/email-blocks";
import { drawnS2 } from "@/lib/email-s2";
import { openLetter } from "@/lib/voting-open-email";
import { finalHoursLetters } from "@/lib/final-hours-email";
import { hatLetter } from "@/lib/last-night-email";
import { AdminPage, Panel } from "../../Chrome";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Email preview", robots: { index: false } };

/**
 * The per-competitor letters all hand back the same shape, so they all render
 * the same way rather than each growing its own copy of this call.
 */
type PersonalLetter = {
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

function letterHtml(
  letter: PersonalLetter,
  origin: string,
  unsubscribeUrl?: string,
): string {
  return campaignHtml({
    subject: letter.subject,
    preheader: letter.preheader,
    blocks: parseBody(letter.paragraphs.join("\n\n")),
    cta: letter.cta,
    banner: letter.banner,
    photo: letter.photo,
    unsubscribeUrl,
    origin,
  });
}

/**
 * Every email this site sends, side by side, on made-up names.
 *
 * These are the hardest thing in the project to look at: most of them only
 * exist in response to something happening — a draw, a sign-up, a vote, a
 * deadline — so checking a design change meant either sending yourself a test
 * for one of them and guessing about the rest, or waiting for a Wednesday
 * night. Which is how an email goes out looking wrong to fifteen people before
 * anybody sees it.
 *
 * Rendered through the same functions the send path uses, on fixed sample
 * rows rather than live data: this page is about how they look, and it has to
 * render the same way in February as it does tonight. The scheduled-job pages
 * are where you check what a specific send would actually say to real people.
 *
 * When a new letter is added, it goes here too. A letter that cannot be looked
 * at is a letter nobody checks.
 */

/** Every composer block, in Season 2 words. */
const SAMPLE_BODY = `## Wednesday

# The last draw night

If your name is still in the hat, this is the last night it can come out. Names are only drawn from people in the room.

- Doors: Wednesday, 8 PM
- Where: The Warehouse, 2301 Blake St #200

---

Everyone drawn plays that night and goes on the board. **Bring people.**`;

/** Season 1's composer sample, kept with Season 1's letters. */
const SAMPLE_BODY_S1 = `## Week 3

# Two nights, one board

The top five of each week play the first night, sixth through tenth play the second.

- Voting opens: Friday, August 21, 9:00 AM
- Voting closes: Monday, August 24, 9:00 AM
- Where: The Warehouse, 2301 Blake St #200

---

Bring people. Each guest who checks in under your name is worth **two votes** on top of whatever they cast on their phones.`;

/** One competitor, borrowed for every letter so the set reads as one person. */
const SAMPLE_DJ = {
  stageName: "ALTITUDE",
  slug: "altitude",
  email: "altitude@example.com",
  photoUrl: "https://opendecks.taverndenver.com/djs/altitude/photo/press-v4@360",
};

const SAMPLE_WEEK = {
  label: "Week 3",
  opensAt: "2026-08-21T15:00:00+00:00",
  closesAt: "2026-08-24T15:00:00+00:00",
};

/**
 * The thank-you written after the first Challenger Night.
 *
 * Kept here so it can be read in the panel before it goes anywhere. A one-off
 * rather than a template — it names a night — but the whole point of this page
 * is that no email leaves without somebody having looked at it.
 */
const THANKS = {
  subject: "🔥 You packed the room last night",
  preheader: "Twenty sets, one room. We are counting now.",
  body: `Last night was the first Challenger Night of the season, and every one of you was in the room for it. Twenty sets, ten minutes each, and a floor that stayed full from the first to the last.

That is the part a score sheet does not capture. Thank you for bringing it.

---

## We are counting

Judges scored every set, and every guest who gave your name at the door is being counted alongside it.

- Scores: being tallied now
- You will hear: by email, as soon as they are final

Nothing goes on the board until every competitor's number is in. A half-finished board is worse than no board, so we would rather take the extra hours and put it up once, right.

---

## Next Wednesday

**Challenger Week 2 is September 9** — the sixth through tenth from each OPEN DECKS week take their turn. You are not competing on it, and you are very welcome at it. The room you were part of last night is exactly what makes that night worth playing.

See you there.`,
};

export default async function EmailPreviewPage() {
  // Sample names and dates only, so every admin can look.
  if (!(await getAdminUser())) redirect("/admin");

  // Banners are drawn by this server, so they have to be fetched from it —
  // pointing them at production would preview whatever is deployed there
  // rather than what is about to be.
  const head = await headers();
  const host = head.get("host") ?? "localhost:3000";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;

  const t = await getCopy();

  /*
   * The four Season 2 emails, as approved. The header picture is fetched from
   * this server so a preview shows the file about to be deployed.
   */
  const headerUrl = `${origin}/email/s2-header.jpg`;
  const { finalHoursBefore } = await readAutoSettings(createSupabaseAdminClient());
  const auto = (key: Parameters<typeof sampleAutoEmail>[0]) =>
    sampleAutoEmail(key, t, { finalHoursBefore, origin, headerUrl }).html;
  const seasonTwo: { id?: string; name: string; when: string; html: string }[] = [
    {
      id: "auto-receipt",
      name: "In the hat",
      when: "The receipt for a Season 2 sign-up, sent the moment the form goes in. The prize comes from Content → Season 2.",
      html: signupConfirmationS2(
        "MASTERMASH",
        "1.4",
        t,
        { day: "Wednesday, November 11", doors: "8 PM", last: false },
        origin,
      ).html,
    },
    {
      id: "auto-code",
      name: "Voting code",
      when: "Sent to a voter the first time they vote from a new address.",
      html: verificationHtml("482913", "MASTERMASH", origin),
    },
    {
      id: "auto-drawn",
      name: "You've been drawn",
      when: "Automatic, at 8 AM the morning after an Open Decks night, to each DJ still drawn (not at the draw, so a mistaken draw put back in the hat never gets it). The button goes to their media kit.",
      html: drawnS2({
        stageName: "MASTERMASH",
        opensAt: "2026-11-06T19:00:00Z",
        closesAt: "2026-11-09T19:00:00Z",
        link: "https://opendecks.taverndenver.com/kit/sample",
        headerUrl,
      }).html,
    },
    {
      id: "auto-voting_open",
      name: "Voting is open",
      when: "Automatic, to each drawn DJ when their voting opens. The button goes to their media kit.",
      html: auto("voting_open"),
    },
    {
      id: "auto-daily",
      name: "Daily reminder",
      when: "Automatic, to each drawn DJ every 24 hours while voting runs. Their place shows only when ranks are on and the board isn't level; never a vote count.",
      html: auto("daily"),
    },
    {
      id: "auto-final_hours",
      name: `Last ${finalHoursBefore} hour${finalHoursBefore === 1 ? "" : "s"}`,
      when: `Automatic, to each drawn DJ ${finalHoursBefore} hour${finalHoursBefore === 1 ? "" : "s"} before voting closes.`,
      html: auto("final_hours"),
    },
    {
      id: "auto-closed",
      name: "Voting closed",
      when: "Automatic, to each drawn DJ when voting closes. The button goes to the results on the main page.",
      html: auto("closed"),
    },
    {
      id: "auto-voter_reminder",
      name: "Voter reminder",
      when: "Automatic, once a day while a draw night's voting is open (from 10 AM, or just after it opens), to each voter who ticked “Yes, email me” and hasn't voted yet that day. It has a link at the bottom to stop these emails.",
      html: auto("voter_reminder"),
    },
    {
      id: "auto-hat_tonight",
      name: "Still in the hat",
      when: "Automatic, at 10 AM on the day of every Open Decks night except the first, to everyone still waiting to be drawn who signed up before the last Open Decks night. On the last Open Decks night it says it's the last chance.",
      html: auto("hat_tonight"),
    },
    {
      id: "auto-hat_tonight_new",
      name: "You're in the hat (new sign-ups)",
      when: "Automatic, the same morning, instead of “Still in the hat” for anyone who signed up since the last Open Decks night: a welcome, how check-in works and what to bring.",
      html: sampleAutoEmail("hat_tonight", t, { finalHoursBefore, origin, headerUrl, fresh: true }).html,
    },
    {
      id: "auto-no_need_tonight",
      name: "You don't need to come tonight",
      when: "Automatic, at 10 AM on the day of every Open Decks night except the first, to every DJ already drawn and still in. Stops once the Knockout night schedule is confirmed.",
      html: auto("no_need_tonight"),
    },
    {
      id: "auto-challenger_battle",
      name: "Your Knockout battle",
      when: "Automatic, within the hour of confirming the Knockout night schedule, to each DJ in a battle. In the three-way battle (an odd field's three lowest seeds) it names both opponents and says only one goes through.",
      html: auto("challenger_battle"),
    },
    {
      id: "auto-challenger_moved",
      name: "Your battle moved",
      when: "Automatic, within the hour, to the battle's DJs when a confirmed battle moves to another night (or gets a new opponent).",
      html: auto("challenger_moved"),
    },
    {
      id: "auto-challenger_reminder",
      name: "Knockout night reminder",
      when: "Automatic, at 10 AM on the day of their battle, to every DJ in it.",
      html: auto("challenger_reminder"),
    },
    {
      id: "auto-challenger_result",
      name: "Knockout result: through",
      when: "Automatic, an hour after a Knockout night's results are published, to each battle's winner: through to the Quarter Finals (with its date once it's on the calendar), and being there is mandatory. The scores show when the judges' totals were entered. Not sent if the night is unpublished first.",
      html: auto("challenger_result"),
    },
    {
      id: "auto-challenger_result_out",
      name: "Knockout result: thank you",
      when: "Automatic, at the same time, to everyone who lost a battle (both in the three-way): a thank-you, their run ends here, and an invitation back next season.",
      html: sampleAutoEmail("challenger_result", t, { finalHoursBefore, origin, headerUrl, out: true }).html,
    },
    {
      name: "An email you write",
      when: "Whatever gets written in Write an email, sent now or scheduled.",
      html: campaignHtml({
        subject: "Voting opens Friday",
        preheader: "Every drawn DJ needs your vote.",
        blocks: parseBody(
          "# Voting opens Friday\n\nEvery drawn DJ needs your vote. One a day, **Friday noon to Monday noon**.",
        ),
        cta: { label: "Vote now", url: "https://opendecks.taverndenver.com/djs" },
        banner: { kicker: "Season 2", title: "Voting opens Friday" },
        unsubscribeUrl: "https://opendecks.taverndenver.com/unsubscribe?t=sample",
        origin,
      }),
    },
    {
      name: "A longer email",
      when: "What a written email can look like when you use the extras in Write an email: a small label, a big headline, a box of facts, a dividing line and bold words.",
      html: campaignHtml({
        subject: "The last draw night",
        preheader: "Doors at 8. Be in the room.",
        blocks: parseBody(SAMPLE_BODY),
        cta: { label: "See Season 2", url: "https://opendecks.taverndenver.com" },
        unsubscribeUrl: "https://opendecks.taverndenver.com/unsubscribe?t=sample",
        origin,
      }),
    },
  ];

  const samples = [
    {
      name: "A longer campaign",
      when: "Season 1's sample of every composer block.",
      html: campaignHtml({
        subject: "See you tonight at The Warehouse",
        preheader: "Doors at 8. Names out of the hat at 9.",
        blocks: parseBody(SAMPLE_BODY_S1),
        cta: { label: "See the line-up", url: "https://opendecks.taverndenver.com/djs" },
        unsubscribeUrl: "https://opendecks.taverndenver.com/unsubscribe?t=sample",
        origin,
      }),
    },
    {
      name: "Voting is open",
      when: "Friday 9:00 AM, to every competitor in the week that just played.",
      html: letterHtml(openLetter(SAMPLE_DJ, SAMPLE_WEEK), origin),
    },
    {
      name: "Last call",
      when: "Sunday 9:00 PM, twelve hours out. Carries their placing, never a vote count.",
      html: letterHtml(
        finalHoursLetters(
          [
            { ...SAMPLE_DJ, votes: 300, doorVotes: 0, doorGuests: 0 },
            { ...SAMPLE_DJ, stageName: "REFOCUZ", slug: "refocuz", votes: 420 },
            { ...SAMPLE_DJ, stageName: "PATCHD", slug: "patchd", votes: 180 },
          ].map((r) => ({ doorVotes: 0, doorGuests: 0, ...r })),
          SAMPLE_WEEK,
          Date.parse("2026-08-24T03:00:00Z"),
        )[1]!,
        origin,
      ),
    },
    {
      name: "The last draw night",
      when: "To everyone still in the hat, before the final lottery night.",
      html: letterHtml(
        hatLetter(
          { stageName: "ALTITUDE", email: "a@example.com", photoUrl: SAMPLE_DJ.photoUrl },
          {
            startsAt: "2026-08-27T02:00:00+00:00",
            doorsAt: "2026-08-27T02:00:00+00:00",
            weekLabel: "Week 4 · Open Decks",
            finalOn: "Wednesday, October 14",
            grandPrize: "$12,000",
          },
        ),
        origin,
        "https://opendecks.taverndenver.com/unsubscribe?t=sample",
      ),
    },
    {
      name: "Thank you, after a challenger night",
      when: "Written for Challenger Week 1. Not sent yet.",
      html: campaignHtml({
        subject: THANKS.subject,
        preheader: THANKS.preheader,
        blocks: parseBody(THANKS.body),
        cta: {
          label: "See the board",
          url: "https://opendecks.taverndenver.com/#challenger",
        },
        banner: {
          kicker: "Challenger Week 1",
          title: "Thank you",
          note: "Wed Sep 2 · 20 sets",
        },
        origin,
      }),
    },
  ];

  return (
    <AdminPage
      title="What they look like"
      width="max-w-6xl"
      intro="Every email the site sends, exactly as it looks in an inbox. The names and dates are made up. Nothing on this page sends anything."
      action={
        <Link
          href="/admin/email/automatic"
          className="inline-flex min-h-11 items-center rounded-full border border-bone/25 px-4 text-sm text-bone hover:border-haze hover:text-haze"
        >
          ← Back to automatic emails
        </Link>
      }
    >
      <Panel>
        <p className="text-sm leading-relaxed text-bone-dim">
          Every Season 2 email opens with the same neon header picture. Everything
          under it, the label, the headline, the code and the button, is live
          text, so a message still reads correctly with images switched off.
        </p>
      </Panel>

      <LetterGrid list={seasonTwo} />

      {/* Season 1's letters: they no longer send (the outbox refuses their
          jobs this season), but their records are still opened from Sent. */}
      <details className="group rounded-xl border border-bone/12 bg-panel">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="text-lg leading-none text-bone-dim transition-transform group-open:rotate-90">
            ›
          </span>
          <span className="min-w-0 flex-1">
            <span className="text-sm font-semibold text-bone">Season 1 letters</span>
            <span className="text-sm text-bone-dim"> · {samples.length}, not sent this season</span>
          </span>
        </summary>
        <div className="border-t border-bone/10 p-5">
          <LetterGrid list={samples} />
        </div>
      </details>
    </AdminPage>
  );
}

function LetterGrid({ list }: { list: { id?: string; name: string; when: string; html: string }[] }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {list.map((sample) => (
        <div key={sample.name} id={sample.id} className="flex min-w-0 scroll-mt-6 flex-col gap-2">
          <div>
            <h2 className="font-display text-[1.35rem] font-extrabold uppercase tracking-[0.02em] text-gold">
              {sample.name}
            </h2>
            <p className="mt-0.5 text-sm leading-relaxed text-bone-dim">{sample.when}</p>
          </div>
          {/* An iframe rather than the markup inline: these are documents
              written for mail clients, full of table layout and inline
              styles, and the admin panel's own stylesheet has no business
              touching them. */}
          <iframe
            title={sample.name}
            srcDoc={sample.html}
            className="h-[640px] w-full rounded-xl border border-bone/10 bg-black lg:h-[720px]"
          />
        </div>
      ))}
    </div>
  );
}
