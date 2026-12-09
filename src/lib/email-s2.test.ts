import assert from "node:assert/strict";
import { test } from "node:test";

import { branded } from "./test-brand.ts";

import { parseBody } from "./email-blocks.ts";
import * as __email_s2 from "./email-s2.ts";
const { campaignHtmlS2, campaignTextS2, challengerBattleS2, challengerReminderS2, challengerResultS2, denverShort, drawnS2, S2_HEADER_URL, signupReceiptS2, verificationS2, votingWindowText } = branded(__email_s2);

/**
 * The Season 2 emails, pinned: every one carries the header picture by its
 * public URL, says the essential thing in live text, escapes what an entrant
 * typed, and carries none of Season 1's wording.
 */

const NAME = `DJ <b>"Tom & Jerry"</b>`;
const ESCAPED = "DJ &lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;";

const signup = signupReceiptS2({
  stageName: NAME,
  version: "1.4",
  prize: "6-Month Residency",
  prizeTerms: "$6,000 payout at The Warehouse",
  subject: "x, you're in the hat for OPEN DECKS",
});
const verify = verificationS2({ code: "482913", djName: NAME });
const drawn = drawnS2({
  stageName: NAME,
  opensAt: "2026-11-06T19:00:00Z",
  closesAt: "2026-11-09T19:00:00Z",
  link: "https://opendecks.taverndenver.com/kit/abc",
});
const campaignInput = {
  subject: "Voting opens Friday",
  preheader: "Every drawn DJ needs your vote.",
  blocks: parseBody("# Voting opens Friday\n\nOne a day, **Friday noon to Monday noon**. [See the board](https://opendecks.taverndenver.com/djs)"),
  cta: { label: "Vote now", url: "https://opendecks.taverndenver.com/djs" },
  unsubscribeUrl: "https://opendecks.taverndenver.com/unsubscribe?t=abc",
};
const campaign = { html: campaignHtmlS2(campaignInput), text: campaignTextS2(campaignInput) };

const all = { signup, verify, drawn, campaign };

for (const [name, email] of Object.entries(all)) {
  test(`${name}: header picture, alt text, footer, no Season 1 wording`, () => {
    assert.ok(email.html.includes(`src="${S2_HEADER_URL}"`));
    assert.ok(email.html.includes('alt="OPEN DECKS at The Warehouse at the Tavern"'));
    assert.ok(email.html.includes("2301 Blake St"));
    for (const banned of ["$12,000", "Season 1", "challenger", "Challenger", "/api/email/art"]) {
      assert.ok(!email.html.includes(banned), `${name} html has ${banned}`);
      assert.ok(!email.text.includes(banned), `${name} text has ${banned}`);
    }
    assert.ok(email.text.trim().length > 40);
    assert.ok(!/<[a-z]/i.test(email.text.split(NAME).join("")), "plain text has no markup");
  });
}

test("stage names are escaped in the HTML and plain in the text", () => {
  for (const email of [signup, verify, drawn]) {
    assert.ok(email.html.includes(ESCAPED));
    assert.ok(!email.html.includes("<b>\"Tom"));
    assert.ok(email.text.includes(NAME));
  }
});

