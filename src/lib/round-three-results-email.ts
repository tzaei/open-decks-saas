import { BRAND } from "./brand.ts";
/**
 * The letters that go out once Knockout Round Three is published.
 *
 * Five pieces of news from one night: the three who sat it out on a bye and
 * are needed next, the winners, the saved, the beaten, and anybody who never
 * came. Each writes its own letter, for the same reason the first two nights'
 * letters did: one template with conditional sentences is how somebody who
 * did not turn up gets congratulated.
 *
 * Nobody still in is told a time or an opponent. The format for the next
 * night is still being set, so every letter that looks forward says the
 * bracket is coming and that details follow, and nothing more specific than
 * the date.
 *
 * No scores, the same as every knockout letter.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type RoundThreeOutcome = "bye" | "through" | "saved" | "out" | "no_show";

export type RoundThreeRow = {
  stageName: string;
  slug: string;
  email: string | null;
  photoUrl: string | null;
  outcome: RoundThreeOutcome;
  /** Their opponent on the night. Null for a bye. */
  opponent: string | null;
  matchNumber: number | null;
};

export type RoundThreeNightCopy = {
  /** "Wednesday, September 30". */
  playedOn: string;
  /** "Wednesday, October 7". */
  nextOn: string;
  /** How many were left going into the night, byes included, e.g. 37. */
  field: number;
};

export type RoundThreeLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  outcome: RoundThreeOutcome;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;
const KICKER = "Knockout Round Three";

const WORDS: Record<number, string> = {
  20: "twenty", 21: "twenty-one", 22: "twenty-two", 23: "twenty-three",
  24: "twenty-four", 30: "thirty", 34: "thirty-four", 35: "thirty-five",
  36: "thirty-six", 37: "thirty-seven", 38: "thirty-eight",
};
const inWords = (n: number) => WORDS[n] ?? String(n);

/**
 * The same two sections for everybody still in, in the same words, because
 * a bye, a winner and a saved DJ will compare notes.
 */
function whatIsNext(night: RoundThreeNightCopy): string[] {
  return [
    `## You are required on ${night.nextOn}`,
    `That is your next set. Keep the night clear now.`,
    `## The bracket is coming`,
    `The draw for ${night.nextOn.replace(/^\w+, /, "")} will be out soon. You will get an email with your details as soon as it is set.`,
  ];
}

export function roundThreeResultLetters(
  rows: RoundThreeRow[],
  night: RoundThreeNightCopy,
): RoundThreeLetter[] {
  const nextShort = night.nextOn.replace(/^\w+, /, "");
  const playedShort = night.playedOn.replace(/^\w+, /, "");

  return rows.map((row) => {
    const base = {
      to: row.email,
      stageName: row.stageName,
      slug: row.slug,
      outcome: row.outcome,
      photo: row.photoUrl
        ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
        : null,
    };
    const against = row.opponent ?? "your opponent";

    switch (row.outcome) {
      case "bye":
        return {
          ...base,
          subject: `${row.stageName}, you're back on ${nextShort}`,
          preheader: `Your bye is done. You're expected ${night.nextOn}.`,
          paragraphs: [
            `${row.stageName}, Knockout Round Three has been played, and your bye is done. You are back in the bracket for the next round.`,
            `---`,
            ...whatIsNext(night),
            `## Last night's results`,
            `Every match from ${playedShort} is on the front page, so you can see who else is coming through with you.`,
          ],
          cta: { label: "See the results", url: `${SITE}/#knockouts` },
          banner: { kicker: KICKER, title: "You're up next", note: nextShort.toUpperCase() },
        };

      case "through":
        return {
          ...base,
          subject: `${row.stageName}, you're through to ${nextShort}`,
          preheader: `You won your match. You're expected ${night.nextOn}.`,
          paragraphs: [
            `${row.stageName}, you won your match on **${night.playedOn}**. You are through to the next round of the knockouts.`,
            `~ You came through against ${against}.`,
            `---`,
            ...whatIsNext(night),
            `## The results`,
            `Every match from ${playedShort} is on the front page.`,
          ],
          cta: { label: "See the results", url: `${SITE}/#knockouts` },
          banner: { kicker: KICKER, title: "Through", note: playedShort.toUpperCase() },
        };

      case "saved":
        return {
          ...base,
          subject: `${row.stageName}, you've been given a second chance`,
          preheader: `Saved. You're advancing after a survivor set.`,
          paragraphs: [
            `${row.stageName}, you lost your match on the night. You are still in.`,
            `You have been **saved**, and you are advancing after a survivor set. Your name is back on the bracket and your run continues.`,
            `~ The result of the match itself stands. ${row.opponent ?? "Your opponent"} won it, and that is not being taken off them. You are going through alongside.`,
            `---`,
            ...whatIsNext(night),
            `## The results`,
            `You are listed under Survivor Sets on the front page, with every match from ${playedShort}.`,
          ],
          cta: { label: "See the results", url: `${SITE}/#knockouts` },
          banner: { kicker: KICKER, title: "Saved", note: "STILL IN" },
        };

      case "no_show":
        return {
          ...base,
          subject: `${row.stageName}, your OPEN DECKS run has ended`,
          preheader: `You weren't in the room on ${night.playedOn}.`,
          paragraphs: [
            `${row.stageName}, you were drawn${row.matchNumber ? ` in match ${row.matchNumber}` : ""} on **${night.playedOn}** against ${against}, and you did not check in on the night.`,
            `The match was called without you and ${against} went through. That means your run is unfortunately over, and you are out of the competition.`,
            `~ We know life happens, and there is no hard feeling here at all. It was a full room and a long night on a tight running order, so we had to keep it moving.`,
            `---`,
            `## Thank you for entering`,
            `You made it through the OPEN DECKS weeks and the first knockout round to reach the last ${inWords(night.field)}, and that is not nothing.`,
            `We really appreciate you and the time you put into this, and we hope to see you back at The Warehouse.`,
          ],
          cta: { label: "See the results", url: `${SITE}/#knockouts` },
          banner: { kicker: KICKER, title: "Not in the room", note: playedShort.toUpperCase() },
        };

      case "out":
        return {
          ...base,
          subject: `${row.stageName}, thank you for playing OPEN DECKS`,
          preheader: `Your run ends here. Thank you for playing it.`,
          paragraphs: [
            `${row.stageName}, you played your knockout match on **${night.playedOn}**. ${against === "your opponent" ? "Your opponent" : against} took the match, which means your run in the competition ends here.`,
            `---`,
            `## Thank you, genuinely`,
            `You came through the OPEN DECKS weeks and a knockout round to reach the last ${inWords(night.field)}, then played another head to head in a full room, on ten minutes. Most people who say they will never do it.`,
            `We really appreciate you and the time you put into this, and we hope to see you back at The Warehouse.`,
          ],
          cta: { label: "See every result", url: `${SITE}/#knockouts` },
          banner: { kicker: KICKER, title: "Thank you", note: playedShort.toUpperCase() },
        };
    }
  });
}
