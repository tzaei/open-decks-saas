import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_STANDARD,
  DEFAULT_WINNER,
  fillLetter,
  ordinal,
  rankResults,
  resultEmail,
  winnerEmail,
} from "./results-email.ts";

const row = (stageName: string, votes: number) => ({
  stageName,
  email: `${stageName}@x.com`,
  votes,
  doorVotes: 0,
  doorGuests: 0,
});

test("ranking shares positions on equal counts", () => {
  const ranked = rankResults([row("A", 10), row("B", 10), row("C", 3)]);
  assert.deepEqual(ranked.map((r) => [r.stageName, r.rank, r.tied]), [
    ["A", 1, true],
    ["B", 1, true],
    ["C", 3, false],
  ]);
});

test("ordinals survive the teens", () => {
  assert.equal(ordinal(1), "1st");
  assert.equal(ordinal(2), "2nd");
  assert.equal(ordinal(3), "3rd");
  assert.equal(ordinal(11), "11th");
  assert.equal(ordinal(12), "12th");
  assert.equal(ordinal(13), "13th");
  assert.equal(ordinal(21), "21st");
});

test("the winner letter states a bonus only when the week has one", () => {
  const [top] = rankResults([row("Evasive", 379), row("B", 10)]);

  // A week that carries one names the amount the venue set.
  const paid = winnerEmail(top!, 15, "Week One", {
    closesAt: "2026-08-09T06:00:00Z",
    bonus: 250,
  });
  assert.match(paid.subject, /#1/);
  assert.match(paid.paragraphs.join("\n"), /379 votes/);
  assert.match(paid.paragraphs.join("\n"), /\$250/);
  assert.match(paid.paragraphs.join("\n"), /staff will contact you/i);

  // A week that does not must never mention money, or leave a gap where the
  // sentence was. This is the week two case: there is no bonus.
  const unpaid = winnerEmail(top!, 22, "Week Two", {
    closesAt: "2026-08-17T15:00:00Z",
    bonus: null,
  });
  assert.ok(!/\$/.test(unpaid.paragraphs.join("\n")), "no money is promised");
  assert.ok(!/bonus/i.test(unpaid.preheader), "the preheader stays clean too");
  assert.ok(
    unpaid.paragraphs.every((p) => p.trim().length > 0),
    "no empty paragraph left behind",
  );
});

test("the letters say when voting actually closed", () => {
  const [top] = rankResults([row("A", 10), row("B", 4)]);

  // Week two closes Monday at 9am, not midnight.
  const monday = winnerEmail(top!, 22, "Week Two", {
    closesAt: "2026-08-17T15:00:00Z",
    bonus: null,
  });
  assert.match(
    monday.paragraphs.join("\n"),
    /Monday at 9:00\u202fAM|Monday at 9:00 AM/,
  );
  assert.ok(!/midnight/i.test(monday.paragraphs.join("\n")));

  const standard = resultEmail(rankResults([row("C", 5)])[0]!, 22, "Week Two", {
    closesAt: "2026-08-17T15:00:00Z",
    bonus: null,
  });
  assert.ok(!/midnight/i.test(standard.paragraphs.join("\n")));
});

test("the rest letter says the rank, the release and the seeding", () => {
  const ranked = rankResults([row("A", 100), row("B", 40), row("C", 40)]);
  const b = ranked.find((r) => r.stageName === "B")!;
  const mail = resultEmail(b, 15, "Week One");
  // Asserted against the whole letter rather than by paragraph index: where a
  // sentence sits is a layout decision, and pinning it to position 2 means
  // every design change breaks a test about wording.
  const body = mail.paragraphs.join("\n");
  assert.match(body, /tied 2nd of 15/);
  assert.match(body, /Two things follow from that/);
  assert.match(body, /can't be drawn again/);
  assert.match(body, /who you can challenge depends on where you sit/);
  assert.match(body, /seeding comes from vote totals/);
});

test("a door line appears only when guests actually came", () => {
  const withDoor = rankResults([{ ...row("A", 50), doorVotes: 8, doorGuests: 4 }])[0]!;
  assert.match(
    resultEmail(withDoor, 15, "Week One").paragraphs.join("\n"),
    /From the door: 8 of those/,
  );
  const without = rankResults([row("B", 50)])[0]!;
  // "the door" appears in the challenger-night paragraph either way, so the
  // check is for the stats row specifically, not the word.
  assert.ok(
    !/From the door/.test(
      resultEmail(without, 15, "Week One").paragraphs.join("\n"),
    ),
  );
});

test("an edited template fills its own placeholders", () => {
  const [top] = rankResults([{ ...row("Evasive", 379), doorVotes: 6, doorGuests: 3 }]);
  const mail = fillLetter(
    {
      subject: "{name}: {place} in {week}",
      preheader: "{votes} of {field}",
      body: "Line one.{door}\n\nLine two.",
    },
    top!,
    15,
    "Week One",
  );
  assert.equal(mail.subject, "Evasive: 1st in Week One");
  assert.equal(mail.preheader, "379 of 15");
  assert.deepEqual(mail.paragraphs, [
    "Line one. That includes the 6 your guests added at the door.",
    "Line two.",
  ]);
});

test("a placeholder nobody defined is left alone rather than blanked", () => {
  const [only] = rankResults([row("A", 1)]);
  const mail = fillLetter(
    { subject: "{nonsense}", preheader: "", body: "{name} and {nonsense}" },
    only!,
    1,
    "Week One",
  );
  assert.equal(mail.subject, "{nonsense}");
  assert.equal(mail.paragraphs[0], "A and {nonsense}");
});

test("the shipped default still says the door rule starts at challenger nights", () => {
  const [only] = rankResults([row("A", 1)]);
  const mail = fillLetter(DEFAULT_STANDARD, only!, 1, "Week One");
  const doorPara = mail.paragraphs.find((p) => /two votes/.test(p))!;
  assert.match(doorPara, /From your Challenger Night onward/);
  assert.match(doorPara, /doesn't apply to the OPEN DECKS nights in between/);
});

test("the numbers come out as a facts card, not a sentence", () => {
  const ranked = rankResults([
    { ...row("A", 1204), doorVotes: 24, doorGuests: 12 },
    row("B", 900),
  ]);
  const rows = resultEmail(ranked[0]!, 8, "Week Three", {
    closesAt: "2026-08-24T15:00:00Z",
  })
    .paragraphs.join("\n")
    .split("\n")
    .filter((l) => l.startsWith("- "));

  assert.deepEqual(rows, [
    "- Final count: 1,204 votes",
    "- Where you finished: 1st of 8",
    "- From the door: 24 of those, from guests who gave your name",
  ]);
});

test("a week with no door guests leaves no gap in the card", () => {
  const [only] = rankResults([row("A", 40)]);
  const body = resultEmail(only!, 6, "Week Three").paragraphs.join("\n");
  // Two rows, adjacent — an empty line between them would split the card in
  // two when the blocks are parsed.
  assert.match(body, /- Final count: 40 votes\n- Where you finished: 1st of 6/);
});

test("the last week does not send people to a night that does not exist", () => {
  const [only] = rankResults([row("A", 40)]);
  const body = fillLetter(DEFAULT_STANDARD, only!, 9, "Week Four", {
    closesAt: "2026-08-31T15:00:00Z",
    moreLottery: false,
    nextRound: { label: "Challenger Night", on: "Wednesday, September 2" },
  }).paragraphs.join("\n");

  assert.ok(!/next out of the hat/.test(body), "nobody is next out of the hat");
  assert.ok(!/remaining lottery nights/.test(body), "there are none");
  assert.ok(!/nothing to organize yet/.test(body), "the door counts in two days");
  assert.match(body, /draws are finished for the season/);
  // The lead-in promised a pair; only one thing follows now.
  assert.ok(!/Two things follow/.test(body));
  assert.match(body, /Challenger Night on Wednesday, September 2/);
  assert.match(body, /Challenger Nights start Wednesday, September 2/);
});

test("mid-season it still reads the way it always did", () => {
  const [only] = rankResults([row("A", 40)]);
  const body = fillLetter(DEFAULT_STANDARD, only!, 9, "Week Two", {
    closesAt: "2026-08-17T15:00:00Z",
    moreLottery: true,
    nextRound: null,
  }).paragraphs.join("\n");

  assert.match(body, /Two things follow from that/);
  assert.match(body, /can't be drawn again/);
  assert.match(body, /next out of the hat/);
  assert.match(body, /nothing to organize yet/);
});

test("the winner's letter carries the same dated promise", () => {
  const [top] = rankResults([row("A", 400), row("B", 10)]);
  const body = fillLetter(DEFAULT_WINNER, top!, 9, "Week Four", {
    closesAt: "2026-08-31T15:00:00Z",
    moreLottery: false,
    nextRound: { label: "Challenger Night", on: "Wednesday, September 2" },
  }).paragraphs.join("\n");
  assert.ok(!/nothing to organize yet/.test(body));
  assert.match(body, /Challenger Nights start Wednesday, September 2/);
  assert.match(body, /the number stands/);
});
