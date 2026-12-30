import assert from "node:assert/strict";
import { test } from "node:test";

import { branded } from "./test-brand.ts";

import type { S2Email } from "./email-s2.ts";
import * as __email_s2 from "./email-s2.ts";
const { dailyReminderS2, finalHoursS2, S2_RESULTS_URL, votingClosedS2, votingOpenS2 } = branded(__email_s2);
import type { Recorded, Stage, UpNext } from "./voting-mail.ts";
import * as __voting_mail from "./voting-mail.ts";
const { CLOSED_LATE_MS, dueDecisions, groupUpNext, HOUR, parseAutoSettings, placeFor, plannedSends, SKIP_REASONS, stageKey, votingDays, votingEmailFor, votingStages } = branded(__voting_mail);
import { nightsFromBoard, splitNights, type BoardNightRow } from "./nights.ts";

/**
 * The voting-week emails: when each one is due, what a late or doubled tick
 * does, when a place is shown, and that each letter says each thing once.
 */

// Fri Nov 6 2026, 12:00 MST → Mon Nov 9, 12:00 MST.
const OPENS = Date.parse("2026-11-06T19:00:00Z");
const CLOSES = Date.parse("2026-11-09T19:00:00Z");
const stages = votingStages(OPENS, CLOSES);

const rec = (entries: [string, number, string, number?][] = []) =>
  new Map<string, Recorded>(entries.map(([k, seq, status, attempts]) => [stageKey(k, seq), { status, attempts }]));
const label = (s: Stage) => `${s.kind}:${s.seq}`;
const at = (iso: string) => Date.parse(iso);

test("a Fri noon to Mon noon window: open, day 2, day 3, last 2 hours, closed", () => {
  assert.deepEqual(stages.map(label), ["voting_open:0", "daily:1", "daily:2", "final_hours:0", "closed:0"]);
  assert.deepEqual(
    stages.map((s) => new Date(s.at).toISOString()),
    [
      "2026-11-06T19:00:00.000Z",
      "2026-11-07T19:00:00.000Z",
      "2026-11-08T19:00:00.000Z",
      "2026-11-09T17:00:00.000Z",
      "2026-11-09T19:00:00.000Z",
    ],
  );
  assert.equal(votingDays(OPENS, CLOSES), 3);
});

test("daily reminders stop before closes − 3h; seq is the day number", () => {
  const closes = OPENS + 50 * HOUR; // opens+48h = closes − 2h: too close to the last call
  assert.deepEqual(votingStages(OPENS, closes).map(label), ["voting_open:0", "daily:1", "final_hours:0", "closed:0"]);
  const roomy = OPENS + 51 * HOUR + 1; // opens+48h is just before closes − 3h
  assert.deepEqual(votingStages(OPENS, roomy).map(label), [
    "voting_open:0",
    "daily:1",
    "daily:2",
    "final_hours:0",
    "closed:0",
  ]);
});

test("the last-hours email follows the admin's setting", () => {
  const six = votingStages(OPENS, CLOSES, 6);
  assert.equal(new Date(six.find((s) => s.kind === "final_hours")!.at).toISOString(), "2026-11-09T13:00:00.000Z");
  // 12 hours before: Sunday's daily (closes − 24h) still fits before closes − 13h.
  assert.deepEqual(votingStages(OPENS, CLOSES, 12).map(label), [
    "voting_open:0",
    "daily:1",
    "daily:2",
    "final_hours:0",
    "closed:0",
  ]);
});

test("a broken window has no emails", () => {
  assert.deepEqual(votingStages(CLOSES, OPENS), []);
  assert.deepEqual(votingStages(NaN, CLOSES), []);
});

test("nothing is due before voting opens", () => {
  assert.deepEqual(dueDecisions(stages, rec(), OPENS - 1), []);
});

