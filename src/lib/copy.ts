import "server-only";

import { createSupabaseAdminClient } from "./supabase/server";
import { isSupabaseConfigured } from "./data";
import {
  SEASON2_NIGHT_TYPES,
  nightTypeCopyKey,
  nightTypeNamesFrom,
  type NightTypeNames,
} from "./night-types";

/**
 * Editable page copy.
 *
 * Every word on the front page is a key with a default written here. Staff can
 * override any of them from the admin panel; the defaults stay as the fallback,
 * so a missing or blank row renders the original sentence rather than an empty
 * gap. That also means new copy can ship in code and simply appear, without a
 * migration or a seeding step.
 *
 * Deliberately text only. No classes, no colors, no layout — the design is not
 * editable, and nothing here is rendered as HTML, so a stray angle bracket in
 * the panel can't become markup on the page.
 */

export type CopyField = {
  key: string;
  /** What an admin sees as the field name. */
  label: string;
  /** Which panel section it appears under. */
  group: string;
  value: string;
  /** Render a textarea rather than a single line. */
  multiline?: boolean;
  /** Shown under the field when the wording carries a rule with it. */
  hint?: string;
  /**
   * Set on values that aren't wording: they live in the same store (so code
   * reading them keeps working) but are edited on another admin page, named
   * here, and left out of Content.
   */
  editedOn?: string;
};

