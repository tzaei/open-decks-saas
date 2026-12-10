import assert from "node:assert/strict";
import { test } from "node:test";

import { branded } from "./test-brand.ts";

import * as __email_s2 from "./email-s2.ts";
const { S2_VOTE_URL, voterReminderS2 } = branded(__email_s2);
import type { Night } from "./nights.ts";
import type { VoteWindow, VoterReminderDeps } from "./voter-reminders.ts";
import * as __voter_reminders from "./voter-reminders.ts";
const { daySentence, dueReminder, planReminders, REMINDER_SKIP, reminderEmailFor, runVoterReminders, slotOn, summarizeReminderLog, upcomingReminders, voteWindowsFrom } = branded(__voter_reminders);
import * as __voting_mail from "./voting-mail.ts";
const { parseAutoSettings } = branded(__voting_mail);

/**
 * The daily voter reminder: when it may go (Denver wall clock, DST-safe),
 * who gets it, that nobody gets two in a day however the ticks fall, and
 * that the letter says each thing once and always carries the unsubscribe.
 */

const at = (iso: string) => Date.parse(iso);

// Night 1: Fri Nov 6 2026, 12 PM MST → Mon Nov 9, 12 PM MST (UTC−7 after Nov 1).
const NIGHT_1: VoteWindow = {
  number: 1,
  label: "Night 1",
  opensAt: "2026-11-06T19:00:00.000Z",
  closesAt: "2026-11-09T19:00:00.000Z",
};
const due = (iso: string, windows: VoteWindow[] = [NIGHT_1]) => dueReminder(windows, at(iso));

// ------------------------------------------------------------------ when

test("Friday, opening day: from 12:05 PM, not before", () => {
  assert.equal(due("2026-11-06T16:00:00Z"), null, "9 AM: voting isn't open");
  assert.equal(due("2026-11-06T17:00:00Z"), null, "10 AM: still not open");
  assert.equal(due("2026-11-06T19:04:00Z"), null, "12:04 PM: too soon after the open");
  const d = due("2026-11-06T19:05:00Z");
  assert.ok(d);
  assert.equal(d.day, "2026-11-06");
  assert.equal(d.window.label, "Night 1");
  assert.equal(d.link, S2_VOTE_URL);
  assert.ok(due("2026-11-06T22:00:00Z"), "3 PM: still goes (a tick that missed noon)");
});

test("Saturday and Sunday: from 10 AM", () => {
  assert.equal(due("2026-11-07T16:59:00Z"), null, "9:59 AM Sat");
  assert.equal(due("2026-11-07T17:00:00Z")?.day, "2026-11-07", "10 AM Sat");
  assert.equal(due("2026-11-08T16:30:00Z"), null, "9:30 AM Sun");
  assert.equal(due("2026-11-08T17:05:00Z")?.day, "2026-11-08", "10:05 AM Sun");
});

test("Monday: 10 AM until an hour before the close, then nothing", () => {
  assert.equal(due("2026-11-09T17:00:00Z")?.day, "2026-11-09", "10 AM Mon");
  const d = due("2026-11-09T17:59:00Z");
  assert.ok(d, "10:59 AM Mon");
  assert.equal(d.until, at("2026-11-09T18:00:00Z"), "stops starting sends at 11 AM");
  assert.equal(due("2026-11-09T18:00:00Z"), null, "11 AM Mon: last hour");
  assert.equal(due("2026-11-09T19:30:00Z"), null, "after the close");
  assert.equal(due("2026-11-10T17:00:00Z"), null, "Tuesday");
});

test("never at or after 9 PM Denver", () => {
  assert.ok(due("2026-11-07T03:59:00Z"), "8:59 PM Fri");
  assert.equal(due("2026-11-07T04:00:00Z"), null, "9 PM Fri");
  assert.equal(due("2026-11-08T05:30:00Z"), null, "10:30 PM Sat");
  assert.equal(due("2026-11-07T06:00:00Z"), null, "11 PM Fri");
  // Friday's send window ends at 9 PM.
  assert.equal(due("2026-11-07T03:00:00Z")!.until, at("2026-11-07T04:00:00Z"));
});

