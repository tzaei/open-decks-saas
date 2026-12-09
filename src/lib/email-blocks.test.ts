import assert from "node:assert/strict";
import { test } from "node:test";

import {
  blocksToText,
  inline,
  plain,
  parseBody,
  renderBlocks,
} from "./email-blocks.ts";

/**
 * The shorthand is written by staff in a plain textarea at eleven at night, so
 * the thing that must never happen is a line coming out as something other
 * than what it looked like. These pin the two halves of that: what each mark
 * means, and that anything unmarked is left exactly as it was.
 */

test("plain paragraphs are still plain paragraphs", () => {
  const blocks = parseBody("First thing.\n\nSecond thing.");
  assert.deepEqual(blocks, [
    { kind: "para", text: "First thing." },
    { kind: "para", text: "Second thing." },
  ]);
});

test("a single line break inside a paragraph survives as a break", () => {
  const html = renderBlocks(parseBody("Doors at 8.\nNames at 9."));
  assert.match(html, /Doors at 8\.<br\/>Names at 9\./);
});

test("# is a statement and ## is a label", () => {
  assert.deepEqual(parseBody("# Big line\n\n## Week 3"), [
    { kind: "statement", text: "Big line" },
    { kind: "heading", text: "Week 3" },
  ]);
});

test("consecutive fact rows share one card", () => {
  const blocks = parseBody(
    "- Voting opens: Friday, 9:00 AM\n- Voting closes: Monday, 9:00 AM",
  );
  assert.deepEqual(blocks, [
    {
      kind: "facts",
      rows: [
        { label: "Voting opens", value: "Friday, 9:00 AM" },
        { label: "Voting closes", value: "Monday, 9:00 AM" },
      ],
    },
  ]);
  // One table, not two.
  assert.equal(renderBlocks(blocks).match(/<table/g)?.length, 1);
});

test("prose above fact rows stays one paragraph", () => {
  assert.deepEqual(parseBody("Here is the week.\n- When: Friday"), [
    { kind: "para", text: "Here is the week." },
    { kind: "facts", rows: [{ label: "When", value: "Friday" }] },
  ]);
});

test("a bare dash is a bullet, not a broken fact row", () => {
  // No colon, so it cannot be a label/value pair and must not be silently
  // eaten — it is prose, and prose is what it stays.
  assert.deepEqual(parseBody("- just a dash"), [
    { kind: "para", text: "- just a dash" },
  ]);
});

test("three dashes are a break", () => {
  assert.deepEqual(parseBody("One.\n\n---\n\nTwo."), [
    { kind: "para", text: "One." },
    { kind: "mark" },
    { kind: "para", text: "Two." },
  ]);
});

test("markup in the body is escaped before the markers are read", () => {
  const html = inline('<script>alert("x")</script> and **bold**');
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<strong style="color:#ff3eb5">bold<\/strong>/);
});

test("a fact label cannot smuggle markup in either", () => {
  const html = renderBlocks(parseBody('- <b>x</b>: <i>y</i>'));
  assert.doesNotMatch(html, /<b>|<i>/);
});

test("the plain-text part says the same things as the HTML", () => {
  const blocks = parseBody(
    "## Week 3\n\n# Two nights\n\n- Opens: Friday\n\nBring **people**.",
  );
  assert.deepEqual(blocksToText(blocks), [
    "WEEK 3",
    "",
    "TWO NIGHTS",
    "",
    "OPENS: Friday",
    "",
    "Bring people.",
  ]);
});

test("every block renders centered", () => {
  const html = renderBlocks(
    parseBody("A line.\n\n# Big\n\n## Label\n\n- When: Friday\n\n---"),
  );
  // The whole point of the redesign: nothing is left-aligned.
  const cells = html.match(/<td[^>]*>/g) ?? [];
  const bodyCells = cells.filter((c) => c.includes("text-align"));
  assert.ok(bodyCells.length > 0);
  for (const cell of bodyCells) assert.match(cell, /text-align:center/);
});

test("a linked phrase becomes a link, and only over https", () => {
  const ok = inline("See [the board](https://opendecks.taverndenver.com/djs) tonight.");
  assert.match(ok, /<a href="https:\/\/opendecks\.taverndenver\.com\/djs"[^>]*>the board<\/a>/);

  // Anything else stays as the characters somebody typed.
  for (const bad of [
    "[x](javascript:alert(1))",
    "[x](http://insecure.example.com)",
    "[x](data:text/html,hi)",
  ]) {
    assert.ok(!/<a /.test(inline(bad)), bad);
  }
});

test("a phone number can be a tap-to-call link, and nothing else can ride in it", () => {
  const ok = inline("Call [303-555-0100](tel:+13035550100) today.");
  assert.match(ok, /<a href="tel:\+13035550100"[^>]*>303-555-0100<\/a>/);
  assert.equal(plain("Call [303-555-0100](tel:+13035550100)."), "Call 303-555-0100.");
  assert.match(inline("Text [303-555-0100](sms:+13035550100)."), /<a href="sms:\+13035550100"[^>]*>303-555-0100<\/a>/);
  assert.equal(plain("Text [303-555-0100](sms:+13035550100)."), "Text 303-555-0100.");
  for (const bad of ["[x](tel:123)", "[x](tel:+1303abc0100)", '[x](tel:+13035550100" onclick="y)']) {
    assert.ok(!/<a /.test(inline(bad)), bad);
  }
});

test("a link cannot smuggle markup out of the label", () => {
  const html = inline('[<img src=x onerror=y>](https://example.com)');
  assert.ok(!/<img/.test(html));
  assert.match(html, /&lt;img/);
});

test("! opens a red alert box; the rest of the paragraph is its text", () => {
  const blocks = parseBody("Hello.\n\n! Decision needed\nHow should the **Quarter Finals** run?\n\nBye.");
  assert.deepEqual(blocks[1], { kind: "alert", title: "Decision needed", text: "How should the **Quarter Finals** run?" });
  assert.equal(blocks.length, 3);
  assert.match(renderBlocks(blocks), /Decision needed[\s\S]*Quarter Finals/);
  assert.ok(blocksToText(blocks).includes("!! DECISION NEEDED !!"));
});