export const COPY_FIELDS: CopyField[] = [
  // ---------------------------------------------------------------- hero
  {
    key: "hero.strip",
    label: "Location strip",
    group: "Hero",
    value: "Denver · Season one",
    hint: "The competition year is added automatically.",
  },
  {
    key: "hero.title",
    label: "Event name",
    group: "Hero",
    value: "Open Decks",
  },
  {
    key: "hero.subtitle",
    label: "The prize line",
    group: "Hero",
    value: "Best DJ in Denver",
  },
  {
    key: "hero.prize_label",
    label: "Prize label",
    group: "Hero",
    value: "Grand prize",
  },
  { key: "hero.prize", label: "Prize amount", group: "Hero", value: "$12,000" },
  {
    key: "hero.prize_terms",
    label: "Payout terms",
    group: "Hero",
    value: "$1,000 a month, as a paid gig.",
    hint: "Always shown directly under the amount, the honest version of the offer. Nothing is paid up front.",
  },
  {
    key: "hero.prize_total",
    label: "Total prizes line",
    group: "Hero",
    value: "Over $20,000 in total prizes.",
    hint: "The whole pot across the season, with the grand prize inside it. Never word this as 'on top of' or 'in addition to' the grand prize: the two figures overlap, and adding them overstates the pool by twelve thousand dollars.",
  },
  { key: "hero.cta_vote", label: "Main button", group: "Hero", value: "Vote today" },
  {
    key: "hero.cta_rules",
    label: "Second button",
    group: "Hero",
    value: "How it works",
  },
  {
    key: "hero.cta_shows",
    label: "Third button",
    group: "Hero",
    value: "Calendar",
  },
  {
    key: "hero.next_up",
    label: "Next-show prefix",
    group: "Hero",
    value: "Next up",
    hint: "The night's name and time follow automatically.",
  },

  // ---------------------------------------------------------------- voting
  { key: "vote.eyebrow", label: "Small label", group: "Voting", value: "The order" },
  {
    key: "vote.title",
    label: "Heading",
    group: "Voting",
    value: "Vote once a day",
  },
  {
    key: "vote.rule1_title",
    label: "Rule 1, heading",
    group: "Voting",
    value: "One vote per person, per day",
  },
  {
    key: "vote.rule1_body",
    label: "Rule 1, text",
    group: "Voting",
    multiline: true,
    value:
      "Everyone gets a single vote each day, not one for the whole competition. Yesterday's vote doesn't use up today's.",
  },
  {
    key: "vote.rule2_title",
    label: "Rule 2, heading",
    group: "Voting",
    value: "The day flips at midnight, Denver time",
  },
  {
    key: "vote.rule2_body",
    label: "Rule 2, text",
    group: "Voting",
    multiline: true,
    value:
      "Your vote unlocks again at 12:00 AM Mountain, wherever you happen to be. The clock at the top of the page counts it down.\n\nOn OPEN DECKS weeks there is no voting during the shows themselves. Every night of the week plays first and voting opens on the Friday morning, so nobody collects votes while somebody else is still waiting to play.",
  },
  {
    key: "vote.rule3_title",
    label: "Rule 3, heading",
    group: "Voting",
    value: "Verify once, then it's one tap",
  },
  {
    key: "vote.rule3_body",
    label: "Rule 3, text",
    group: "Voting",
    multiline: true,
    value:
      "The first vote asks for an email and a six-digit code. After that you're set for the rest of the competition.",
  },
  {
    key: "vote.rule4_title",
    label: "Rule 4, heading",
    group: "Voting",
    value: "Each week gets 72 hours",
  },
  {
    key: "vote.rule4_body",
    label: "Rule 4, text",
    group: "Voting",
    multiline: true,
    value:
      "An OPEN DECKS week runs one or two nights. Voting for the week opens Friday at 9:00 AM and closes Monday at 9:00 AM, and everyone drawn that week shares the one window and the one board. Which night you played makes no difference, and neither does being drawn early.",
  },
  {
    key: "vote.rule5_title",
    label: "Rule 5, heading",
    group: "Voting",
    value: "After the OPEN DECKS weeks",
  },
  {
    key: "vote.rule5_body",
    label: "Rule 5, text",
    group: "Voting",
    multiline: true,
    value:
      "Once the Open Decks weeks are done the weekly windows end and voting runs continuously, with no clocks and no separate boards. From there the field narrows through challenger nights and knockout rounds, down to the five who play the final on October 14.",
  },
  {
    key: "vote.rank_note",
    label: "Standings note",
    group: "Voting",
    multiline: true,
    value:
      "Standings show position, not vote counts. Nobody who's behind ever looks unreachable, and one big night can move anyone.",
    hint: "Only shown while standings are set to rank-only.",
  },
  {
    key: "vote.transparency",
    label: "Transparency promise",
    group: "Voting",
    multiline: true,
    value:
      "At the end of the competition every final vote count is published in full, so the result can be checked, not just announced.",
    hint: "Shown while the competition is running. Hidden once standings are set to Final, because by then the counts are out.",
  },
  {
    key: "vote.final_note",
    label: "Final result note",
    group: "Voting",
    multiline: true,
    value:
      "Voting is closed. These are the final counts: every vote cast across the whole season, in the open.",
    hint: "Only shown once standings visibility is set to Final.",
  },
  {
    key: "vote.lineup_link",
    label: "Line-up button",
    group: "Voting",
    value: "See the entire line-up →",
  },

  // ---------------------------------------------------------------- how it works
  {
    key: "how.eyebrow",
    label: "Small label",
    group: "How it works",
    value: "How it works",
  },
  {
    key: "how.title",
    label: "Heading",
    group: "How it works",
    value: "Where the season stands",
  },
  {
    key: "how.step1_title",
    label: "Step 1, heading",
    group: "How it works",
    value: "What is done",
  },
  {
    key: "how.step1_body",
    label: "Step 1, text",
    group: "How it works",
    multiline: true,
    value:
      "Sign up ahead of the night, then come down. Names are drawn at random on each night of the week, and whoever is drawn plays for twenty minutes in any style they like.",
  },
  {
    key: "how.step2_title",
    label: "Step 2, heading",
    group: "How it works",
    value: "How a night is scored now",
  },
  {
    key: "how.step2_body",
    label: "Step 2, text",
    group: "How it works",
    multiline: true,
    value:
      "Every DJ on the board gets a profile here. Send your crowd to it. Voting runs daily, so the people who show up for you keep showing up.\n\nBonus: anyone who comes to The Warehouse and gives your name at the door earns you 2 extra votes on any night you're picked to play. Bring your people, it counts.",
  },
  {
    key: "how.step3_title",
    label: "Step 3, heading",
    group: "How it works",
    value: "What is left",
  },
  /*
   * Cards 1 and 2 are rows for the same reason card 3 is.
   *
   * They were two short paragraphs beside a card that had become a structured
   * list, so the row read as one finished panel and two unfinished ones. The
   * content was always a sequence — before, during, after — and saying so
   * costs nothing and fills the column.
   */
  {
    key: "how.s1_r1_label",
    label: "Before the night, label",
    group: "How it works",
    value: "Aug · done",
  },
  {
    key: "how.s1_r1_title",
    label: "Before the night, heading",
    group: "How it works",
    value: "The Open Decks nights",
  },
  {
    key: "how.s1_r1_body",
    label: "Before the night, text",
    group: "How it works",
    multiline: true,
    value:
      "Four weeks of names drawn in the room and sets voted on daily. Every count is published on the board, and they set the challenger seeding.",
  },
  {
    key: "how.s1_r2_label",
    label: "On the night, label",
    group: "How it works",
    value: "Sep 2 and Sep 9 · done",
  },
  {
    key: "how.s1_r2_title",
    label: "On the night, heading",
    group: "How it works",
    value: "The Challenger rounds",
  },
  {
    key: "how.s1_r2_body",
    label: "On the night, text",
    group: "How it works",
    multiline: true,
    value:
      "Every competitor played for the judges and the room. Those scores drew the knockout bracket.",
  },
  {
    key: "how.s1_r3_label",
    label: "If you're drawn, label",
    group: "How it works",
    value: "Sep 16 to Oct 14 · done",
  },
  {
    key: "how.s1_r3_title",
    label: "If you're drawn, heading",
    group: "How it works",
    value: "Five knockout nights",
  },
  {
    key: "how.s1_r3_body",
    label: "If you're drawn, text",
    group: "How it works",
    multiline: true,
    value:
      "Head to head matches over five Wednesdays, plus the judges' saves. Thirteen DJs are still in.",
  },
  {
    key: "how.s2_r1_label",
    label: "Your page, label",
    group: "How it works",
    value: "The judges",
  },
  {
    key: "how.s2_r1_title",
    label: "Your page, heading",
    group: "How it works",
    value: "One score out of 30",
  },
  {
    key: "how.s2_r1_body",
    label: "Your page, text",
    group: "How it works",
    multiline: true,
    value:
      "Each judge gives every DJ one score out of 30. The set, the transitions and the crowd are all built into that one number.",
  },
  {
    key: "how.s2_r2_label",
    label: "Every day, label",
    group: "How it works",
    value: "The crowd",
  },
  {
    key: "how.s2_r2_title",
    label: "Every day, heading",
    group: "How it works",
    value: "Part of every score",
  },
  {
    key: "how.s2_r2_body",
    label: "Every day, text",
    group: "How it works",
    multiline: true,
    value:
      "There is no separate crowd score any more. How you work the room counts inside every judge's 30, so bring your people.",
  },
  {
    key: "how.s2_r3_label",
    label: "At the door, label",
    group: "How it works",
    value: "Your total",
  },
  {
    key: "how.s2_r3_title",
    label: "At the door, heading",
    group: "How it works",
    value: "The judges, added up",
  },
  {
    key: "how.s2_r3_body",
    label: "At the door, text",
    group: "How it works",
    multiline: true,
    value:
      "A DJ's total is their judges' scores added together. With five judges, that is out of 150. Every DJ's scores are on their page.",
  },

  /*
   * Step 3 is three phases of a season, so it is stored as three phases.
   *
   * It used to be one paragraph carrying all eleven weeks — every date range,
   * every bracket size, and a footnote — and it read as a wall. Nobody
   * skimming could answer "what happens on my night?" without reading the
   * whole thing. Split into rows, each phase is findable at a glance.
   */
  {
    key: "how.phase1_weeks",
    label: "Phase 1, weeks",
    group: "How it works",
    value: "Oct 21",
  },
  {
    key: "how.phase1_title",
    label: "Phase 1, heading",
    group: "How it works",
    value: "Points night",
  },
  {
    key: "how.phase1_body",
    label: "Phase 1, text",
    group: "How it works",
    multiline: true,
    value:
      "No brackets. Every DJ still in plays once, and the top six on points go through.",
  },
  {
    key: "how.phase2_weeks",
    label: "Phase 2, weeks",
    group: "How it works",
    value: "Oct 28 · 10 PM to 2 AM",
  },
  {
    key: "how.phase2_title",
    label: "Phase 2, heading",
    group: "How it works",
    value: "The Final Remix",
  },
  {
    key: "how.phase2_body",
    label: "Phase 2, text",
    group: "How it works",
    multiline: true,
    value:
      "The last six play the Final Remix to a full room of up to 1,000 people.",
  },
  {
    key: "how.phase3_weeks",
    label: "Phase 3, weeks",
    group: "How it works",
    value: "Oct 28, on the night",
  },
  {
    key: "how.phase3_title",
    label: "Phase 3, heading",
    group: "How it works",
    value: "The best DJ in Denver",
  },
  {
    key: "how.phase3_body",
    label: "Phase 3, text",
    group: "How it works",
    multiline: true,
    value:
      "The winner is named in the room at the end of the Final Remix, and takes the grand prize.",
  },
  {
    key: "how.step3_note",
    label: "Step 3, footnote",
    group: "How it works",
    value: "The knockout draw is up on this page. Every competitor is emailed before the night they play.",
  },
  {
    key: "how.rules_link",
    label: "Rules link",
    group: "How it works",
    value: "Read the full rules",
  },
  {
    key: "how.calendar_link",
    label: "Calendar link",
    group: "How it works",
    value: "See the full calendar",
  },

  // ---------------------------------------------------------------- season change
  {
    key: "season_change.eyebrow",
    label: "Small label",
    group: "Season change",
    value: "A change to the end of the season",
  },
  {
    key: "season_change.title",
    label: "Heading",
    group: "Season change",
    value: "The Final Remix, October 28",
  },
  {
    key: "season_change.body",
    label: "Text",
    group: "Season change",
    multiline: true,
    value:
      "The Final is now Wednesday, October 28, and it has become the Final Remix: a full room of up to 1,000 people, and advertised on the radio. A huge opportunity came up, and with this much incredible talent in the room, we want these DJs in front of the biggest crowds we can find.\n\nOne more night first: on October 21 every DJ still in plays, and the top six on points go through. We're so excited for what's coming!",
  },

  // ---------------------------------------------------------------- sponsors
  {
    key: "sponsors.label",
    label: "Sponsor line",
    group: "Sponsors",
    value: "Sponsored by",
    hint: "Runs around the record label, so keep it to two or three words.",
  },

  // ---------------------------------------------------------------- schedule
  {
    key: "schedule.eyebrow",
    label: "Small label",
    group: "Schedule",
    value: "The schedule",
  },
  {
    key: "schedule.title",
    label: "Heading",
    group: "Schedule",
    value: "What's coming",
  },
  {
    key: "schedule.link",
    label: "Side link",
    group: "Schedule",
    value: "Shows & streams",
  },

  // ---------------------------------------------------------------- footer
  {
    key: "footer.address",
    label: "Address line",
    group: "Footer",
    value: "Blake Street · Denver, Colorado",
  },
  {
    key: "footer.staff_link",
    label: "Staff link",
    group: "Footer",
    value: "Staff sign-in",
  },
  // ---------------------------------------------------------------- rules
  //
  // The rules page is the one place where a wrong word has consequences, so
  // every line of it is editable without a deploy. Paragraphs are separated by
  // a blank line, and *asterisks* mark emphasis — that is the only markup, and
  // it becomes a styled span, never HTML.
  { key: "rules.eyebrow", label: "Small label", group: "Rules", value: "Official rules" },
  { key: "rules.title", label: "Heading", group: "Rules", value: "How this works" },
  {
    key: "rules.prize_body",
    label: "Prize explanation",
    group: "Rules",
    multiline: true,
    value:
      "The winner is booked for twelve nights at The Warehouse and paid $1,000 for each one. It is a residency, not a lump sum, twelve paid bookings, scheduled with the winner after the finale.",
  },
  {
    key: "rules.prize_total_body",
    label: "Total prizes explanation",
    group: "Rules",
    multiline: true,
    value:
      "The prize pool is over $20,000 across the season, the $12,000 grand prize included. The rest is gear, merch, cash, and opportunities that come up along the way. What is on offer changes from night to night and is announced as it happens, so turning up is worth it whether or not you are playing.",
  },
  { key: "rules.dates_title", label: "Dates, heading", group: "Rules", value: "The dates" },
  {
    key: "rules.dates_body",
    label: "Dates, text",
    group: "Rules",
    multiline: true,
    hint: "{start}, {end} and {finale} are filled in from Settings.",
    value:
      "Season one runs from *{start}* to *the Final Remix on {finale}*, 10 PM to 2 AM. Weeks 1 to 4 were the OPEN DECKS sign-up nights, then two challenger nights, then the knockouts. Everything left is a Wednesday.\n\nEvery deadline on this site runs on Denver time.",
  },
  { key: "rules.enter_title", label: "Eligibility, heading", group: "Rules", value: "Who can enter" },
  {
    key: "rules.enter_body",
    label: "Eligibility, text",
    group: "Rules",
    multiline: true,
    value:
      "Anyone 21 or over who can legally work in the United States. Walk into The Warehouse on a sign-up night and put your name in, no application, no demo, no booking history required.\n\n*Duos and back-to-back pairs can enter as one act.* If you enter as a duo, the duo is your entry for the season: you can't also have a solo name in the hat, and the same person can't appear in two acts. One person, one entry, whichever form it takes. A duo drawn to play shares the set, the profile page and the votes as a single competitor.\n\nStaff of Tavern and their immediate families can't compete for the prize.",
  },
  { key: "rules.board_title", label: "Getting on the board, heading", group: "Rules", value: "Getting on the board" },
  {
    key: "rules.board_body",
    label: "Getting on the board, text",
    group: "Rules",
    multiline: true,
    value:
      "*The sign-up nights are over.* Weeks 1 to 4 were the OPEN DECKS nights. You put your name in beforehand, names were drawn at random in the room, and whoever was drawn played twenty minutes of whatever they wanted.\n\n66 competitors came through those four weeks, and they are the whole field for the rest of the season. Nobody else can enter.\n\nEach week ran its votes in one window, Friday 9:00 AM to Monday 9:00 AM, so everyone drawn that week was ranked together. Those final counts are published on the board and stay there. Everyone who played keeps their profile on this site.",
  },
  { key: "rules.challenges_title", label: "Challenges, heading", group: "Rules", value: "Challenger nights" },
  {
    key: "rules.challenges_body",
    label: "Challenges, text",
    group: "Rules",
    multiline: true,
    hint: "{challenge_range} is the number from Settings.",
    value:
      "Two nights, and which one you are on depends on where you finished in your own OPEN DECKS week.\n\n*Challenger Week 1, Wednesday 2 September*: the top five from each week, twenty DJs. *Challenger Week 2, Wednesday 9 September*: sixth through tenth from each week, twenty more. You are required at your own night and not at the other.\n\nEach DJ plays a *ten-minute live set* and earns points from two places. *Three judges*, on performance, energy, creativity and the ability to put on a show. *The crowd*, on how many people you bring out to support you. *There is no online voting in these rounds.*\n\nAt this stage it is not just about your music. Energy is key. We want to see who can command the room, create an experience, and bring a crowd with them.\n\n*Everyone ranked eleventh or lower in their week plays neither night.* They are ranked on the online votes they already have, and those rankings set their place in the bracket. They are welcome at both challenger nights and required at neither.\n\nIf two DJs finish level, the judges decide.",
  },
  { key: "rules.voting_title", label: "Voting, heading", group: "Rules", value: "Voting, and what replaced it" },
  {
    key: "rules.voting_body",
    label: "Voting, text",
    group: "Rules",
    multiline: true,
    value:
      "*Online voting is finished.* It ran through the four OPEN DECKS weeks and decided who came where in each of them. From the challenger nights on, nothing is scored on a phone: the points come from three judges and from the crowd in the room.\n\n*The votes still count for something.* Every competitor's OPEN DECKS total stays published on the board, and for the 26 competitors who are not on a challenger night, those totals are what set their position in the knockout bracket.\n\nWhile it ran, voting was one vote per person per day, confirmed once by email with a six-digit code, and the day rolled over at midnight Denver time. Votes cast by scripts, bought accounts or throwaway addresses were removed before any count was published. We would rather remove a hundred fake votes than let them decide who wins.",
  },
  { key: "rules.decided_title", label: "Deciding the winner, heading", group: "Rules", value: "How the winner is decided" },
  {
    key: "rules.decided_body",
    label: "Deciding the winner, text",
    group: "Rules",
    multiline: true,
    value:
      "After both challenger nights the field formed a *standard knockout bracket*. The forty who played a challenger night were seeded on their judge and crowd points; the other twenty-six on their OPEN DECKS votes. Nobody carries a running total into the bracket, every round starts level.\n\nThe knockouts ran head to head on *16, 23 and 30 September* and on *7 and 14 October*, with the judges able to save a competitor who lost their match.\n\n*How a set is scored, from 7 October:* each judge gives one score out of 30. The set, the transitions and the crowd are all built into that one number; there is no separate crowd score. A competitor's total is their judges' scores added together, so with five judges it is out of 150. Every competitor on a night is scored by the same judges. Before 7 October, three judges scored the set and a separate crowd mark was added. *21 October is a points night, not a bracket:* every competitor still in plays once, and the *top six on points* play *the Final Remix* on {finale}. *There are no saves from 21 October on.* Competitors are told their own night by email.\n\n*Changed 7 October 2026:* the season was extended. The final moved from 14 October to 28 October and became the Final Remix, with two more knockout nights before it.\n\n*Changed 15 October 2026:* 21 October is decided on points rather than head to head matches, and there are no more saves.\n\n*Changed 25 October 2026:* the top six on points from 21 October go through to the Final Remix, not the top four, and the three excused on 14 October were ranked with everybody else rather than in a play-off.\n\nThe Warehouse has final say on eligibility, conduct, and anything this page did not anticipate. This is the first running of the competition and some of it is being worked out as it goes. Any change to these rules is posted here with the date it changed.",
  },
  { key: "rules.conduct_title", label: "Conduct, heading", group: "Rules", value: "Conduct" },
  {
    key: "rules.conduct_body",
    label: "Conduct, text",
    group: "Rules",
    multiline: true,
    value:
      "Show up on time, play your set, don't touch anyone else's gear. Harassment of other competitors, staff, or the crowd ends a run immediately.",
  },

  /*
   * The sign-up confirmation, editable.
   *
   * It is sent automatically, which is not the same thing as being fixed. It
   * is also the first email anybody gets from the competition and the one that
   * states the format — so when the format changed it was the wrong thing to
   * have welded into a TypeScript file where changing a date meant a deploy.
   *
   * `{name}` is the stage name, `{version}` the agreement version they signed,
   * `{site}` the public URL. Anything else in braces renders literally.
   */
  {
    key: "email.signup_subject",
    label: "Subject",
    group: "Sign-up email",
    value: "{name}, you're in the hat for OPEN DECKS",
    hint: "{name} is their stage name.",
  },
  {
    key: "email.signup_lede",
    label: "Opening line",
    group: "Sign-up email",
    multiline: true,
    value: "**{name}** is in the hat. Your signed competition agreement is on file.",
  },
  {
    key: "email.signup_caveat",
    label: "What it is not",
    group: "Sign-up email",
    multiline: true,
    value:
      "Being in the hat isn't a booked slot, it's a chance every night until your name comes out.",
  },
  {
    key: "email.signup_next_heading",
    label: "Section heading, what happens next",
    group: "Sign-up email",
    value: "What happens next",
  },
  {
    key: "email.signup_next_1",
    label: "What happens next, first line",
    group: "Sign-up email",
    multiline: true,
    value:
      "OPEN DECKS runs at The Warehouse on **Wednesdays, doors 8 PM**. Names come out of the hat in the room on the night, so you have to be there.",
  },
  {
    key: "email.signup_next_2",
    label: "What happens next, second line",
    group: "Sign-up email",
    multiline: true,
    value:
      "If your name is drawn you play that night and your page goes live on the site. We'll email you with what comes next.",
  },
  {
    key: "email.signup_next_draw",
    label: "The next draw",
    group: "Sign-up email",
    multiline: true,
    value:
      "The next one is **{next_draw}**. Be in the room — names are only drawn from the people who are there.",
    hint: "{next_draw} is filled in from the calendar when the email sends, e.g. \"Thursday, August 20, doors 8:00 PM\". Leave the token in or the date disappears. The whole line is skipped when no night is scheduled.",
  },
  {
    key: "email.signup_last_draw",
    label: "The next draw, when it is the final one",
    group: "Sign-up email",
    multiline: true,
    value:
      "**{next_draw}** is the last OPEN DECKS night of the season, and the last time any name comes out of the hat. Be in the room — names are only drawn from the people who are there.",
    hint: "Replaces the line above automatically when the next night on the calendar is the final lottery night. {next_draw} is filled in when the email sends.",
  },
  {
    key: "email.signup_board_heading",
    label: "Section heading, what the board is worth",
    group: "Sign-up email",
    value: "What making the board is worth",
  },
  {
    key: "email.signup_board_rounds",
    label: "What the board leads to",
    group: "Sign-up email",
    multiline: true,
    value:
      "Everyone who makes the board goes into the competition. Every round is decided on score: the top scores go through, all the way to the final.",
  },
  {
    key: "email.signup_board_prize",
    label: "The prize line",
    group: "Sign-up email",
    multiline: true,
    value: "$6,000, a six-month residency at The Warehouse",
    hint: "Sits inside a card already labelled \"Grand prize\", so write the value only, not a sentence. Once the prize is set, {prize} puts in the Hero prize amount, so the email and the front page can never disagree.",
  },
  {
    key: "email.signup_board_extras",
    label: "Other prizes, small print",
    group: "Sign-up email",
    multiline: true,
    value:
      "Other prizes may go out across the season, announced as they come up.",
    hint: "Rendered smaller and dimmer, under the prize.",
  },
  {
    key: "email.signup_board_gigs",
    label: "Paid gigs line",
    group: "Sign-up email",
    multiline: true,
    value:
      "Making the board also puts you in front of the people who book this room. Competitors may get **paid gigs at The Warehouse and the Tavern** outside OPEN DECKS. It is not part of the prize and it is not promised to anyone, but it happens.",
    hint: "Keep the \"may\" and the \"not promised\": nobody is owed a booking, and an entrant who reads this as a guarantee has been misled.",
  },
  {
    key: "email.signup_door_heading",
    label: "Section heading, bring your people",
    group: "Sign-up email",
    value: "Bring your people",
  },
  {
    key: "email.signup_door",
    label: "Bring your people, text",
    group: "Sign-up email",
    multiline: true,
    value:
      "Bring your people. The room counts toward your score on the nights you play, in the way we announce before each round.",
  },
  {
    key: "email.signup_cta",
    label: "Button label",
    group: "Sign-up email",
    value: "See the competition",
  },
  {
    key: "email.signup_footer",
    label: "Closing line",
    group: "Sign-up email",
    multiline: true,
    value:
      "Agreement signed, version {version}. Keep this email as your record.",
  },
  // ---------------------------------------------------------- season 2
  {
    key: "signups.state",
    label: "Sign-ups, open or closed",
    group: "Season 2",
    value: "open",
    hint: "open or closed. Set with the Open entries / Close entries button on Check-in & draw.",
    editedOn: "/admin/signups",
  },
  { key: "s2.hero_season", label: "Front page, season", group: "Season 2", value: "Season 2" },
  { key: "s2.hero_prize", label: "Front page, prize", group: "Season 2", value: "6-Month Residency" },
  { key: "s2.hero_prize_terms", label: "Front page, prize line", group: "Season 2", value: "$6,000 payout at The Warehouse" },
  // How long a draw night's voting runs. Each draw night owns its window
  // (the Friday noon after the night, for this many hours), set when its
  // first name is drawn and changed per night on the Voting page.
  {
    key: "s2.vote_hours",
    label: "Draw nights: hours of voting",
    group: "Season 2",
    hint: "Voting opens the Friday at noon after each draw night and runs this many hours. 72 is Friday noon to Monday noon. Applies to nights whose first name hasn't been drawn yet.",
    value: "72",
  },
  { key: "s2.hero_when", label: "Front page, when and where", group: "Season 2", value: "Wednesdays · The Warehouse · Doors 8 PM" },
  { key: "s2.rules_eyebrow", label: "Rules, eyebrow", group: "Season 2", value: "Season 2" },
  { key: "s2.rules_title", label: "Rules, heading", group: "Season 2", value: "How Season 2 works" },
  {
    key: "s2.rules_enter",
    label: "Rules, entering",
    group: "Season 2",
    multiline: true,
    value:
      "Anyone 21 or over who can legally work in the United States can enter. Sign up online, sign the competitor agreement, and you're in the hat. You only need to sign up once: if your name isn't drawn, it stays in for every draw night until it comes out.\n\n*Duos and back-to-back pairs can enter as one act.* One person, one entry, whichever form it takes.\n\nStaff of Tavern and their immediate families can't compete for the prize.",
  },
  {
    key: "s2.rules_draw",
    label: "Rules, the Open Decks nights",
    group: "Season 2",
    multiline: true,
    value:
      "OPEN DECKS runs at The Warehouse on *Wednesdays, doors 8 PM*. On an Open Decks night, names come out of the hat in the room, so you have to be there to be drawn. Everyone drawn plays a set that night and goes on the board.",
  },
  {
    key: "s2.rules_competition",
    label: "Rules, the competition",
    group: "Season 2",
    multiline: true,
    value:
      "Season 2 runs in four stages.\n\n*1. Open Decks nights.* DJs are drawn from the hat on Wednesdays and fans vote for 72 hours, Friday noon to Monday noon. Each night's DJs are ranked against each other only.\n\n*2. Knockouts.* Every DJ drawn and still in plays exactly one battle, head to head. Your seed comes from your Open Decks night: all the night winners first, then everyone who came second, and so on; level places go to whoever had more votes on their own night, then to the earlier night, and any tie left is settled by a random draw, made once when the battles are set. Top seed plays bottom seed (1 against the last, 2 against the second to last), meeting in the middle. With an odd number there is no bye: the three lowest seeds play one three-way battle, the judges pick one winner of the three, and everyone else pairs top against bottom as before. The battles are spread over two or three Wednesdays, and every DJ is emailed their night. The judges pick each winner: win and you go through to the Quarter Finals; lose and your season ends. Bring your people: everyone who comes to your Knockout night and gives your name at the door on their ticket earns you 2 points, added to the judges' total for your battle.\n\n*3. Quarter Finals & Semi Finals.* From here it's judges' points only. Everyone still in plays, and only the top scores go through each round. How many go through is published before each round. Here the judges may save a DJ who missed the cut, at our discretion.\n\n*4. The Final Remix.* The last few DJs play once more and the judges crown the Season 2 winner.\n\nFans vote only on the Open Decks nights. How many judges and the scoring scale are published before each round. There are no saves on the Open Decks nights or in a Knockout battle.\n\n*Changed 30 November 2026:* the one-battle stage is now called the Knockouts (it was Challenger nights), and the points rounds after it are the Quarter Finals and Semi Finals. An odd number of DJs no longer gives the top seed a bye: the three lowest seeds play one three-way battle instead. Door tickets count on Knockout nights: 2 points each, added to the judges' total. Otherwise how each round works is unchanged.",
  },
  {
    key: "s2.rules_prize",
    label: "Rules, the prize",
    group: "Season 2",
    multiline: true,
    value:
      "The Season 2 grand prize is *$6,000, a six-month residency at The Warehouse*: a booked gig paid $1,000 a month for six months. Nothing is paid up front; each month is earned by playing that month's gig.\n\nOther prizes may go out across the season, announced as they come up. No particular prize is promised to any competitor until it is announced.",
  },
  {
    key: "s2.rules_agreement",
    label: "Rules, the agreement",
    group: "Season 2",
    multiline: true,
    value:
      "Every entrant signs the competitor agreement when they sign up. It is the full set of terms, and it wins over anything on this page.",
  },
  {
    key: "rules.questions",
    label: "Rules, closing line",
    group: "Season 2",
    value: "Questions · ask staff at the venue on any show night.",
    hint: "Shows at the bottom of the rules page, this season's and Season 1's.",
  },
  // The names of Season 2's night types ("Open Decks night", "Knockout night", ...). Not
  // page wording: edited in "Night type names" on the Calendar page and read
  // wherever a night's type shows (admin Calendar, public calendar).
  ...SEASON2_NIGHT_TYPES.flatMap((t): CopyField[] => [
    {
      key: nightTypeCopyKey(t.kind, "label"),
      label: `Night type “${t.label}”, in the admin`,
      group: "Night types",
      value: t.label,
      editedOn: "/admin/events",
    },
    {
      key: nightTypeCopyKey(t.kind, "publicLabel"),
      label: `Night type “${t.label}”, on the public calendar`,
      group: "Night types",
      value: t.publicLabel,
      editedOn: "/admin/events",
    },
  ]),
  // The FAQ page (/faq): each question and its answer, editable in Content.
  { key: "faq.enter.q", label: "Question: How do I enter?", group: "FAQ", value: "How do I enter?" },
  { key: "faq.enter.a", label: "Answer: How do I enter?", group: "FAQ", multiline: true, value: "Sign up on the website and sign the competitor agreement. That's it: your name goes in the hat. You only sign up once. If your name isn't drawn, it stays in for every Open Decks night until it comes out." },
  { key: "faq.who.q", label: "Question: Who can enter?", group: "FAQ", value: "Who can enter?" },
  { key: "faq.who.a", label: "Answer: Who can enter?", group: "FAQ", multiline: true, value: "Anyone 21 or over who can legally work in the United States. Duos and back-to-back pairs can enter as one act. Staff of Tavern and their immediate families can't compete for the prize." },
  { key: "faq.spot.q", label: "Question: Does signing up mean I get to play?", group: "FAQ", value: "Does signing up mean I get to play?" },
  { key: "faq.spot.a", label: "Answer: Does signing up mean I get to play?", group: "FAQ", multiline: true, value: "No. Signing up puts your name in the hat. On each Open Decks night, names are drawn at random from the people in the room, and whoever is drawn plays that night." },
  { key: "faq.present.q", label: "Question: Do I have to be there to be drawn?", group: "FAQ", value: "Do I have to be there to be drawn?" },
  { key: "faq.present.a", label: "Answer: Do I have to be there to be drawn?", group: "FAQ", multiline: true, value: "Yes. *You have to be in the room to be picked*, so come down and check in with staff when you arrive. If you're not there when your name comes out, it goes to someone else." },
  { key: "faq.when.q", label: "Question: When and where are the nights?", group: "FAQ", value: "When and where are the nights?" },
  { key: "faq.when.a", label: "Answer: When and where are the nights?", group: "FAQ", multiline: true, value: "Wednesdays at The Warehouse at the Tavern, 2301 Blake St, Denver. Doors at 8 PM. Every date is on the Calendar page." },
  { key: "faq.set.q", label: "Question: How long is my set, and what can I play?", group: "FAQ", value: "How long is my set, and what can I play?" },
  { key: "faq.set.a", label: "Answer: How long is my set, and what can I play?", group: "FAQ", multiline: true, value: "It depends on what kind of night it is, and we'll tell you before each one. *Until the very end of the season, expect 10 to 15 minutes at most.* There's no required genre or style: get on and show what you can do." },
  { key: "faq.gear.q", label: "Question: What equipment is there, and what should I bring?", group: "FAQ", value: "What equipment is there, and what should I bring?" },
  { key: "faq.gear.a", label: "Answer: What equipment is there, and what should I bring?", group: "FAQ", multiline: true, value: "We play on an *AlphaTheta XDJ-AZ*. Bring whatever you need to connect to it: *your USB, and your laptop and stand* if you play from a laptop. Have your music ready before you get to the decks." },
  { key: "faq.after_drawn.q", label: "Question: I've been drawn. Do I still need to come to the Open Decks nights?", group: "FAQ", value: "I've been drawn. Do I still need to come to the Open Decks nights?" },
  { key: "faq.after_drawn.a", label: "Answer: I've been drawn. Do I still need to come to the Open Decks nights?", group: "FAQ", multiline: true, value: "No. Once you're drawn you're in the competition, and you're welcome but not required at the Open Decks nights after yours. The nights you're scheduled to compete on (your Knockout night, the Quarter Finals, the Semi Finals and The Final Remix) are required. We'll email you which nights those are, and they'll be on the website." },
  { key: "faq.vote_how.q", label: "Question: How does voting work?", group: "FAQ", value: "How does voting work?" },
  { key: "faq.vote_how.a", label: "Answer: How does voting work?", group: "FAQ", multiline: true, value: "Voting for each Open Decks night opens the Friday at noon after it and runs for 72 hours, to Monday at noon. *One vote per person, per day.* Each night's DJs are ranked against each other, not against other nights." },
  { key: "faq.vote_code.q", label: "Question: Why do I get an email code when I vote?", group: "FAQ", value: "Why do I get an email code when I vote?" },
  { key: "faq.vote_code.a", label: "Answer: Why do I get an email code when I vote?", group: "FAQ", multiline: true, value: "It keeps voting to one person, one vote. The first time you vote on a new phone or computer, we email you a short code to confirm it's you. After that, that device remembers you." },
  { key: "faq.vote_counts.q", label: "Question: Can I see how many votes everyone has?", group: "FAQ", value: "Can I see how many votes everyone has?" },
  { key: "faq.vote_counts.a", label: "Answer: Can I see how many votes everyone has?", group: "FAQ", multiline: true, value: "While voting is open you can see each DJ's place on their night. The vote counts come out once that night's voting has closed." },
  { key: "faq.vote_why.q", label: "Question: What do the votes actually do?", group: "FAQ", value: "What do the votes actually do?" },
  { key: "faq.vote_why.a", label: "Answer: What do the votes actually do?", group: "FAQ", multiline: true, value: "They set each DJ's seed for the Knockouts. The top seed plays the bottom seed, the second plays the second-last, and so on to the middle. From the Knockouts on, it's judges only." },
  { key: "faq.stages.q", label: "Question: What happens after the Open Decks nights?", group: "FAQ", value: "What happens after the Open Decks nights?" },
  { key: "faq.stages.a", label: "Answer: What happens after the Open Decks nights?", group: "FAQ", multiline: true, value: "*Knockouts:* every DJ drawn plays one battle, head to head, and the judges pick the winner. *Quarter Finals & Semi Finals:* the winners play again, the judges score every set, and only the top scores go through each night. *The Final Remix:* the last few DJs play one more time and the judges crown the winner." },
  { key: "faq.bring.q", label: "Question: Does it help to bring people?", group: "FAQ", value: "Does it help to bring people?" },
  { key: "faq.bring.a", label: "Answer: Does it help to bring people?", group: "FAQ", multiline: true, value: "Yes, on your Knockout night. Everyone who comes and gives your name at the door on their ticket earns you 2 points, added to the judges' total for your battle. Tell your people to say your name at the door." },
  { key: "faq.prize.q", label: "Question: What's the prize?", group: "FAQ", value: "What's the prize?" },
  { key: "faq.prize.a", label: "Answer: What's the prize?", group: "FAQ", multiline: true, value: "The grand prize is *$6,000, paid as a six-month residency at The Warehouse*: a booked gig paid $1,000 a month for six months, earned by playing that month's gig. Other prizes may come up across the season and are announced as they do." },
  { key: "faq.paid.q", label: "Question: Do I get paid to compete?", group: "FAQ", value: "Do I get paid to compete?" },
  { key: "faq.paid.a", label: "Answer: Do I get paid to compete?", group: "FAQ", multiline: true, value: "No. It's a competition, not a booking: there's no fee for any night you play, including the final. What you're competing for is the prize." },
  { key: "faq.contact.q", label: "Question: I've got another question.", group: "FAQ", value: "I've got another question." },
  { key: "faq.contact.a", label: "Answer: I've got another question.", group: "FAQ", multiline: true, value: "Send it through the contact form on the website and we'll get back to you." },
];

