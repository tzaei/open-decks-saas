import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

import { createSupabaseAdminClient } from "./supabase/server";
import { formatNight } from "./dates";
import { CURRENT_SEASON } from "./signup-terms";
import { getCopy } from "./copy";
import { seasonStart } from "./audiences";
import { loadSeasonNights } from "./nights-data";
import type { Audience } from "./audiences";

/**
 * The writer.
 *
 * The point of this is not "an AI that writes emails" — anything can do that,
 * and it would produce the same bland competition announcement any other site
 * could have sent. The point is that it knows *this* competition: which night
 * is next, who is still in the hat, who is on the board, what the prize
 * actually is, and what the site already says in its own voice.
 *
 * So the briefing below is assembled from the database at draft time rather
 * than written into a constant. A hardcoded "the final is in November" is
 * wrong the moment a night moves, and a staff member would have no way to know
 * the email was lying. Everything the model is told here is something the site
 * itself would show a visitor today.
 */

const Draft = z.object({
  subject: z
    .string()
    .describe("Email subject line. Under 60 characters so phones don't truncate it."),
  preheader: z
    .string()
    .describe(
      "One short line shown after the subject in an inbox list. Adds to the subject rather than repeating it.",
    ),
  paragraphs: z
    .array(z.string())
    .describe(
      "Body paragraphs, plain text, no HTML. Starts with a \"# \" headline. May use \"## \" labels, one paragraph of \"- Label: value\" fact rows (one per line), \"---\", and **bold**. Two to seven paragraphs.",
    ),
  cta_label: z
    .string()
    .describe("Text for the button, 2-4 words. Empty string for no button."),
  cta_url: z
    .string()
    .describe("Absolute URL the button points to. Empty string for no button."),
});

export type CampaignDraft = z.infer<typeof Draft>;

/**
 * The writer said no to this request (a safety refusal, or nothing usable
 * came back). Its message is written for staff and is safe to show as is;
 * any other error out of `draftCampaign` is a fault (a bad key, the API
 * being down) and is not.
 */
export class WriterDeclined extends Error {}

export function isAiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** Everything true about the competition right now, in the model's words. */
async function briefing(): Promise<string> {
  const supabase = createSupabaseAdminClient();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  // The site's own words for this season — entering, the draw, how votes
  // seed the knockouts, the prize. Read from the copy table rather than
  // restated here, because these are the same sentences the rules page shows
  // and staff can edit them in the panel. Without this the model has to guess
  // the specifics and will sometimes guess right, which is worse than
  // guessing wrong: a plausible invented detail is the kind that gets sent.
  const copy = await getCopy();
  const plain = (key: string) => copy(key).replace(/\*/g, "").trim();
  const voteHours = Number(copy("s2.vote_hours")) || 72;

  const [{ data: events }, since, season] = await Promise.all([
    supabase.from("events").select("label, tagline, starts_at, kind, status").order("starts_at"),
    seasonStart(),
    loadSeasonNights(CURRENT_SEASON, nowMs, { client: supabase, typeNames: null }).catch(() => ({ nights: [] })),
  ]);

  const upcoming = (events ?? []).filter((e) => e.starts_at >= now);
  const sinceIso = since ?? now;
  const pastThisSeason = (events ?? []).filter((e) => e.starts_at < now && e.starts_at >= sinceIso);
  const night = (e: { starts_at: string; label: string; tagline: string | null; kind: string }) =>
    `${formatNight(e.starts_at)}, ${e.label}${e.tagline ? ` (${e.tagline})` : ""}`;

  const nightLines = season.nights.flatMap((n) => {
    const head = n.judged
      ? `- ${n.label} (${n.dateLabel}): judges only${n.resultsPublished ? ", results are out" : ""}.`
      : `- ${n.label} (${n.dateLabel}): ${
          n.state === "voting"
            ? `voting is OPEN now${n.closesAt ? `, closes ${formatNight(n.closesAt)}` : ""}`
            : n.state === "upcoming"
              ? `voting opens ${n.opensAt ? formatNight(n.opensAt) : "the Friday after, at noon"}`
              : "voting is closed"
        }.`;
    const names = n.djs.map((d) => d.stage_name).filter(Boolean);
    const djs =
      n.state === "closed" && n.ranked && !n.judged
        ? `  Final places: ${n.djs.map((d) => `${n.ranks.get(d.id) ?? "?"}. ${d.stage_name}`).join(", ")}`
        : `  DJs (${names.length}): ${names.join(", ") || "none yet"}`;
    return [head, djs];
  });

  return [
    `TODAY: ${formatNight(now)}`,
    ``,
    `WHAT OPEN DECKS IS`,
    `A DJ competition at The Warehouse at the Tavern in Denver. This is ${plain("s2.hero_season") || "Season 2"}.`,
    `${plain("s2.hero_when")}.`,
    `Prize: ${plain("s2.hero_prize")}, ${plain("s2.hero_prize_terms")}.`,
    `Voting on a draw night opens the Friday at noon after it and runs ${voteHours} hours.`,
    `One vote per person per day. Places are shown while voting is open; vote counts are not.`,
    ``,
    `THE RULES, IN THE SITE'S OWN WORDS. Anything about entering, the draw, voting,`,
    `seeding or the prize must match these.`,
    plain("s2.rules_enter"),
    ``,
    plain("s2.rules_draw"),
    ``,
    plain("s2.rules_competition"),
    ``,
    plain("s2.rules_prize"),
    ``,
    `THIS SEASON'S NIGHTS SO FAR`,
    ...(nightLines.length ? nightLines : ["- None yet."]),
    `Nights already run this season: ${pastThisSeason.length}.`,
    ``,
    `NIGHTS ON THE CALENDAR STILL TO COME`,
    ...(upcoming.length ? upcoming.slice(0, 8).map((e) => `- ${night(e)}`) : ["- None scheduled."]),
    ``,
    `LINKS you may use, never invent any others:`,
    `- Home, the board and voting: https://opendecks.taverndenver.com`,
    `- Sign up: https://opendecks.taverndenver.com/signup`,
    `- The line-up: https://opendecks.taverndenver.com/djs`,
    `- Nights & schedule: https://opendecks.taverndenver.com/shows`,
    `- Rules: https://opendecks.taverndenver.com/rules`,
    `- Knockouts (one battle each, then the Quarter Finals and Semi Finals, then The Final Remix): https://opendecks.taverndenver.com/knockouts`,
  ].join("\n");
}