test("no day whose window closes before 10 AM (or by 11 AM: the last hour is off)", () => {
  const early: VoteWindow = { ...NIGHT_1, closesAt: "2026-11-09T16:30:00Z" }; // Mon 9:30 AM
  assert.equal(slotOn("2026-11-09", early), null);
  const eleven: VoteWindow = { ...NIGHT_1, closesAt: "2026-11-09T18:00:00Z" }; // Mon 11 AM
  assert.equal(slotOn("2026-11-09", eleven), null);
  assert.ok(slotOn("2026-11-08", early), "Sunday still gets one");
});

test("a window that opens before 10 AM starts at 10 AM", () => {
  const morning: VoteWindow = { ...NIGHT_1, opensAt: "2026-11-06T15:00:00Z" }; // Fri 8 AM
  assert.equal(slotOn("2026-11-06", morning)!.from, at("2026-11-06T17:00:00Z"));
});

test("DST: 10 AM is 10 AM Denver on both sides of the change", () => {
  // Fri Oct 30 2026 12 PM MDT → Mon Nov 2 12 PM MST. Clocks go back Sun Nov 1.
  const fall: VoteWindow = { number: 1, label: "Night 0", opensAt: "2026-10-30T18:00:00Z", closesAt: "2026-11-02T19:00:00Z" };
  assert.equal(slotOn("2026-10-30", fall)!.from, at("2026-10-30T18:05:00Z"), "Fri 12:05 PM MDT");
  assert.equal(slotOn("2026-10-31", fall)!.from, at("2026-10-31T16:00:00Z"), "Sat 10 AM MDT");
  assert.equal(slotOn("2026-11-01", fall)!.from, at("2026-11-01T17:00:00Z"), "Sun 10 AM MST");
  assert.equal(slotOn("2026-11-01", fall)!.until, at("2026-11-02T04:00:00Z"), "Sun 9 PM MST");
  assert.equal(dueReminder([fall], at("2026-11-01T16:30:00Z")), null, "9:30 AM MST Sun");
  assert.equal(dueReminder([fall], at("2026-11-01T17:00:00Z"))?.day, "2026-11-01");
  assert.equal(slotOn("2026-11-02", fall)!.until, at("2026-11-02T18:00:00Z"), "Mon 11 AM MST");
  // Spring forward, Sun Mar 14 2027.
  const spring: VoteWindow = { number: 1, label: "Night 9", opensAt: "2027-03-12T19:00:00Z", closesAt: "2027-03-15T18:00:00Z" };
  assert.equal(slotOn("2027-03-13", spring)!.from, at("2027-03-13T17:00:00Z"), "Sat 10 AM MST");
  assert.equal(slotOn("2027-03-14", spring)!.from, at("2027-03-14T16:00:00Z"), "Sun 10 AM MDT");
});

test("two nights open: the one closing soonest, with its tab in the link", () => {
  const night2: VoteWindow = {
    number: 2,
    label: "Night 2",
    opensAt: "2026-11-08T19:00:00Z",
    closesAt: "2026-11-11T19:00:00Z",
  };
  const sat = due("2026-11-07T17:30:00Z", [NIGHT_1, night2]);
  assert.equal(sat!.link, S2_VOTE_URL, "Saturday: only Night 1 is open");
  const mon = due("2026-11-09T17:30:00Z", [NIGHT_1, night2]);
  assert.equal(mon!.window.label, "Night 1");
  assert.equal(mon!.link, "https://opendecks.taverndenver.com/?night=1#vote");
  // After Night 1's last hour starts, the same day goes on for Night 2.
  const later = due("2026-11-09T20:00:00Z", [NIGHT_1, night2]);
  assert.equal(later!.window.label, "Night 2");
  assert.equal(later!.day, "2026-11-09");
});

