import assert from "node:assert/strict";
import test from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import { assignChallengerGroups, type Competitor } from "./challenger-groups.ts";
import type { ChallengerContext } from "./challenger-email.ts";
import * as __challenger_email from "./challenger-email.ts";
const { challengerLetter, challengerLetters } = branded(__challenger_email);

const CTX: ChallengerContext = {
  night1: { startsAt: "2026-09-03T02:00:00Z", doorsAt: "2026-09-03T02:00:00Z" },
  night2: { startsAt: "2026-09-10T02:00:00Z", doorsAt: "2026-09-10T02:00:00Z" },
  knockoutsStart: { startsAt: "2026-09-17T02:00:00Z", doorsAt: "2026-09-17T02:00:00Z" },
  advancement: null,
};

const dj = (n: string, v: number, w = "2026-08-05"): Competitor => ({
  id: n, stageName: n, email: `${n}@x.com`, slug: n.toLowerCase(),
  photoUrl: null, votes: v, weekLabel: "Week 1", weekOf: w,
});

const FIELD = assignChallengerGroups([
  dj("Top", 400), dj("Two", 300), dj("Three", 200), dj("Four", 100), dj("Five", 50),
  dj("Six", 40), dj("Seven", 30), dj("Eight", 20), dj("Nine", 15), dj("Ten", 12),
  dj("Eleven", 8), dj("Twelve", 2),
]);
const of = (n: string) => challengerLetter(FIELD.find((f) => f.stageName === n)!, CTX);

test("all three letters name the venue's dates in venue time", () => {
  // 02:00 UTC is Wednesday evening in Denver. Getting this wrong sends sixty
  // people on the Thursday.
  assert.match(of("Top").paragraphs.join("\n"), /Wednesday, September 2/);
  assert.match(of("Six").paragraphs.join("\n"), /Wednesday, September 9/);
  assert.match(of("Eleven").paragraphs.join("\n"), /Knockout Stage starts \*\*Wednesday, September 16/);
});

test("each playing group is told which Wednesday to let go", () => {
  const one = of("Top").paragraphs.join("\n");
  assert.match(one, /required on Wednesday, September 2/);
  assert.match(one, /not required on Wednesday, September 9/);

  const two = of("Six").paragraphs.join("\n");
  assert.match(two, /required on Wednesday, September 9/);
  assert.match(two, /not required on Wednesday, September 2/);
});

test("the bracket group is told both Challenger Nights are optional", () => {
  const body = of("Eleven").paragraphs.join("\n");
  assert.match(body, /September 2: not required/);
  assert.match(body, /September 9: not required/);
  assert.match(body, /Your knockout night: to be confirmed/);
});

test("nobody is told to turn up on a night that is not theirs", () => {
  for (const letter of challengerLetters(FIELD, CTX)) {
    const body = letter.paragraphs.join("\n");
    const claims = (re: RegExp) => (body.match(re) ?? []).length;
    // Exactly one "required on" per letter, and it is never two dates.
    if (letter.group !== "bracket") assert.equal(claims(/\brequired on\b/g) - claims(/not required on/g), 1, letter.stageName);
  }
});

test("both playing groups get the identical scoring rules", () => {
  // The shared block only — not the details card, which is per competitor and
  // is supposed to differ.
  const rules = (n: string) =>
    of(n).paragraphs.filter((p) => !p.startsWith("- ") &&
      // The shared block only. "judges" alone also matches the per-competitor
      // paragraph that carries their own page link, which is meant to differ.
      /3 judges|no online voting|Energy is key/i.test(p)).join("\n");
  assert.equal(rules("Top"), rules("Six"));
  assert.match(rules("Top"), /3 judges/);
  assert.match(rules("Top"), /no online voting/i);
  assert.match(rules("Top"), /Your crowd/);
});

test("the bracket letter never describes a set it is not playing", () => {
  const body = of("Eleven").paragraphs.join("\n");
  assert.ok(!/10-minute live set/.test(body));
  assert.ok(!/3 judges/.test(body));
  assert.match(body, /rankings set the bracket/);
});

test("the placing and the vote count are the competitor's own", () => {
  assert.match(of("Four").paragraphs.join("\n"), /4th of 12/);
  assert.match(of("Four").paragraphs.join("\n"), /100 votes/);
  assert.match(of("Eleven").paragraphs.join("\n"), /11th of 12/);
});

test("no advancement claim is made until the venue has made one", () => {
  // The one thing nobody has answered. Silence is correct; a guess is not.
  for (const letter of challengerLetters(FIELD, CTX)) {
    const body = letter.paragraphs.join("\n");
    assert.ok(!/advance|eliminat|knocked out/i.test(body), letter.stageName);
  }
});

