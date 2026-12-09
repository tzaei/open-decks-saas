import { test } from "node:test";
import assert from "node:assert/strict";

import { isDisposableEmail, isScriptAgent, MAX_PER_HOUR, signupBlocked } from "./signup-guard.ts";

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1";
const OK = { lastHour: 0 };

test("real entries go through", () => {
  for (const email of ["dj@gmail.com", "someone@icloud.com", "me@pm.me", "x@djstealthmusic.com", "a@mail.uc.edu"]) {
    assert.equal(signupBlocked({ email, agent: PHONE }, OK), null, email);
  }
  // A busy show night: dozens of entries in the hour, all on the venue's wifi.
  assert.equal(signupBlocked({ email: "dj@gmail.com", agent: PHONE }, { lastHour: 80 }), null);
});

test("the November probe is turned away", () => {
  assert.ok(isDisposableEmail("canary4563@euploading.com"));
  assert.ok(isDisposableEmail("probe-nonexist-4454@example.invalid"));
  assert.ok(isScriptAgent("curl/8.18.0"));
  assert.ok(isScriptAgent("python-requests/2.32.5"));
  assert.ok(isScriptAgent(""));
  assert.ok(!isScriptAgent(PHONE));
  assert.ok(signupBlocked({ email: "c@euploading.com", agent: PHONE }, OK));
  assert.ok(signupBlocked({ email: "dj@gmail.com", agent: "python-requests/2.32.5" }, OK));
});

test("only a real flood is refused", () => {
  assert.equal(signupBlocked({ email: "dj@gmail.com", agent: PHONE }, { lastHour: MAX_PER_HOUR - 1 }), null);
  assert.ok(signupBlocked({ email: "dj@gmail.com", agent: PHONE }, { lastHour: MAX_PER_HOUR }));
});

test("probe names are refused; real DJ names aren't", async () => {
  const { looksLikeProbe } = await import("./signup-guard.ts");
  for (const n of ["Canary 7016 HdrProbe", "Canary Tester", "NameTest5597", "Canary4855 bad-id", "canary c1"]) assert.ok(looksLikeProbe(n), n);
  for (const n of ["GREENCVRD", "Testarossa", "Probes", "DJ Canaries", "MOTHRĀ", "Disco knapz", "JBAN$", "Criminal Lawyer"]) assert.ok(!looksLikeProbe(n), n);
  assert.ok(signupBlocked({ email: "a@proton.me", agent: PHONE, names: ["Canary 7016 HdrProbe", "Canary Tester"] }, OK));
});