test("coming up: one per day, from when it starts", () => {
  const fri = upcomingReminders([NIGHT_1], at("2026-11-06T18:00:00Z"));
  assert.deepEqual(
    fri.map((r) => [r.day, new Date(r.at).toISOString(), r.due]),
    [
      ["2026-11-06", "2026-11-06T19:05:00.000Z", false],
      ["2026-11-07", "2026-11-07T17:00:00.000Z", false],
      ["2026-11-08", "2026-11-08T17:00:00.000Z", false],
      ["2026-11-09", "2026-11-09T17:00:00.000Z", false],
    ],
  );
  const sat = upcomingReminders([NIGHT_1], at("2026-11-07T17:30:00Z"));
  assert.deepEqual(sat.map((r) => [r.day, r.due]), [["2026-11-07", true], ["2026-11-08", false], ["2026-11-09", false]]);
  const done = upcomingReminders([NIGHT_1], at("2026-11-07T17:30:00Z"), { doneToday: true });
  assert.equal(done[0]!.day, "2026-11-08");
  assert.deepEqual(upcomingReminders([NIGHT_1], at("2026-11-09T19:30:00Z")), []);
  assert.deepEqual(upcomingReminders([], at("2026-11-07T17:30:00Z")), []);
});

test("windows: draw nights only, numbered like the front page's tabs", () => {
  const night = (n: number, judged: boolean, ids: string[], w: VoteWindow | null): Night =>
    ({
      key: `n${n}`,
      eventId: `e${n}`,
      number: n,
      label: `Night ${n}`,
      typeLabel: null,
      date: "2026-11-04",
      dateLabel: "",
      opensAt: w?.opensAt ?? null,
      closesAt: w?.closesAt ?? null,
      state: "voting",
      djs: ids.map((id) => ({ id })),
      ranks: new Map(),
      ranked: false,
      judged,
      results: new Map(),
      resultsPublished: false,
    }) as Night;
  const nights = [
    night(1, false, ["gone"], NIGHT_1), // nobody left on it: no tab on the front page
    night(2, false, ["a"], { ...NIGHT_1, number: 2 }),
    night(3, true, ["out"], null), // judged: no voting
  ];
  const people = [
    { id: "gone", status: "withdrawn" },
    { id: "a", status: "active" },
    { id: "out", status: "eliminated" },
  ];
  assert.deepEqual(
    voteWindowsFrom(nights, people).map((w) => [w.number, w.label]),
    [[1, "Night 2"]],
  );
  assert.deepEqual(
    voteWindowsFrom(nights, null).map((w) => w.number),
    [1, 2],
  );
});

// ------------------------------------------------------------------ who

test("plan: not twice in a day, and not someone who already voted", () => {
  const voters = [
    { id: "a", email_encrypted: "x" },
    { id: "b", email_encrypted: "x" },
    { id: "c", email_encrypted: "x" },
    { id: "a", email_encrypted: "x" },
  ];
  const plan = planReminders(voters, new Set(["c"]), new Set(["b"]), new Set(["a", "b", "c"]));
  assert.deepEqual(plan.send.map((v) => v.id), ["a"]);
  assert.deepEqual(plan.skipVoted.map((v) => v.id), ["b"]);
});

test("plan: only people who voted in this voting window", () => {
  const voters = [
    { id: "a", email_encrypted: "x" }, // voted this window
    { id: "z", email_encrypted: "x" }, // opted in but never voted this window
  ];
  const plan = planReminders(voters, new Set(), new Set(), new Set(["a"]));
  assert.deepEqual(plan.send.map((v) => v.id), ["a"]);
  assert.deepEqual(plan.skipVoted, []);
});

// ------------------------------------------------------------------ the sweep, against an in-memory database

type Row = Record<string, unknown>;

/**
 * Just enough of supabase-js for the sweep: select with eq / not-is-null /
 * in / gte / order / range, upsert with ignoreDuplicates on a unique key,
 * and update. Each call is atomic, as each statement is in Postgres.
 */