test("an advancement rule, once given, reaches every letter", () => {
  const withRule = { ...CTX, advancement: "The top 8 of each night advance." };
  for (const letter of challengerLetters(FIELD, withRule)) {
    assert.match(letter.paragraphs.join("\n"), /top 8 of each night advance/);
  }
});

test("the dates come out as one facts card in every letter", () => {
  for (const letter of challengerLetters(FIELD, CTX)) {
    const cards = parseBody(letter.paragraphs.join("\n\n")).filter((b) => b.kind === "facts");
    assert.equal(cards.length, 1, `${letter.stageName} should have exactly one card`);
  }
});

test("subjects carry the name and the date, and no em dashes", () => {
  for (const letter of challengerLetters(FIELD, CTX)) {
    assert.match(letter.subject, new RegExp(letter.stageName));
    assert.ok(!/[—–]/.test(letter.subject), letter.subject);
  }
  assert.match(of("Top").subject, /Sep 2/);
  assert.match(of("Six").subject, /Sep 9/);
});

test("letters come out grouped, night one first", () => {
  const groups = challengerLetters(FIELD, CTX).map((l) => l.group);
  assert.deepEqual([...new Set(groups)], ["night1", "night2", "bracket"]);
});

test("a competitor with no address is carried through, not dropped", () => {
  const noAddr = assignChallengerGroups([{ ...dj("Quiet", 500), email: null }]);
  assert.equal(challengerLetter(noAddr[0]!, CTX).to, null);
});

test("the artwork headline is not repeated as the first line of the body", () => {
  // The banner is a picture and the statement is live text. Saying the same
  // words twice spends the line that has to carry the message when images are
  // switched off.
  for (const letter of challengerLetters(FIELD, CTX)) {
    const statement = letter.paragraphs.find((p) => p.startsWith("# "))!.slice(2).trim();
    assert.notEqual(
      statement.toLowerCase(),
      letter.banner.title.toLowerCase(),
      letter.stageName,
    );
  }
});

test("the body headline still says which round it is", () => {
  assert.match(of("Top").paragraphs[0]!, /Challenger Week 1/);
  assert.match(of("Six").paragraphs[0]!, /Challenger Week 2/);
  assert.match(of("Eleven").paragraphs[0]!, /sign-up nights are done/i);
});

test("the bracket letter frames the phase before the placing", () => {
  const body = of("Eleven").paragraphs.join("\n");
  const phase = body.indexOf("sign-up nights are finished");
  const placing = body.indexOf("11th of 12");
  assert.ok(phase > -1 && placing > -1);
  assert.ok(phase < placing, "the phase is stated before the number");
  assert.match(body, /Challenger rounds\*\* and the \*\*Knockout Stage/);
});

test("the bracket group is never given a night as if it were theirs", () => {
  // The Knockout Stage runs over several Wednesdays and the bracket decides
  // who is on which. Naming the first one here would have most of these
  // twenty-six in the room two weeks early, or believing they had missed it.
  const letter = of("Eleven");
  const body = letter.paragraphs.join("\n");
  assert.match(body, /Your knockout night: to be confirmed/);
  assert.match(body, /We will email you your night/);
  assert.match(body, /keep an eye on your inbox/i);
  assert.equal(letter.banner.note, "Your night: to be confirmed");
  assert.match(letter.preheader, /once the bracket is drawn/);
  // The stage date may be named, but only as the stage's.
  assert.match(body, /Knockout Stage starts/);
  assert.ok(!/See you on Wednesday, September 16/.test(body));
});

test("playing competitors get both links, and they are their own", () => {
  for (const name of ["Top", "Six"]) {
    const letter = of(name);
    const body = letter.paragraphs.join("\n");
    // The front page, where the night is read back.
    assert.match(body, /\[OPEN DECKS front page\]\(https:\/\/opendecks\.taverndenver\.com\)/);
    // And their own page, which is the one they send out.
    assert.ok(
      body.includes(`(https://opendecks.taverndenver.com/djs/${letter.slug})`),
      `${name} should link to their own page`,
    );
  }
});

test("the collective name matches what the site calls them", () => {
  // The site labels the two nights "Challenger Week 1" and "Challenger Week 2".
  // "Challenger Nights" alongside those reads as a third thing.
  for (const letter of challengerLetters(FIELD, CTX)) {
    assert.ok(!/Challenger Night/.test(letter.paragraphs.join("\n")), letter.stageName);
  }
});