/**
 * Content's sections for the season running now, in the order they open.
 * Every other page group is Season 1's front page and rules, kept for the
 * archive (/season-one) and folded under "Season 1 (archive)".
 */
export const CONTENT_CURRENT_GROUPS = ["Season 2", "FAQ", "Sponsors"] as const;

export function isCurrentContentGroup(group: string): boolean {
  return (CONTENT_CURRENT_GROUPS as readonly string[]).includes(group);
}

/**
 * Groups that are emails rather than pages.
 *
 * They live in the same store — one editor, one save path — but they belong
 * on the Email tab beside the log of what actually went out, not on the page
 * called "The site, in words". Content filters them out; the Automatic tab
 * picks them up.
 */
export const EMAIL_COPY_GROUPS = ["Sign-up email"] as const;

export function isEmailGroup(group: string): boolean {
  return (EMAIL_COPY_GROUPS as readonly string[]).includes(group);
}

/** What each automatic email is, and when it fires. */
export const EMAIL_GROUP_WHEN: Record<string, string> = {
  "Sign-up email": "Sent the moment someone signs the agreement",
};

export const COPY_DEFAULTS: Record<string, string> = Object.fromEntries(
  COPY_FIELDS.map((field) => [field.key, field.value]),
);

export type Copy = (key: string, replacements?: Record<string, string | number>) => string;