function fakeDb(tables: Record<string, Row[]>) {
  const unique: Record<string, string[]> = { voter_reminder_log: ["voter_id", "day"] };
  const sameKey = (table: string, a: Row, b: Row) => (unique[table] ?? []).every((k) => a[k] === b[k]);
  class Q {
    private filters: ((r: Row) => boolean)[] = [];
    private op: "select" | "upsert" | "update" = "select";
    private rows: Row[] = [];
    private patch: Row = {};
    private ignore = false;
    private span: [number, number] | null = null;
    private table: string;
    constructor(table: string) {
      this.table = table;
    }
    select() {
      return this;
    }
    eq(c: string, v: unknown) {
      this.filters.push((r) => r[c] === v);
      return this;
    }
    not(c: string) {
      this.filters.push((r) => r[c] !== null && r[c] !== undefined);
      return this;
    }
    in(c: string, vs: unknown[]) {
      this.filters.push((r) => vs.includes(r[c]));
      return this;
    }
    gte(c: string, v: string) {
      this.filters.push((r) => String(r[c]) >= v);
      return this;
    }
    lte(c: string, v: string) {
      this.filters.push((r) => String(r[c]) <= v);
      return this;
    }
    order() {
      return this;
    }
    range(a: number, b: number) {
      this.span = [a, b];
      return this;
    }
    upsert(rows: Row | Row[], opts: { ignoreDuplicates?: boolean }) {
      this.op = "upsert";
      this.rows = Array.isArray(rows) ? rows : [rows];
      this.ignore = Boolean(opts.ignoreDuplicates);
      return this;
    }
    update(patch: Row) {
      this.op = "update";
      this.patch = patch;
      return this;
    }
    private run(): { data: Row[]; error: null } {
      const all = (tables[this.table] ??= []);
      if (this.op === "upsert") {
        const added: Row[] = [];
        for (const r of this.rows) {
          if (all.some((x) => sameKey(this.table, x, r))) {
            assert.ok(this.ignore, "upsert without ignoreDuplicates");
            continue;
          }
          const row = { created_at: new Date().toISOString(), ...r };
          all.push(row);
          added.push(row);
        }
        return { data: added, error: null };
      }
      const hit = all.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") {
        for (const r of hit) Object.assign(r, this.patch);
        return { data: hit, error: null };
      }
      return { data: this.span ? hit.slice(this.span[0], this.span[1] + 1) : hit, error: null };
    }
    then<A, B>(ok: (v: { data: Row[]; error: null }) => A, bad?: (e: unknown) => B) {
      return Promise.resolve().then(() => this.run()).then(ok, bad);
    }
  }
  return { from: (table: string) => new Q(table) } as unknown as Parameters<typeof runVoterReminders>[0];
}

const SAT_10_05 = at("2026-11-07T17:05:00Z");

function world(extra: Row[] = []) {
  const voter = (id: string, over: Row = {}): Row => ({
    id,
    email_encrypted: `enc:${id}@example.com`,
    marketing_opt_in: true,
    flagged: false,
    verified_at: "2026-11-01T00:00:00Z",
    ...over,
  });
  return {
    voters: [
      voter("a"),
      voter("b"), // voted today
      voter("c", { marketing_opt_in: false }),
      voter("d", { flagged: true }),
      voter("e", { verified_at: null }),
      voter("f", { email_encrypted: "garbage" }),
      voter("g"),
      voter("h"), // opted in, but voted only in an earlier night
      voter("i"), // opted in, never voted
    ],
    votes: [
      { voter_id: "b", vote_date: "2026-11-07", created_at: "2026-11-07T16:00:00.000Z" },
      { voter_id: "a", vote_date: "2026-11-06", created_at: "2026-11-06T22:00:00.000Z" }, // voted this window, not today
      { voter_id: "f", vote_date: "2026-11-06", created_at: "2026-11-06T23:00:00.000Z" },
      { voter_id: "g", vote_date: "2026-11-06", created_at: "2026-11-06T23:30:00.000Z" },
      { voter_id: "h", vote_date: "2026-10-30", created_at: "2026-10-30T22:00:00.000Z" }, // an earlier night
    ],
    voter_reminder_log: extra,
    site_copy: [] as Row[],
  };
}