const VOICE = `
You write for OPEN DECKS. The voice is plain, direct, and a bit blunt, a promoter
talking to DJs, not a brand talking to users. Short sentences. No exclamation marks,
no emoji, no hype words ("amazing", "incredible", "epic", "don't miss out"), no
corporate filler ("we're excited to announce", "we hope this finds you well").

Be concrete. A date, a time, a number, a thing to do. If you can't say something
specific, cut the sentence. The staff member's own details (a date, a time, a
place, a name, a price) are true: use them exactly as given. Otherwise never
invent a fact that isn't in the briefing - no made-up dates, prize amounts,
names, or links. If the request needs a fact you weren't given, write around it
rather than guessing. Staff often type in a rush: fix their spelling and
grammar, put their notes in a sensible order, and write the email they meant.

Keep it short: this is an email someone reads on a phone while doing something else.
Lead with the thing that matters to them. Close with the one action you want.

You may wrap words in **double asterisks** to bold them, the email renders
these in the competition's pink. Use it for the one or two things that matter
most in the whole email (a date, a deadline, a rule), never for whole sentences.

LAYOUT. The email is built from the paragraphs you return. A paragraph can also
be one of these, and they make an email look finished, so use them:
- "# Words" on its own: a big headline at the top. Start every email with one,
  three to six words, and don't repeat the subject word for word.
- "## Word" on its own: a small label above what follows ("When", "What to bring").
- Fact rows: when the details are things like a date, time, place or price, put
  them together in ONE paragraph, one per line, each "- Label: value"
  (for example "- When: Wed, Nov 18, doors 8 PM" then a new line with
  "- Where: The Warehouse at the Tavern"). Labels are one or two words.
- "---" on its own: a dividing line, at most once.
Never say the same thing twice: not in the headline and the first line, not in
a fact row and a sentence.`.trim();

/**
 * Turns a staff member's instruction into a draft.
 *
 * Structured output rather than free text: the composer needs a subject and a
 * body as separate fields, and parsing them back out of prose is the kind of
 * thing that works until the model puts a colon somewhere unexpected.
 */
export async function draftCampaign({
  instruction,
  audience,
  recipientCount,
  previous,
}: {
  instruction: string;
  audience: Audience;
  recipientCount: number;
  /** The current draft, when the staff member is asking for a revision. */
  previous?: { subject: string; body: string };
}): Promise<CampaignDraft> {
  const client = new Anthropic();

  const context = await briefing();

  const task = [
    `AUDIENCE: ${audience.label}, ${audience.hint}`,
    `This will go to ${recipientCount} ${recipientCount === 1 ? "person" : "people"}.`,
    audience.marketing
      ? `This is a promotional message. An unsubscribe link is added automatically, do not write one into the body.`
      : `These people entered the competition themselves, so you can write to them as competitors rather than as a mailing list.`,
    ``,
    previous
      ? [
          `You already wrote this draft:`,
          `Subject: ${previous.subject}`,
          previous.body,
          ``,
          `Revise it as follows.`,
        ].join("\n")
      : `Write the email.`,
    ``,
    `WHAT THEY ASKED FOR:`,
    instruction,
  ].join("\n");

  const response = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: {
      effort: "medium",
      format: zodOutputFormat(Draft),
    },
    system: `${VOICE}\n\n---\n\nEVERYTHING TRUE ABOUT THE COMPETITION RIGHT NOW:\n\n${context}`,
    messages: [{ role: "user", content: task }],
  });

  // Safety classifiers can decline; the parsed output is absent when they do.
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new WriterDeclined(
      "The writer wouldn't write that one. Try saying it a different way, or write it yourself in the boxes below.",
    );
  }

  const draft = response.parsed_output;

  // The instruction not to invent links is necessary but not sufficient — asked
  // for a button without being told where it should go, the model will happily
  // produce a confident, well-formed URL on a domain that isn't ours. That is
  // the one hallucination with a real cost here: a competitor clicks a dead
  // link in a message that came from us. So the button is dropped unless it
  // points at our own site, and staff can type one in by hand.
  if (draft.cta_url && !isOurUrl(draft.cta_url)) {
    console.warn(`campaign writer invented a link, dropped: ${draft.cta_url}`);
    draft.cta_url = "";
    draft.cta_label = "";
  }

  return draft;
}

function isOurUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" && url.hostname === "opendecks.taverndenver.com"
    );
  } catch {
    return false;
  }
}