test("sign-up receipt says the version, the draw rule and the prize from copy", () => {
  assert.match(signup.html, /You&#39;re in the hat|You're in the hat/);
  assert.ok(signup.html.includes("(v1.4) are on file"));
  assert.ok(signup.text.includes("a draw night at The Warehouse at the Tavern. Every date is on the calendar."));
  assert.ok(signup.text.includes("Grand prize: 6-Month Residency, $6,000 payout at The Warehouse."));
  assert.ok(signup.html.includes("See Season 2"));
});

test("sign-up receipt names the next draw night when there is one", () => {
  const next = signupReceiptS2({
    stageName: "X",
    version: "1.4",
    prize: "P",
    prizeTerms: "T",
    subject: "s",
    nextDraw: { day: "Wednesday, November 11", doors: "8 PM", last: false },
  });
  assert.ok(next.text.includes("Wednesday, November 11 at The Warehouse at the Tavern, doors 8 PM."));
  assert.ok(!next.text.includes("Wednesdays"));
});

test("the voting code is live text, and the subject is unchanged", () => {
  assert.equal(verify.subject, "482913 is your OPEN DECKS voting code");
  assert.match(verify.html, /<span[^>]*>482913<\/span>/);
  assert.ok(verify.text.includes("482913"));
  assert.ok(verify.text.includes("It works for 20 minutes."));
  assert.ok(verify.text.includes("Didn't ask for this? Ignore it."));
});

test("drawn email states the window in Denver time and links the kit", () => {
  assert.ok(drawn.text.includes("Voting: Fri Nov 6, 12 PM to Mon Nov 9, 12 PM (Denver time)."));
  assert.ok(drawn.html.includes('href="https://opendecks.taverndenver.com/kit/abc"'));
  assert.ok(drawn.html.includes("Your page &amp; posts"));
});

test("Denver short dates: minutes only when not on the hour, DST respected", () => {
  assert.equal(denverShort("2026-11-06T19:00:00Z"), "Fri Nov 6, 12 PM");
  assert.equal(denverShort("2026-11-07T02:30:00Z"), "Fri Nov 6, 7:30 PM");
  // Before the clocks change (MDT, UTC-6).
  assert.equal(denverShort("2026-10-30T18:00:00Z"), "Fri Oct 30, 12 PM");
  assert.equal(
    votingWindowText("2026-11-06T19:00:00Z", "2026-11-09T19:00:00Z"),
    "Fri Nov 6, 12 PM to Mon Nov 9, 12 PM",
  );
});

test("campaigns: first big line becomes the headline once, bold white, links amber, unsubscribe kept", () => {
  assert.equal(campaign.html.split("Voting opens Friday").length - 1, 2); // <title> + headline
  assert.ok(campaign.html.includes('<strong style="color:#ffffff'));
  assert.ok(campaign.html.includes('style="color:#ffb15c;text-decoration:underline">See the board</a>'));
  assert.ok(
    campaign.html.includes(
      `Don't want these? <a href="https://opendecks.taverndenver.com/unsubscribe?t=abc"`,
    ),
  );
  assert.equal(campaign.html.split("2301 Blake St").length - 1, 1); // the postal address, once;
  assert.ok(campaign.text.includes("Unsubscribe: https://opendecks.taverndenver.com/unsubscribe?t=abc"));
  assert.ok(campaign.text.includes("Vote now: https://opendecks.taverndenver.com/djs"));
});

test("campaigns: a banner title is not repeated by the same big line in the body", () => {
  const html = campaignHtmlS2({ ...campaignInput, banner: { kicker: "Season 2", title: "Voting opens Friday" } });
  assert.equal(html.split("Voting opens Friday").length - 1, 2); // <title> + headline
  assert.ok(html.includes(">Season 2</p>"));
});

test("campaigns: a reply without a banner gets no subject headline", () => {
  const html = campaignHtmlS2({
    subject: "Re: your message to OPEN DECKS",
    blocks: parseBody("Thanks, see you Wednesday."),
    banner: null,
  });
  assert.ok(!html.includes("<h1"));
  assert.ok(html.includes("Thanks, see you Wednesday."));
});

test("a banner title is never repeated by a body line that differs only in punctuation", () => {
  const html = campaignHtmlS2({
    ...campaignInput,
    blocks: parseBody("# Voting opens Friday!\n\nOne a day."),
    banner: { kicker: "Season 2", title: "VOTING OPENS FRIDAY" },
  });
  assert.equal(html.toLowerCase().split("voting opens friday").length - 1, 2); // <title> + headline
});

/* ------------------------------------------------------ Knockout letters */

const BATTLE = {
  stageName: "ALTITUDE",
  seed: 71,
  opponentName: "KALEIDO",
  opponentSeed: 72,
  startsAt: "2026-12-17T04:00:00Z", // Wed Dec 16, 9 PM Denver
  doorsAt: "2026-12-17T03:00:00Z",
};

test("Knockout battle of two: one opponent, head to head, as before", () => {
  const m = challengerBattleS2(BATTLE);
  assert.match(m.text, /ALTITUDE vs KALEIDO/);
  assert.match(m.text, /you're seed #71, up against #72 KALEIDO\. One battle, head to head/);
  assert.doesNotMatch(m.text, /three-way/i);
});

test("Knockout letters ask the DJ to bring their people: 2 points a door ticket", () => {
  const line = /Bring your people: have them give your name at the door on their ticket\. Each ticket is 2 points on top of the judges' score\./;
  for (const m of [challengerBattleS2(BATTLE), challengerBattleS2({ ...BATTLE, moved: true }), challengerReminderS2(BATTLE)]) {
    assert.match(m.text, line);
    assert.match(m.html, /Bring your people:/);
  }
});

test("Knockout three-way: both opponents with seeds, and only one goes through", () => {
  const three = { ...BATTLE, secondOpponent: { name: "JDAWG", seed: 73 } };
  const m = challengerBattleS2(three);
  assert.equal(m.subject, "Your Knockout battle: Wednesday, Dec 16");
  assert.match(m.text, /ALTITUDE vs KALEIDO vs JDAWG/);
  assert.match(m.text, /you're seed #71, in a three-way battle against #72 KALEIDO and #73 JDAWG/);
  assert.match(m.text, /the judges pick one winner, and only that DJ goes through/);
  assert.doesNotMatch(m.text, /head to head/);
  assert.match(m.html, /#72 KALEIDO and #73 JDAWG/);
  const moved = challengerBattleS2({ ...three, moved: true });
  assert.match(moved.text, /This replaces our earlier email\./);
  assert.match(moved.text, /three-way battle against #72 KALEIDO and #73 JDAWG/);
  const r = challengerReminderS2(three);
  assert.equal(r.subject, "Tonight: your Knockout battle vs KALEIDO and JDAWG");
  assert.match(r.text, /#71 ALTITUDE vs #72 KALEIDO vs #73 JDAWG\. A three-way battle: the judges pick one winner of the three\./);
});

test("Knockout result letters: header, footer, no Season 1 wording, names escaped", () => {
  const base = { opponents: ["KALEIDO"], winnerName: NAME, startsAt: BATTLE.startsAt, scores: [] };
  const win = challengerResultS2({ ...base, stageName: NAME, through: true, quarterFinal: null });
  const out = challengerResultS2({ ...base, stageName: "KALEIDO", through: false });
  for (const m of [win, out]) {
    assert.ok(m.html.includes(`src="${S2_HEADER_URL}"`));
    assert.ok(m.html.includes("2301 Blake St"));
    assert.ok(m.html.includes(ESCAPED));
    assert.ok(!m.html.includes('<b>"Tom'));
    for (const banned of ["$12,000", "Season 1", "challenger", "Challenger"]) {
      assert.ok(!m.text.includes(banned) && !m.html.includes(banned), banned);
    }
  }
  assert.match(win.text, /Quarter Finals/);
  assert.match(win.text, /mandatory/);
  assert.match(out.text, /next season/);
  assert.doesNotMatch(out.text, /mandatory/);
});

test("Knockout battle letters are unchanged by the result letter", () => {
  assert.equal(challengerBattleS2(BATTLE).subject, "Your Knockout battle: Wednesday, Dec 16");
  assert.equal(challengerBattleS2({ ...BATTLE, moved: true }).subject, "Change: your Knockout battle is now Wednesday, Dec 16");
  assert.equal(challengerReminderS2(BATTLE).subject, "Tonight: your Knockout battle vs KALEIDO");
});

test("Knockout saved letter: saved by the judges, through, the result stands, mandatory", () => {
  const base = { opponents: ["KALEIDO"], winnerName: "KALEIDO", startsAt: BATTLE.startsAt, scores: [] };
  const m = challengerResultS2({ ...base, stageName: "JDAWG", through: false, saved: true, quarterFinal: null });
  assert.equal(m.subject, "You've been saved, JDAWG");
  assert.match(m.text, /KALEIDO won your Knockout battle on .*, but the judges have saved you\. You're through to the Quarter Finals\./);
  assert.match(m.text, /The battle's result stands: KALEIDO won it\./);
  assert.match(m.text, /mandatory/);
  assert.doesNotMatch(m.text, /next season/);
  for (const banned of ["Season 1", "challenger", "Challenger"]) assert.ok(!m.text.includes(banned) && !m.html.includes(banned), banned);
  // Not saved: still the thank-you.
  assert.match(challengerResultS2({ ...base, stageName: "JDAWG", through: false }).subject, /Thank you for playing/);
});