function deps(sent: { to: string; subject: string; unsub: string; html: string; text: string }[], over: Partial<VoterReminderDeps> = {}): VoterReminderDeps {
  return {
    windows: async () => [NIGHT_1],
    decrypt: (enc) => {
      if (!enc.startsWith("enc:")) throw new Error("bad");
      return enc.slice(4);
    },
    unsubscribeUrl: (email) => `https://opendecks.taverndenver.com/unsubscribe?t=signed-${email}`,
    send: async (to, message, unsub) => {
      sent.push({ to, subject: message.subject, unsub, html: message.html, text: message.text });
      return { sent: true };
    },
    sleep: async () => undefined,
    ...over,
  };
}

test("sweep: only opted-in, verified, unflagged voters who voted this window and haven't voted today", async () => {
  const tables = world();
  const sent: Parameters<typeof deps>[0] = [];
  const out = await runVoterReminders(fakeDb(tables), SAT_10_05, deps(sent));
  assert.deepEqual(sent.map((s) => s.to).sort(), ["a@example.com", "g@example.com"]);
  assert.equal(out.sent, 2);
  assert.equal(out.skipped, 2);
  const log = Object.fromEntries(tables.voter_reminder_log.map((r) => [r.voter_id, [r.day, r.status, r.detail]]));
  assert.deepEqual(log.b, ["2026-11-07", "skipped", REMINDER_SKIP.voted]);
  assert.deepEqual(log.f, ["2026-11-07", "skipped", REMINDER_SKIP.noEmail]);
  assert.equal(log.a![1], "sent");
  assert.equal(log.c, undefined);
  assert.equal(log.d, undefined);
  assert.equal(log.e, undefined);
  assert.equal(log.h, undefined); // voted in an earlier night only: not emailed
  assert.equal(log.i, undefined); // never voted: not emailed
  // Each carries its own one-click unsubscribe.
  for (const s of sent) {
    assert.equal(s.unsub, `https://opendecks.taverndenver.com/unsubscribe?t=signed-${s.to}`);
    assert.ok(s.html.includes(s.unsub.replace(/&/g, "&amp;")));
    assert.ok(s.text.includes(`Unsubscribe: ${s.unsub}`));
  }
});

test("sweep: a second tick the same day sends nobody anything", async () => {
  const tables = world();
  const sent: Parameters<typeof deps>[0] = [];
  const db = fakeDb(tables);
  await runVoterReminders(db, SAT_10_05, deps(sent));
  const again = await runVoterReminders(db, SAT_10_05 + 3_600_000, deps(sent));
  assert.equal(sent.length, 2);
  assert.equal(again.sent, 0);
  assert.equal(again.waiting, 0);
  // The next day, they're back on (b too: their vote was Saturday's).
  await runVoterReminders(db, SAT_10_05 + 24 * 3_600_000, deps(sent));
  assert.deepEqual(sent.slice(2).map((s) => s.to).sort(), ["a@example.com", "b@example.com", "g@example.com"]);
});

test("sweep: two ticks at once still send each voter one", async () => {
  const tables = world();
  const sent: Parameters<typeof deps>[0] = [];
  const db = fakeDb(tables);
  await Promise.all([runVoterReminders(db, SAT_10_05, deps(sent)), runVoterReminders(db, SAT_10_05, deps(sent))]);
  assert.deepEqual(sent.map((s) => s.to).sort(), ["a@example.com", "g@example.com"]);
});