test("each stage is sent at its tick, once", () => {
  const cases: [string, string][] = [
    ["2026-11-06T19:05:00Z", "voting_open:0"],
    ["2026-11-07T19:05:00Z", "daily:1"],
    ["2026-11-08T19:05:00Z", "daily:2"],
    ["2026-11-09T17:05:00Z", "final_hours:0"],
    ["2026-11-09T19:05:00Z", "closed:0"],
  ];
  const done: [string, number, string][] = [];
  for (const [when, want] of cases) {
    const d = dueDecisions(stages, rec(done), at(when));
    assert.deepEqual(
      d.map((x) => `${x.action} ${label(x.stage)}`),
      [`send ${want}`],
      when,
    );
    // The next tick in the same hour finds it recorded and does nothing.
    const [k, seq] = want.split(":");
    done.push([k!, Number(seq), "sent"]);
    assert.deepEqual(dueDecisions(stages, rec(done), at(when) + 30 * 60_000), [], `${when} again`);
  }
});

test("a late tick sends only the latest stage and skips the rest", () => {
  // Nothing ran from Friday noon until Sunday 12:30.
  const d = dueDecisions(stages, rec(), at("2026-11-08T19:30:00Z"));
  assert.deepEqual(
    d.map((x) => `${x.action} ${label(x.stage)}`),
    ["skip voting_open:0", "skip daily:1", "send daily:2"],
  );
  assert.equal(d[0]!.reason, SKIP_REASONS.replaced);
});

test("nothing older than 3 hours is sent", () => {
  const d = dueDecisions(stages, rec([["voting_open", 0, "sent"]]), at("2026-11-07T22:01:00Z"));
  assert.deepEqual(d.map((x) => `${x.action} ${label(x.stage)}`), ["skip daily:1"]);
  assert.equal(d[0]!.reason, SKIP_REASONS.late);
  // Inside 3 hours it still goes.
  const ok = dueDecisions(stages, rec([["voting_open", 0, "sent"]]), at("2026-11-07T21:59:00Z"));
  assert.deepEqual(ok.map((x) => `${x.action} ${label(x.stage)}`), ["send daily:1"]);
});

test("the last-hours email never goes after the close", () => {
  // final_hours is at 17:00Z; 3 hours of grace would run past the 19:00Z close.
  const final = stages.find((s) => s.kind === "final_hours")!;
  assert.equal(final.until, CLOSES);
});

test("closed may go up to a day late, then it is skipped", () => {
  const before: [string, number, string][] = [
    ["voting_open", 0, "sent"],
    ["daily", 1, "sent"],
    ["daily", 2, "sent"],
    ["final_hours", 0, "sent"],
  ];
  const late = dueDecisions(stages, rec(before), CLOSES + 20 * HOUR);
  assert.deepEqual(late.map((x) => `${x.action} ${label(x.stage)}`), ["send closed:0"]);
  const tooLate = dueDecisions(stages, rec(before), CLOSES + CLOSED_LATE_MS + 1);
  assert.deepEqual(tooLate.map((x) => `${x.action} ${label(x.stage)}`), ["skip closed:0"]);
});

test("a switched-off email is recorded as skipped, the others still go", () => {
  const off = dueDecisions(stages, rec([["voting_open", 0, "sent"]]), at("2026-11-07T19:05:00Z"), (k) => k !== "daily");
  assert.deepEqual(off.map((x) => `${x.action} ${label(x.stage)}`), ["skip daily:1"]);
  assert.equal(off[0]!.reason, SKIP_REASONS.off);
  const closed = dueDecisions(stages, rec(), CLOSES + 60_000, (k) => k !== "daily");
  assert.equal(closed.at(-1)!.action, "send");
});

test("an admin skip holds: the stage is not sent", () => {
  const d = dueDecisions(stages, rec([["voting_open", 0, "sent"], ["daily", 1, "skipped"]]), at("2026-11-07T19:05:00Z"));
  assert.deepEqual(d, []);
});

test("a failed send is retried once, then left alone", () => {
  const now = at("2026-11-07T20:05:00Z");
  const once = dueDecisions(stages, rec([["voting_open", 0, "sent"], ["daily", 1, "failed", 1]]), now);
  assert.deepEqual(once.map((x) => `${x.action} ${label(x.stage)}`), ["retry daily:1"]);
  const twice = dueDecisions(stages, rec([["voting_open", 0, "sent"], ["daily", 1, "failed", 2]]), now);
  assert.deepEqual(twice, []);
});

