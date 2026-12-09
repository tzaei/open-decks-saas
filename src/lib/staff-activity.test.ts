import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanViewPath,
  dayHeading,
  denverDay,
  describeActivity,
  deviceName,
  groupByDay,
  nightKindAt,
  pageLabel,
  pickRange,
} from "./staff-activity.ts";

test("admin paths read as the menu's names", () => {
  assert.equal(pageLabel("/admin"), "Home");
  assert.equal(pageLabel("/admin/season"), "Season setup");
  assert.equal(pageLabel("/admin/signups"), "Check-in & draw");
  assert.equal(pageLabel("/admin/events/"), "Calendar");
  assert.equal(pageLabel("/admin/billing"), "Membership & billing");
  assert.equal(pageLabel("/admin/billing/pay"), "Pay");
});

test("sub-pages read as their section unless they have a name", () => {
  assert.equal(pageLabel("/admin/email/scheduled/1234"), "Scheduled emails");
  assert.equal(pageLabel("/admin/email/write?draft=abc"), "Write an email");
  assert.equal(pageLabel("/admin/djs/some-dj"), "DJs");
});

test("tonight's pages follow the kind of night", () => {
  assert.equal(pageLabel("/admin/tonight"), "Run the night");
  assert.equal(pageLabel("/admin/tonight", "lottery"), "Run the night");
  assert.equal(pageLabel("/admin/tonight", "challenger"), "Run the battles");
  assert.equal(pageLabel("/admin/door", "challenger"), "Door tickets");
});

test("a season in the query is said, once", () => {
  assert.equal(pageLabel("/admin/votes?season=1"), "Votes (Season 1)");
  assert.equal(pageLabel("/admin/checkin?season=1"), "Who's here (Season 1)");
  assert.equal(pageLabel("/admin/scores?season=1"), "Scores (Season 1)");
});

test("unknown paths fall back to the path", () => {
  assert.equal(pageLabel("/admin/mystery"), "/admin/mystery");
  assert.equal(pageLabel("/somewhere"), "/somewhere");
  assert.equal(pageLabel("/admin/season#top"), "Season setup");
});

test("the night kind at a moment is tonight's or the next one", () => {
  const h = 3_600_000;
  const nights = [
    { startsMs: 100 * h, kind: "lottery" },
    { startsMs: 200 * h, kind: "challenger" },
  ];
  assert.equal(nightKindAt(95 * h, nights), "lottery");
  assert.equal(nightKindAt(108 * h, nights), "lottery"); // 8 h after it started: still tonight
  assert.equal(nightKindAt(111 * h, nights), "challenger");
  assert.equal(nightKindAt(300 * h, nights), null);
});

test("devices by name", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
  const win = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";
  assert.equal(deviceName(iphone), "iPhone");
  assert.equal(deviceName(android), "Android phone");
  assert.equal(deviceName(mac), "Mac");
  assert.equal(deviceName(win), "Windows PC");
  assert.equal(deviceName(null, "mobile"), "phone");
  assert.equal(deviceName(null, "unknown"), null);
});

test("timeline lines read as plain sentences", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
  const names = {
    dj: (id: string) => (id === "dj-1" ? "GRVF" : null),
    battle: (id: string) => (id === "b-3" ? 3 : null),
  };
  assert.equal(describeActivity({ action: "sign_in", detail: {}, user_agent: iphone, device: "mobile" }), "Signed in on iPhone");
  assert.equal(describeActivity({ action: "sign_in", detail: {} }), "Signed in");
  assert.equal(describeActivity({ action: "page.view", detail: { path: "/admin/season" } }), "Opened Season setup");
  assert.equal(
    describeActivity({ action: "page.view", detail: { path: "/admin/tonight" } }, { nightKind: "challenger" }),
    "Opened Run the battles",
  );
  assert.equal(
    describeActivity({ action: "challenger.result", detail: { battle_id: "b-3", judge_scores: { a: [9] } } }, names),
    "Saved scores for Battle 3",
  );
  assert.equal(
    describeActivity({ action: "challenger.result", detail: { battle_id: "b-3", winner: "dj-1" } }, names),
    "Picked GRVF as the winner of Battle 3",
  );
  assert.equal(
    describeActivity({ action: "door.ticket", detail: { dj_id: "dj-1", delta: 1, tickets: 4 } }, names),
    "Added 1 door ticket for GRVF",
  );
  assert.equal(
    describeActivity({ action: "door.ticket", detail: { dj_id: "dj-1", delta: -2 } }, names),
    "Took back 2 door tickets from GRVF",
  );
  assert.equal(describeActivity({ action: "night.checkin", detail: { dj_id: "nobody", state: "here" } }, names), "Marked a DJ here");
  assert.equal(describeActivity({ action: "signup.draw", detail: { stage_name: "DJ Kay" } }), "Drew DJ Kay from the hat");
  assert.equal(describeActivity({ action: "email.send", detail: { subject: "Tonight", sent: 40 } }), "Sent the email “Tonight”");
  assert.equal(describeActivity({ action: "settings.update", detail: { voting_open: false } }), "Closed voting");
  assert.equal(describeActivity({ action: "something.new", detail: null }), "something.new");
});

test("view paths are cleaned before they are logged", () => {
  assert.equal(cleanViewPath("/admin/season?x=1#part"), "/admin/season?x=1");
  assert.equal(cleanViewPath("/admin"), "/admin");
  assert.equal(cleanViewPath("/admin/sign-in"), null);
  assert.equal(cleanViewPath("/admin/sign-in?next=/admin"), null);
  assert.equal(cleanViewPath("/administrator"), null);
  assert.equal(cleanViewPath("/djs"), null);
  assert.equal(cleanViewPath(42), null);
  assert.equal(cleanViewPath("/admin/a\nb"), null);
  assert.equal(cleanViewPath(`/admin/${"x".repeat(500)}`)!.length, 300);
});

test("days are Denver days, newest first", () => {
  // 2026-11-30 03:00 UTC is still Nov 29 in Denver (UTC-7).
  assert.equal(denverDay("2026-11-30T03:00:00Z"), "2026-11-29");
  const now = Date.parse("2026-11-30T20:00:00Z");
  assert.equal(dayHeading("2026-11-30", now), "Today");
  assert.equal(dayHeading("2026-11-29", now), "Yesterday");
  assert.equal(dayHeading("2026-11-27", now), "Friday, Nov 27");
  const groups = groupByDay([
    { created_at: "2026-11-30T18:00:00Z" },
    { created_at: "2026-11-30T08:00:00Z" },
    { created_at: "2026-11-30T03:00:00Z" },
  ]);
  assert.deepEqual(groups.map((g) => [g.day, g.rows.length]), [["2026-11-30", 2], ["2026-11-29", 1]]);
});

test("ranges default to a week", () => {
  assert.equal(pickRange("24h"), "24h");
  assert.equal(pickRange("30d"), "30d");
  assert.equal(pickRange("forever"), "7d");
  assert.equal(pickRange(undefined), "7d");
});