test("sweep: a row already claimed (sending, failed) is never sent again that day", async () => {
  const tables = world([
    { voter_id: "a", day: "2026-11-07", status: "sending", detail: null, created_at: "x" },
    { voter_id: "g", day: "2026-11-07", status: "failed", detail: "Didn't send: x", created_at: "x" },
  ]);
  const sent: Parameters<typeof deps>[0] = [];
  await runVoterReminders(fakeDb(tables), SAT_10_05, deps(sent));
  assert.deepEqual(sent, []);
});

test("sweep: a refused send is logged as failed", async () => {
  const tables = world();
  const out = await runVoterReminders(
    fakeDb(tables),
    SAT_10_05,
    deps([], { send: async () => ({ sent: false, error: "rate limited" }) }),
  );
  assert.equal(out.failed, 2);
  assert.ok(tables.voter_reminder_log.filter((r) => r.status === "failed").every((r) => r.detail === "Didn't send: rate limited"));
});

test("sweep: paused, switched off, or not the time: nothing", async () => {
  for (const [copy, iso] of [
    [{ key: "auto.all", value: "off" }, "2026-11-07T17:05:00Z"],
    [{ key: "auto.voter_reminder", value: "off" }, "2026-11-07T17:05:00Z"],
    [null, "2026-11-07T16:30:00Z"], // 9:30 AM
    [null, "2026-11-08T04:30:00Z"], // 9:30 PM
    [null, "2026-11-09T19:30:00Z"], // after the close
  ] as const) {
    const tables = world();
    if (copy) tables.site_copy.push(copy);
    const sent: Parameters<typeof deps>[0] = [];
    const out = await runVoterReminders(fakeDb(tables), at(iso), deps(sent));
    assert.deepEqual(sent, [], iso);
    assert.equal(tables.voter_reminder_log.length, 0, iso);
    if (copy?.key === "auto.all") assert.equal(out.paused, true);
    if (copy?.key === "auto.voter_reminder") assert.equal(out.off, true);
  }
});

test("sweep: out of time, or 9 PM reached, the rest wait for the next tick", async () => {
  const tables = world();
  const sent: Parameters<typeof deps>[0] = [];
  let t = 0;
  const out = await runVoterReminders(
    fakeDb(tables),
    SAT_10_05,
    deps(sent, { clock: () => (t += 100_000), budgetMs: 150_000 }),
  );
  assert.equal(sent.length, 1);
  assert.equal(out.deferred, 2, "one to send, one with an unreadable address");
  // The ones left over are handled at the next hour.
  const next = await runVoterReminders(fakeDb(tables), SAT_10_05 + 3_600_000, deps(sent));
  assert.equal(next.sent, 1);
  assert.equal(next.skipped, 1);
  assert.equal(sent.length, 2);
  assert.equal(new Set(sent.map((s) => s.to)).size, 2);

  // A long run that reaches 9 PM stops starting sends.
  const late = world();
  const lateSent: Parameters<typeof deps>[0] = [];
  const evening = at("2026-11-08T03:59:00Z"); // 8:59 PM Sat
  let c = evening;
  // Each look at the clock is 20 seconds on: one send at 8:59:40, then 9 PM.
  const lateOut = await runVoterReminders(fakeDb(late), evening, deps(lateSent, { clock: () => (c += 20_000) }));
  assert.equal(lateSent.length, 1);
  assert.equal(lateOut.deferred, 2);
});

test("settings: the voter reminder is on unless switched off", () => {
  assert.equal(parseAutoSettings({}).voterReminder, true);
  assert.equal(parseAutoSettings({ "auto.voter_reminder": "off" }).voterReminder, false);
  assert.equal(parseAutoSettings({ "auto.voter_reminder": "on" }).voterReminder, true);
});

// ------------------------------------------------------------------ the letter

const UNSUB = "https://opendecks.taverndenver.com/unsubscribe?t=abc";
const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}#]+/gu, " ").trim();