test("the up-next list shows what is still to come, and its state", () => {
  const all = parseAutoSettings({});
  const now = at("2026-11-07T12:00:00Z");
  const plan = plannedSends(stages, rec([["voting_open", 0, "sent"], ["daily", 2, "skipped"]]), now, all);
  assert.deepEqual(
    plan.map((p) => `${label(p.stage)} ${p.state}`),
    ["daily:1 scheduled", "daily:2 skipped", "final_hours:0 scheduled", "closed:0 scheduled"],
  );
  const offDaily = parseAutoSettings({ "auto.daily": "off" });
  assert.equal(plannedSends(stages, rec(), now, offDaily).find((p) => p.stage.kind === "daily")!.state, "off");
  const paused = parseAutoSettings({ "auto.all": "off" });
  assert.ok(plannedSends(stages, rec(), now, paused).every((p) => p.state === "paused"));
  // Due but not yet picked up: listed as going at the next check.
  const due = plannedSends(stages, rec(), OPENS + 60_000, all);
  assert.equal(`${label(due[0]!.stage)} ${due[0]!.state}`, "voting_open:0 due");
});

test("settings: missing means on and 2 hours; bad hours fall back", () => {
  const d = parseAutoSettings({});
  assert.equal(d.paused, false);
  assert.ok(Object.values(d.on).every(Boolean));
  assert.equal(d.finalHoursBefore, 2);
  assert.equal(parseAutoSettings({ "auto.final_hours_before": "5" }).finalHoursBefore, 5);
  assert.equal(parseAutoSettings({ "auto.final_hours_before": "0" }).finalHoursBefore, 2);
  assert.equal(parseAutoSettings({ "auto.final_hours_before": "13" }).finalHoursBefore, 2);
  assert.equal(parseAutoSettings({ "auto.closed": "OFF" }).on.closed, false);
});

// ------------------------------------------------------------------ places

// Night 1 votes Fri Nov 6 → Mon Nov 9; Night 2 votes Fri Nov 13 → Mon Nov 16.
const NIGHT_1 = { voting_opens_at: "2026-11-06T19:00:00Z", voting_closes_at: "2026-11-09T19:00:00Z" };
const NIGHT_2 = { voting_opens_at: "2026-11-13T19:00:00Z", voting_closes_at: "2026-11-16T19:00:00Z" };
const DURING_1 = Date.parse("2026-11-07T19:00:00Z");
const DURING_2 = Date.parse("2026-11-14T19:00:00Z");

const ev = (id: string, label: string, startsAt: string, w: typeof NIGHT_1) => ({
  event_id: id,
  event_label: label,
  event_kind: "lottery",
  event_starts_at: startsAt,
  ...w,
});
const E1 = ev("e1", "Night 1", "2026-11-05T04:00:00Z", NIGHT_1);
const E2 = ev("e2", "Night 2", "2026-11-12T04:00:00Z", NIGHT_2);
const on = (e: typeof E1, id: string, rank: number | null): BoardNightRow => ({
  ...e,
  dj_id: id,
  stage_name: id,
  rank_in_night: rank,
  votes_in_night: null,
});

const night1 = [on(E1, "a", 1), on(E1, "b", 2), on(E1, "c", 2), on(E1, "d", 4)];

test("place: shown with ranks on and a night that isn't level", () => {
  const nights = nightsFromBoard(night1, DURING_1);
  assert.deepEqual(placeFor("a", nights, "rank_only"), { rank: 1, of: 4, tied: false, night: "Night 1" });
  assert.deepEqual(placeFor("b", nights, "public"), { rank: 2, of: 4, tied: true, night: "Night 1" });
  assert.deepEqual(placeFor("d", nights, "final"), { rank: 4, of: 4, tied: false, night: "Night 1" });
});

test("place: hidden when ranks are hidden, the night is level, voting hasn't opened, or they aren't on it", () => {
  const nights = nightsFromBoard(night1, DURING_1);
  assert.equal(placeFor("a", nights, "hidden"), null);
  assert.equal(placeFor("a", nights, null), null);
  assert.equal(placeFor("a", nightsFromBoard(night1.map((r) => ({ ...r, rank_in_night: 1 })), DURING_1), "rank_only"), null);
  assert.equal(placeFor("zz", nights, "rank_only"), null);
  assert.equal(placeFor("a", nightsFromBoard(night1, Date.parse("2026-11-05T19:00:00Z")), "rank_only"), null);
});

