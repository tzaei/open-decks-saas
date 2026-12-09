import assert from "node:assert/strict";
import test from "node:test";

import { canonicalSocial } from "./socials.ts";

test("the run-together case is repaired", () => {
  // Exactly what was stored for Evasive: no slash, so the handle became part
  // of the hostname and the link resolved to nothing.
  assert.equal(
    canonicalSocial("instagram", "https://instagram.comevasive303/"),
    "https://instagram.com/evasive303",
  );
  assert.equal(
    canonicalSocial("soundcloud", "https://soundcloud.comevasive/"),
    "https://soundcloud.com/evasive",
  );
});

test("bare handles, @handles and domain-prefixed handles all work", () => {
  assert.equal(canonicalSocial("instagram", "evasive303"), "https://instagram.com/evasive303");
  assert.equal(canonicalSocial("instagram", "@evasive303"), "https://instagram.com/evasive303");
  assert.equal(canonicalSocial("instagram", "instagram.com/evasive303"), "https://instagram.com/evasive303");
  assert.equal(canonicalSocial("instagram", "  INSTAGRAM.COM/evasive303/  "), "https://instagram.com/evasive303");
});

test("platforms that need an @ in the path get one", () => {
  assert.equal(canonicalSocial("tiktok", "brose.mp3"), "https://tiktok.com/@brose.mp3");
  // The stored value that was missing it.
  assert.equal(canonicalSocial("tiktok", "https://tiktok.com/brose.mp3"), "https://tiktok.com/@brose.mp3");
  assert.equal(canonicalSocial("youtube", "lilynovamusic"), "https://youtube.com/@lilynovamusic");
});

test("a link the platform actually issued is left alone", () => {
  // Share shorteners must survive — rewriting these breaks them.
  const short = "https://on.soundcloud.com/XjUM9uNePA7p9jh12S";
  assert.equal(canonicalSocial("soundcloud", short), short);

  const deep = "https://youtube.com/channel/UC9YO3tMY60K0_Dzlu3QA8XQ?si=PlZlAyjw5PDOviue";
  assert.equal(canonicalSocial("youtube", deep), deep);

  const spotify = "https://open.spotify.com/artist/5fw8NXLxq2bANu8UxUZ0qa";
  assert.equal(canonicalSocial("spotify", spotify), spotify);

  const withQuery = "https://www.instagram.com/noyes_ofc?igsh=MTlodTU2aXlwa3hrMg==";
  assert.equal(canonicalSocial("instagram", withQuery), withQuery);
});

test("an @ handle is not double-prefixed", () => {
  assert.equal(canonicalSocial("tiktok", "@lilymoneyholm"), "https://tiktok.com/@lilymoneyholm");
  assert.equal(canonicalSocial("tiktok", "https://tiktok.com/@lilymoneyholm"), "https://tiktok.com/@lilymoneyholm");
});

test("nothing usable returns null rather than a broken link", () => {
  assert.equal(canonicalSocial("instagram", ""), null);
  assert.equal(canonicalSocial("instagram", "   "), null);
  assert.equal(canonicalSocial("instagram", "my page"), null);
});