const letters = {
  saturday: voterReminderS2({ night: "Night 1", closesAt: NIGHT_1.closesAt, today: "2026-11-07", unsubscribeUrl: UNSUB }),
  monday: voterReminderS2({ night: "Night 1", closesAt: NIGHT_1.closesAt, today: "2026-11-09", unsubscribeUrl: UNSUB }),
  twoNights: reminderEmailFor(
    { day: "2026-11-09", window: NIGHT_1, link: "https://opendecks.taverndenver.com/?night=1#vote" },
    UNSUB,
  ),
};

for (const [name, email] of Object.entries(letters)) {
  test(`voter reminder ${name}: no line said twice, unsubscribe present, one button`, () => {
    const lines = email.text.split("\n").map(norm).filter(Boolean);
    assert.equal(new Set(lines).size, lines.length, `repeated line in ${name}:\n${email.text}`);
    const headline = norm(email.text.split("\n")[1]!);
    assert.equal(headline, "your vote is back");
    assert.ok(!lines.slice(2).join(" | ").includes(headline), `${name} repeats the headline`);
    assert.ok(email.html.includes(`href="${UNSUB}"`), "unsubscribe link in the HTML");
    assert.ok(email.html.includes(">Unsubscribe</a>"));
    assert.ok(email.text.includes(`Unsubscribe: ${UNSUB}`), "unsubscribe in the text part");
    assert.equal((email.html.match(/border-radius:999px/g) ?? []).length, 1);
    assert.ok(email.text.startsWith("OPEN DECKS\nYour vote is back"));
    assert.ok(email.text.includes("Vote now: https://opendecks.taverndenver.com/"));
    assert.equal(email.html.split("2301 Blake St").length - 1, 1);
    assert.ok(email.subject.length <= 45, email.subject);
  });
}

test("voter reminder: says when the night closes, today on the last day", () => {
  assert.equal(letters.saturday.subject, "Your vote is back: Night 1 closes Monday");
  assert.ok(letters.saturday.text.includes("One vote a day. Night 1 voting closes Mon 12 PM."));
  assert.equal(letters.monday.subject, "Your vote is back: Night 1 closes today");
  assert.ok(letters.monday.text.includes("One vote a day. Night 1 voting closes today at 12 PM."));
  assert.ok(letters.saturday.html.includes(`href="${S2_VOTE_URL}"`));
  assert.ok(letters.twoNights.html.includes('href="https://opendecks.taverndenver.com/?night=1#vote"'));
});

test("the log in words: counts per day, never an address", () => {
  const rows = [
    { day: "2026-11-07", status: "sent", detail: "s", created_at: "2026-11-07T17:06:00Z" },
    { day: "2026-11-07", status: "sent", detail: "s", created_at: "2026-11-07T17:07:00Z" },
    { day: "2026-11-07", status: "skipped", detail: REMINDER_SKIP.voted, created_at: "2026-11-07T17:05:00Z" },
    { day: "2026-11-07", status: "failed", detail: "Didn't send: x@y.com bounced", created_at: "2026-11-07T17:08:00Z" },
    { day: "2026-11-06", status: "skipped", detail: REMINDER_SKIP.noEmail, created_at: "2026-11-06T19:06:00Z" },
  ];
  const days = summarizeReminderLog(rows);
  assert.deepEqual(days.map((d) => [d.day, d.sent, d.voted, d.otherSkipped, d.failed]), [
    ["2026-11-07", 2, 1, 0, 1],
    ["2026-11-06", 0, 0, 1, 0],
  ]);
  assert.equal(days[0]!.lastAt, "2026-11-07T17:08:00Z");
  const sat = daySentence(days[0]!);
  assert.equal(sat.line, "Sent the voter reminder to 2 people");
  assert.equal(
    sat.detail,
    "1 had already voted that day, so they didn't get one. 1 couldn't send (the email provider refused it).",
  );
  for (const d of days) {
    const w = daySentence(d);
    assert.ok(!`${w.line} ${w.detail}`.includes("@"));
  }
});