/**
 * Loads overrides and returns a lookup that always yields a sentence.
 *
 * `{placeholders}` are filled from the replacements argument, which is how a
 * line can reference live settings (the challenge range, say) without letting
 * anyone write code into the panel.
 */
export async function getCopy(): Promise<Copy> {
  let overrides: Record<string, string> = {};

  if (isSupabaseConfigured()) {
    try {
      const { data } = await createSupabaseAdminClient()
        .from("site_copy")
        .select("key, value");
      for (const row of data ?? []) {
        const value = (row.value ?? "").trim();
        // A blank override means "use the default", not "show nothing".
        if (value) overrides[row.key as string] = value;
      }
    } catch {
      // Copy is not worth a broken page; fall through to the defaults.
      overrides = {};
    }
  }

  return (key, replacements) => {
    let text = overrides[key] ?? COPY_DEFAULTS[key] ?? "";
    if (replacements) {
      for (const [token, value] of Object.entries(replacements)) {
        text = text.replaceAll(`{${token}}`, String(value));
      }
    }
    return text;
  };
}

/**
 * Staff's names for Season 2's night types (Calendar → Night type names),
 * through the same overrides as every other line of copy.
 */
export async function getNightTypeNames(): Promise<NightTypeNames> {
  const t = await getCopy();
  return nightTypeNamesFrom((key) => t(key));
}

/** The FAQ page's questions, in order, under their headings. */
export const FAQ_SECTIONS: { title: string; keys: string[] }[] = [
  { title: "Entering and the draw", keys: ["enter", "who", "spot", "present", "when", "set", "gear", "after_drawn"] },
  { title: "Voting", keys: ["vote_how", "vote_code", "vote_counts", "vote_why"] },
  { title: "The competition", keys: ["stages", "bring", "prize", "paid", "contact"] },
];