test("place: only against their own night, never the whole season", () => {
  const nights = nightsFromBoard([...night1, on(E2, "e", 1), on(E2, "f", 2), on(E2, "g", 3)], DURING_2);
  assert.deepEqual(placeFor("e", nights, "rank_only"), { rank: 1, of: 3, tied: false, night: "Night 2" });
  assert.deepEqual(placeFor("g", nights, "rank_only"), { rank: 3, of: 3, tied: false, night: "Night 2" });
  assert.deepEqual(placeFor("d", nights, "rank_only"), { rank: 4, of: 4, tied: false, night: "Night 1" });
  // A night of one has no place to give.
  assert.equal(placeFor("e", nightsFromBoard([...night1, on(E2, "e", 1)], DURING_2), "rank_only"), null);
});

test("place: a judged night (judges only) is never what a voting email talks about", () => {
  // DJ "a" is on Night 1's vote and on Round 1's line-up, a judged night.
  const round = { ...E1, event_id: "r1", event_label: "Round 1", event_kind: "challenger", event_starts_at: "2026-11-07T04:00:00Z" };
  const nights = nightsFromBoard([...night1, on(round, "a", 1), on(round, "b", 2)], DURING_1);
  assert.deepEqual(placeFor("a", nights, "rank_only"), { rank: 1, of: 4, tied: false, night: "Night 1" });
  assert.equal(placeFor("zz", nights, "rank_only"), null);
});

test("place: with no calendar yet, the window fallback gives the same answer", () => {
  // Season ranks run across both groups: Night 2's leader is 5th season-wide.
  const nights = splitNights(
    [
      { id: "a", vote_rank: 1, ...NIGHT_1 },
      { id: "b", vote_rank: 2, ...NIGHT_1 },
      { id: "e", vote_rank: 5, ...NIGHT_2 },
      { id: "f", vote_rank: 6, ...NIGHT_2 },
    ],
    DURING_2,
  );
  assert.deepEqual(placeFor("e", nights, "rank_only"), { rank: 1, of: 2, tied: false, night: "Night 2" });
});

// ------------------------------------------------------------------ the letters

const KIT = "https://opendecks.taverndenver.com/kit/abc";
const OPENS_ISO = "2026-11-06T19:00:00Z";
const CLOSES_ISO = "2026-11-09T19:00:00Z";
const third = { rank: 3, of: 11, tied: false, night: "Night 1" };

const letters: Record<string, S2Email> = {
  open: votingOpenS2({ stageName: "MASTERMASH", closesAt: CLOSES_ISO, link: KIT }),
  dailyPlace: dailyReminderS2({ day: 2, days: 3, closesAt: CLOSES_ISO, place: third, link: KIT }),
  dailyFirst: dailyReminderS2({ day: 3, days: 3, closesAt: CLOSES_ISO, place: { rank: 1, of: 11, tied: false, night: "Night 1" }, link: KIT }),
  dailyNoPlace: dailyReminderS2({ day: 2, days: 3, closesAt: CLOSES_ISO, place: null, link: KIT }),
  final: finalHoursS2({ hours: 2, closesAt: CLOSES_ISO, place: third, link: KIT }),
  finalNoPlace: finalHoursS2({ hours: 1, closesAt: CLOSES_ISO, place: null, link: KIT }),
  closed: votingClosedS2({ stageName: "MASTERMASH", place: third }),
  closedNoPlace: votingClosedS2({ stageName: "MASTERMASH", place: null }),
};

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}#]+/gu, " ").trim();

for (const [name, email] of Object.entries(letters)) {
  test(`${name}: no line said twice, headline not repeated, address once`, () => {
    const lines = email.text.split("\n").map(norm).filter(Boolean);
    assert.equal(new Set(lines).size, lines.length, `repeated line in ${name}:\n${email.text}`);
    // The headline (second line of the text part) appears nowhere else.
    const headline = norm(email.text.split("\n")[1]!);
    const rest = lines.slice(2).join(" | ");
    assert.ok(!rest.includes(headline), `${name} repeats "${headline}"`);
    assert.equal(email.html.split("2301 Blake St").length - 1, 1);
    assert.equal(email.text.split("2301 Blake St").length - 1, 1);
    // One button.
    assert.equal((email.html.match(/border-radius:999px/g) ?? []).length, 1);
    // Never a vote count.
    assert.ok(!/\d+\s+votes?\b/i.test(email.text), `${name} shows a count`);
  });
}

