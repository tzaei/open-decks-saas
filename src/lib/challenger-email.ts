import { ordinal } from "./results-email.ts";
import type { Assigned, ChallengerGroup } from "./challenger-groups.ts";

/**
 * The letter that tells a competitor which night is theirs.
 *
 * Three versions, because there are three answers and mixing them is how
 * somebody clears the wrong Wednesday. The important sentence in all three is
 * not the one that says when to turn up — it is the one that says when
 * *not* to, because forty of the sixty-six are being told to skip a night
 * their friends are playing, and an email that leaves that implied gets read
 * as an invitation.
 *
 * The format itself is quoted from the wording the venue signed off, in one
 * shared block, so the three letters cannot drift into three descriptions of
 * the same rules.
 *
 * Pure functions on assigned rows, so every date and every claim is tested.
 */

const SITE = "https://opendecks.taverndenver.com";

export type NightInfo = {
  /** When it starts, ISO. */
  startsAt: string;
  /** When doors open, ISO. */
  doorsAt: string;
};

export type ChallengerContext = {
  night1: NightInfo;
  night2: NightInfo;
  /**
   * When the Knockout Stage begins — not when any particular DJ plays.
   *
   * The stage runs across several Wednesdays and the bracket decides who is on
   * which. Telling the twenty-six that their night is the first one would put
   * most of them in the room on the wrong date.
   */
  knockoutsStart: NightInfo;
  /**
   * What happens to a competitor after their night — how the field narrows.
   *
   * Deliberately nullable, and deliberately not guessed. The venue has not yet
   * said whether the Challenger Nights eliminate or only seed, and a letter
   * that assumes wrong is worse than one that stays quiet: a competitor told
   * "this only sets your seeding" who is then knocked out has been misled by
   * us, in writing. Until it is answered the letters describe the night and
   * stop there.
   */
  advancement: string | null;
};

export type ChallengerLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  group: ChallengerGroup;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

/** "Wednesday, September 2" — venue time, always. */
export function dayLong(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** "Wed Sep 2" — the form that fits across the artwork. */
export function dayShort(iso: string): string {
  return new Date(iso)
    .toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "short",
      month: "short",
      day: "numeric",
    })
    .replace(",", "");
}

