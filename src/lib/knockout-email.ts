/**
 * The letter telling one competitor their knockout match.
 *
 * Every other letter this site sends goes to a group with one thing in common.
 * This one is different for all sixty-two people: a different opponent, one of
 * two dates, and a seeding that only makes sense next to the name they are
 * drawn against. It is a fixture notice, and the whole job is that nobody turns
 * up on the wrong Wednesday.
 *
 * So the facts sit in a card near the top where they can be found again in a
 * week, rather than buried in a sentence. What is at stake is said plainly and
 * once: win and there is another Wednesday, lose and there is not.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type KnockoutSide = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  seed: number;
};

export type KnockoutFixture = {
  /** The competitor this letter is addressed to. */
  dj: KnockoutSide;
  /** Who they are drawn against. */
  opponent: KnockoutSide;
  /** "Wednesday, September 16". */
  on: string;
  /** "SEP 16 · DOORS 8 PM", for the artwork. */
  note: string;
  /** "8:00 PM". */
  doors: string;
  /** When competitors are asked to be in the building, ahead of doors. */
  callTime: string;
  /** The night a winner plays next, or null while it is unset. */
  nextRoundOn: string | null;
  /** How many are in the field, for the seeding line. */
  field: number;
};

export type KnockoutLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = "https://opendecks.taverndenver.com";

export function knockoutLetter(fixture: KnockoutFixture): KnockoutLetter {
  const { dj, opponent, on, doors, callTime, nextRoundOn, field } = fixture;

  return {
    to: dj.email,
    stageName: dj.stageName,
    slug: dj.slug,
    subject: `${dj.stageName}, you are drawn against ${opponent.stageName}`,
    preheader: `${on}. Ten minutes each, and one of you goes through.`,
    paragraphs: [
      `${dj.stageName}, the knockout bracket is drawn. You play **${on}**, head to head against **${opponent.stageName}**.`,
      /* Call time first, above the door time. It is the one line in this card
         that asks something of them, and it is the one the night runs on. */
      [
        `- Your night: ${on}`,
        `- Be there by: ${callTime}`,
        `- Doors: ${doors}`,
        `- Where: The Warehouse, 2301 Blake St #200`,
        `- Your set: 10 minutes`,
        `- Your seed: ${dj.seed}`,
        `- Their seed: ${opponent.seed}`,
      ].join("\n"),
      `---`,
      `## How the draw was made`,
      /*
       * Written for the person holding the last seed, not the first.
       *
       * This letter goes to all sixty-two, and a third of them are somewhere
       * they would rather not be in the order. An earlier draft explained that
       * the strongest finishers had earned the softest first match, which is
       * true, and which reads to everybody at the other end of the list as a
       * note about how little is expected of them. The seeding is a method,
       * not a verdict, so it is described as one and then set down.
       */
      `The field was put in order and the draw works inward from both ends, pairing one end of the order with the other and moving toward the middle. That order came from what everybody has already done: a Challenger night finisher is placed on the score they ended that night with, and anybody who came straight to the knockouts is placed on the votes they earned across the OPEN DECKS weeks.`,
      `It is a starting position and nothing more. It got you a fixture, and it counts for exactly zero once the music starts. You and ${opponent.stageName} get the same ten minutes, on the same night, in front of the same judges and the same room.`,
      `## How it is decided`,
      /* No count of judges, and no mention of a door tally: this round is
         scored on the set and the room, and naming a number invites somebody
         to audit it on the night. */
      `You each get **ten minutes**. The judges score what you do with them, and the energy in the room counts. Two sets, one result, and it is settled that night.`,
      `## What happens after`,
      nextRoundOn
        ? `Win it and you are through to the next round on **${nextRoundOn}**. Lose it and your journey in this competition comes to an end that night.`
        : `Win it and you are through to the next round. Lose it and your journey in this competition comes to an end that night.`,
      `## Get there by ${callTime}`,
      /* Said as what it is: a full night with no slack in it. A competitor who
         knows why they are being asked to come early turns up early. */
      `We are fitting a lot of DJs into one night, so we have to hit the ground running. **Be in the building by ${callTime}**, ready to set up fast and get straight off again when your ten is up. Have your **ten minutes prepared** before you walk in. There is no room in the running order for anybody who is still deciding what to play.`,
      /* The one instruction in the letter with a cost attached, so it gets its
         own paragraph and says what happens if it is missed. Staff work off
         the check-in list on the night; a competitor standing at the back of
         their own show is, to that list, not there. */
      `**Check in with us as soon as you arrive.** That is how we know you are here and where to find you when it is your turn. If you are not checked in we have to assume you are not in the room, and the night will move on without you.`,
      `## Bring your people`,
      `The room is part of the score, so the people you bring are part of the score. Get them down early and get them loud.`,
    ],
    cta: { label: "See the full bracket", url: `${SITE}/#knockouts` },
    banner: {
      kicker: "Knockout round",
      // The opponent is the news, but a stage name can be long and the banner
      // is drawn type. The date leads and the name is in the first line.
      title: "Head to head",
      note: fixture.note,
    },
    photo: dj.photoUrl
      ? { url: dj.photoUrl, alt: `${dj.stageName} at OPEN DECKS` }
      : null,
  };
}

/** Both sides of one match, so neither competitor is missed. */
export function lettersForMatch(
  a: KnockoutSide,
  b: KnockoutSide,
  night: Omit<KnockoutFixture, "dj" | "opponent">,
): KnockoutLetter[] {
  return [
    knockoutLetter({ ...night, dj: a, opponent: b }),
    knockoutLetter({ ...night, dj: b, opponent: a }),
  ];
}