test("subjects are short and all different", () => {
  const subjects = [letters.open, letters.dailyPlace, letters.final, letters.closed].map((l) => l.subject);
  assert.equal(new Set(subjects).size, subjects.length);
  for (const s of subjects) assert.ok(s.length <= 45, s);
});

test("links: kit page while voting runs, the results on the main page once closed", () => {
  for (const l of [letters.open, letters.dailyPlace, letters.final]) {
    assert.ok(l.html.includes(`href="${KIT}"`));
    assert.ok(l.text.includes(KIT));
  }
  assert.equal(S2_RESULTS_URL, "https://opendecks.taverndenver.com/#vote");
  assert.ok(letters.closed.html.includes(`href="${S2_RESULTS_URL}"`));
  assert.ok(letters.closed.text.includes(S2_RESULTS_URL));
  assert.ok(!letters.closed.html.includes("/kit/"));
});

test("places: shown when given, never when not", () => {
  assert.match(letters.dailyPlace.text, /You're #3 of 11 on Night 1 right now/);
  assert.match(letters.final.text, /#3 of 11 on Night 1/);
  assert.match(letters.closed.text, /You finished #3 of 11 on Night 1/);
  for (const l of [letters.dailyNoPlace, letters.finalNoPlace, letters.closedNoPlace, letters.open]) {
    assert.ok(!/#\d/.test(l.text), l.text);
  }
  assert.match(
    dailyReminderS2({ day: 2, days: 3, closesAt: CLOSES_ISO, place: { rank: 2, of: 5, tied: true, night: "Night 2" }, link: KIT }).text,
    /tied for #2 of 5 on Night 2/,
  );
});

test("days and times: which day it is, and Denver time", () => {
  assert.match(letters.dailyPlace.text, /day 2 of 3/i);
  assert.match(letters.open.text, /Mon Nov 9, 12 PM/);
  assert.match(letters.final.subject, /^2 hours left/);
  assert.match(letters.finalNoPlace.subject, /^1 hour left/);
});

test("votingEmailFor picks the letter for each stage", () => {
  const input = { stageName: "MASTERMASH", opensAt: OPENS_ISO, closesAt: CLOSES_ISO, link: KIT, place: third, finalHoursBefore: 2 };
  assert.equal(votingEmailFor({ kind: "voting_open", seq: 0 }, input).subject, letters.open.subject);
  assert.match(votingEmailFor({ kind: "daily", seq: 1 }, input).text, /day 2 of 3/i);
  assert.match(votingEmailFor({ kind: "daily", seq: 2 }, input).text, /day 3 of 3/i);
  assert.equal(votingEmailFor({ kind: "final_hours", seq: 0 }, input).subject, "2 hours left to vote");
  assert.equal(votingEmailFor({ kind: "closed", seq: 0 }, input).subject, letters.closed.subject);
});

test("coming up: one row per email per moment, every DJ counted, none dropped", () => {
  const at = Date.parse(OPENS_ISO);
  const names = ["tldr", "ALTITUDE", "DJ Maabi", "Jdawg", "Kaleido", "Lovemuffin", "Mastermash", "Nightjar", "Rosa Negra", "SurpriseGuest", "VIaLOBO"];
  const list: UpNext[] = [
    ...names.map((n, i) => ({
      djId: `d${i}`,
      stageName: n,
      kind: "voting_open" as const,
      seq: 0,
      at,
      state: i === 3 ? ("skipped" as const) : ("scheduled" as const),
    })),
    { djId: "d0", stageName: "tldr", kind: "daily", seq: 1, at: at + 24 * HOUR, state: "paused" },
  ];
  const groups = groupUpNext(list);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]!.kind, "voting_open");
  assert.equal(groups[0]!.djs.length, 11);
  assert.equal(groups[0]!.going, 10);
  assert.equal(groups[0]!.skipped, 1);
  assert.equal(groups[0]!.state, "scheduled");
  assert.equal(groups[0]!.djs[0]!.stageName, "ALTITUDE");
  assert.equal(groups[1]!.state, "paused");
  assert.equal(groups[1]!.going, 0);
});