export function clockAt(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * How a Challenger Night is scored, in the venue's own words.
 *
 * Shared by both playing groups. Night 2's format is not "similar" to Night
 * 1's, it is the same one, and the surest way to keep it that way is to have
 * one copy of the sentences.
 */
function formatBlock(): string[] {
  /*
   * The two scoring sources are prose, not a second facts card.
   *
   * Written as "- 3 judges: ..." they parsed into a card of their own, which
   * put two gold-value panels back to back — one of logistics and one of
   * rules — and made the night look like a form to fill in. The card belongs
   * to the things a competitor has to act on: date, doors, address.
   */
  return [
    `## How the night is scored`,
    `There is **no online voting** in this round, the phones are out of it. Your points come from two places.`,
    `**3 judges**, on your performance, energy, creativity, and ability to put on a show. **Your crowd**, on how many people you bring out to support you.`,
    `At this stage it is not just about your music. Energy is key. We want to see who can command the room, create an experience, and bring a crowd with them.`,
  ];
}

/** The line that says which Wednesday to keep free, and which to let go. */
function attendance(youPlay: string, youSkip: string): string {
  return `You are **required on ${youPlay}**. You are **not required on ${youSkip}** — that night belongs to the other half of the field, and you are welcome to come and watch it.`;
}

export function challengerLetter(
  row: Assigned,
  ctx: ChallengerContext,
): ChallengerLetter {
  const page = `${SITE}/djs/${row.slug}`;
  const placing = `${row.tied ? "tied " : ""}${ordinal(row.place)} of ${row.field}`;
  const photo = row.photoUrl
    ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
    : null;

  if (row.group === "bracket") {
    const on = dayLong(ctx.knockoutsStart.startsAt);
    return {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      group: row.group,
      subject: `${row.stageName}, you go straight into the Knockout Stage`,
      preheader: `Your votes set your seeding. We'll send your night once the bracket is drawn.`,
      paragraphs: [
        /*
         * The phase, before the placing.
         *
         * Opening on "you came 11th of 15" reads as a rejection to the group
         * least likely to stay with the competition. It is not one — the
         * OPEN DECKS rounds are simply over for everybody, and this is where
         * they landed in them. Saying that first turns the number from a
         * verdict into a position.
         */
        `# The sign-up nights are done`,
        `${row.stageName}, the OPEN DECKS sign-up nights are finished. You came **${placing}** in ${row.weekLabel} on **${row.votes.toLocaleString()} votes**, and the competition now moves into the **Challenger rounds** and the **Knockout Stage**.`,
        [
          `- Your knockout night: to be confirmed`,
          `- ${dayLong(ctx.night1.startsAt)}: not required`,
          `- ${dayLong(ctx.night2.startsAt)}: not required`,
        ].join("\n"),
        `---`,
        `## Your votes are not wasted`,
        `The challenger weeks are for the top ten of each week. Everyone else is ranked on the online votes they already have, and **those rankings set the bracket** for the Knockout Stage. The number you built over your week is the number that seeds you.`,
        `## When you play`,
        /*
         * The stage date, and pointedly not theirs.
         *
         * The Knockout Stage runs across several Wednesdays and the bracket
         * decides who is on which, so naming the first night here would have
         * most of these twenty-six turning up two weeks early — or worse,
         * assuming they had missed it.
         */
        `The Knockout Stage starts **${on}** and runs across several Wednesdays. Not everyone plays the first one. **We will email you your night** as soon as the bracket is drawn, so keep an eye on your inbox over the next couple of weeks.`,
        `## Come anyway`,
        `Both challenger weeks are open and you are welcome at them. You will be facing someone who has come through one, so there is a real advantage in watching how they are judged before you are.`,
        `~ From here on out it is about more than just getting votes. Show us what you can do, bring your people, and put on a show.`,
        ...(ctx.advancement ? [ctx.advancement] : []),
        `Watch this inbox.`,
      ],
      cta: { label: "Open your page", url: page },
      banner: {
        kicker: `${row.weekLabel} · ${placing}`,
        title: "Straight to the knockouts",
        note: "Your night: to be confirmed",
      },
      photo,
    };
  }

  const mine = row.group === "night1" ? ctx.night1 : ctx.night2;
  const other = row.group === "night1" ? ctx.night2 : ctx.night1;
  const nightName = row.group === "night1" ? "Challenger Week 1" : "Challenger Week 2";
  const on = dayLong(mine.startsAt);

  return {
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    group: row.group,
    subject: `${row.stageName}, you're playing ${nightName} on ${dayShort(mine.startsAt)}`,
    preheader: `A 10-minute set, three judges, and the crowd you bring. Doors ${clockAt(mine.doorsAt)}.`,
    paragraphs: [
      `# ${nightName}`,
      row.group === "night1"
        ? `${row.stageName}, you finished **${placing}** in ${row.weekLabel} on **${row.votes.toLocaleString()} votes**. Top five of your week, so you are on the first of the two challenger weeks.`
        : `${row.stageName}, you finished **${placing}** in ${row.weekLabel} on **${row.votes.toLocaleString()} votes**. Sixth through tenth of each week play the second challenger week, and that is yours.`,
      [
        `- Your night: ${on}`,
        `- Doors: ${clockAt(mine.doorsAt)}`,
        `- Where: The Warehouse, 2301 Blake St #200, Denver`,
        `- Your set: 10 minutes, live`,
      ].join("\n"),
      `---`,
      ...formatBlock(),
      `## Which Wednesdays are yours`,
      attendance(on, dayLong(other.startsAt)),
      `## Bring people`,
      `Half of what you are scored on is who walks through the door for you. This is the part you can change between now and ${dayShort(mine.startsAt)}, and it is the whole reason to start tonight rather than on the day.`,
      `## Where to watch it`,
      /*
       * Two links, and they do different jobs.
       *
       * Their own page is what they send to their people — it is the thing a
       * share turns into somebody in the room. The front page is where the
       * night is read back: every competitor on their night with judges and
       * crowd, updating as staff enter it. A competitor who does not know the
       * board exists has no reason to check it, and no reason to tell anyone.
       */
      `Every score for your night goes up on the [OPEN DECKS front page](${SITE}) as it is entered, all twenty of you, judges and crowd. **Your own page is [${SITE.replace("https://", "")}/${row.slug}](${page})** — that is the one to send to your people.`,
      ...(ctx.advancement ? [ctx.advancement] : []),
      `Good luck.`,
    ],
    cta: { label: "Open your page", url: page },
    banner: {
      kicker: `${nightName} · ${row.weekLabel} ${placing}`,
      title: `You're on ${dayShort(mine.startsAt)}`,
      note: `Doors ${clockAt(mine.doorsAt)} · 10-minute set`,
    },
    photo,
  };
}

/** Every letter for a field, in the order the admin preview lists them. */
export function challengerLetters(
  assigned: Assigned[],
  ctx: ChallengerContext,
): ChallengerLetter[] {
  const order: Record<ChallengerGroup, number> = { night1: 0, night2: 1, bracket: 2 };
  return [...assigned]
    .sort(
      (a, b) =>
        order[a.group] - order[b.group] ||
        a.weekOf.localeCompare(b.weekOf) ||
        a.place - b.place,
    )
    .map((row) => challengerLetter(row, ctx));
}
