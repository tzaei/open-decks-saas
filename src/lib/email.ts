import "server-only";

import { getCopy, type Copy } from "./copy";
import { createSupabaseAdminClient } from "./supabase/server";
import { denverNightOf } from "./dates";
import { signEmailArt } from "./crypto";
import { BANNER_HEIGHT, BANNER_WIDTH, type BannerSpec } from "./email-art";
import { CURRENT_SEASON } from "./signup-terms";
import {
  campaignHtmlS2,
  campaignTextS2,
  drawnS2,
  signupReceiptS2,
  verificationS2,
  type NextDraw,
  type S2Email,
} from "./email-s2";
import {
  blocksToText,
  button,
  escapeHtml,
  facts,
  fine,
  heading,
  INK,
  inline,
  mark,
  note,
  MONO,
  para,
  parseBody,
  portrait,
  preheader as preheaderRow,
  renderBlocks,
  type Block,
  type Fact,
} from "./email-blocks";

/**
 * The next draw, as a sentence, or null when there isn't one.
 *
 * Read from the events table at send time rather than written into the copy.
 * A date typed into an email template is correct for exactly one week and then
 * quietly lies to everyone who signs up after it — and this is the first thing
 * a new entrant reads, so it is the worst place in the site for a stale date.
 *
 * Returns null once the last lottery night has passed, and the line is left
 * out entirely rather than promising a night that does not exist.
 */
async function nextDrawNight(): Promise<(NextDraw & { when: string }) | null> {
  try {
    const { data } = await createSupabaseAdminClient()
      .from("events")
      .select("starts_at, doors_at")
      .eq("kind", "lottery")
      .gt("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(2);

    const next = data?.[0];
    if (!next) return null;
    /* Whether anything comes after it.
     *
     * Somebody who signs up on the afternoon of the final draw night needs to
     * be told it is the final one, in the receipt they get thirty seconds
     * later. Counted from the calendar rather than from a date written here,
     * so adding a night in the events panel takes the urgency back out by
     * itself. */
    const last = (data?.length ?? 0) < 2;

    const day = new Date(next.starts_at as string).toLocaleDateString("en-US", {
      timeZone: "America/Denver",
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    const doors = new Date(
      (next.doors_at as string) ?? (next.starts_at as string),
    ).toLocaleTimeString("en-US", {
      timeZone: "America/Denver",
      hour: "numeric",
      minute: "2-digit",
    });
    return {
      when: `${day}, doors ${doors}`,
      last,
      day,
      // "8 PM" rather than "8:00 PM": the approved Season 2 wording.
      doors: doors.replace(":00", ""),
    };
  } catch {
    // A missing date is a smaller problem than a receipt that fails to send.
    return null;
  }
}
import { Resend } from "resend";

import { logAutomaticEmail } from "./campaigns";

/**
 * Transactional mail. Three messages, all sharing one `shell()`: the six-digit
 * voting code, the receipt for a pre-sign up, and the you're-on-the-board
 * notice a competitor gets when they are drawn.
 */

const from = process.env.RESEND_FROM ?? "OPEN DECKS <vote@example.com>";

/**
 * A mailbox a human actually reads.
 *
 * The sending domain has no inbound MX beyond bounce handling, so a reply to
 * the From address goes nowhere. Every one of these messages invites a reply —
 * a competitor who has just signed a contract will have questions — and mail
 * that cannot be answered is both bad manners and a deliverability signal:
 * Apple and Gmail both treat an unreplyable sender as less trustworthy.
 *
 * Optional, and the copy adapts: nothing offers a reply unless there is
 * somewhere for it to land.
 */
const replyTo = process.env.RESEND_REPLY_TO?.trim() || undefined;

/**
 * Season 2 and on, every live send uses the Season 2 look (email-s2.ts). The
 * Season 1 builders below stay only for the archive previews.
 */
const SEASON_TWO = CURRENT_SEASON >= 2;

/** The header picture, served by whichever server renders a preview. */
function s2HeaderFor(origin: string): string | undefined {
  return origin === SITE ? undefined : `${origin}/email/s2-header.jpg`;
}

export async function sendVerificationCode(
  email: string,
  code: string,
  djName: string,
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // In development, log the code so the flow stays testable without a mail
    // account. Anywhere else this is a misconfiguration, and reporting success
    // for an email nobody sent is worse than failing: the voter is told to
    // check an inbox that will never receive anything, and goes looking for a
    // typo in their own address.
    if (process.env.NODE_ENV !== "production") {
      console.info(`[dev] verification code for ${email}: ${code}`);
      return { sent: true };
    }
    console.error("RESEND_API_KEY is not set, verification email not sent.");
    return { sent: false, error: "email_not_configured" };
  }

  if (SEASON_TWO) {
    const message = verificationS2({ code, djName });
    return deliver(email, message);
  }

  try {
    const resend = new Resend(apiKey);
    const { error: sendError } = await resend.emails.send({
      from,
      ...(replyTo ? { replyTo } : {}),
      to: email,
      subject: `${code} is your OPEN DECKS voting code`,
      text: [
        `Your code is ${code}.`,
        ``,
        `Enter it on the site to lock in your vote for ${djName}.`,
        `The code works for the next 20 minutes.`,
        ``,
        `After this, you're set, you can vote once a day for the rest of the`,
        `competition without checking your email again.`,
        ``,
        `ONE PERSON, ONE VOTE, ONE DAY`,
        `Voting from more than one email address on the same device or`,
        `connection is detected automatically and flagged. Those votes are`,
        `removed from the final count, and organized attempts can disqualify`,
        `the DJ they were cast for, whether or not they knew about it.`,
        ``,
        `Keep it to one vote a day from this address and your DJ's count is`,
        `safe. Ten friends voting once each beats one friend voting ten times.`,
        ``,
        `OPEN DECKS at The Warehouse, Denver`,
      ].join("\n"),
      html: verificationHtml(code, djName),
    });
    if (sendError) {
      return { sent: false, error: sendError.message ?? "send_rejected" };
    }
    return { sent: true };
  } catch (error) {
    return {
      sent: false,
      error: error instanceof Error ? error.message : "unknown",
    };
  }
}

/**
 * One Season 2 message to one address. Never throws: every failure comes
 * back as `{ sent: false, error }` for the caller to report.
 */
async function deliver(
  to: string,
  message: S2Email,
  headers?: Record<string, string>,
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, error: "email_not_configured" };
  try {
    const resend = new Resend(apiKey);
    const { error: sendError } = await resend.emails.send({
      from,
      ...(replyTo ? { replyTo } : {}),
      to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      ...(headers ? { headers } : {}),
    });
    if (sendError) return { sent: false, error: sendError.message ?? "send_rejected" };
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

/**
 * A copy of a contact-form message, to the addresses set on the Inbox page.
 * Reply-To is the person who wrote in, so pressing Reply in any mail app
 * answers them directly. Plain and short: it's a notice for staff, not a
 * letter. Never throws.
 */
export async function sendInboxForward(
  to: string[],
  m: { id?: string; name: string; email: string; topic: string; djName?: string; body: string },
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, error: "email_not_configured" };
  if (to.length === 0) return { sent: false, error: "no_addresses" };
  const who = m.name ? `${m.name} <${m.email}>` : m.email;
  const topic =
    { question: "Question", edit: "Change to a DJ page", venue: "Venue enquiry", other: "Message" }[m.topic] ??
    "Message";
  const lines = [
    `${topic} from ${who}`,
    ...(m.djName ? [`DJ: ${m.djName}`] : []),
    "",
    m.body,
    "",
    "—",
    "Press Reply to answer them directly. A copy is kept in the message log:",
    `${SITE}/admin/inbox`,
  ];
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  try {
    const resend = new Resend(apiKey);
    const { error: sendError } = await resend.emails.send({
      from,
      replyTo: m.email,
      to,
      subject: `OPEN DECKS inbox: ${topic.toLowerCase()} from ${m.name || m.email}`,
      text: lines.join("\n"),
      html: `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#111;white-space:pre-wrap">${esc(lines.join("\n"))}</div>`,
    });
    if (sendError) return { sent: false, error: sendError.message ?? "send_rejected" };
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

/**
 * One automatic Season 2 email (the voting-week emails in voting-mail.ts, and
 * admin test sends). Never throws; `{ sent: false, error }` when it didn't go.
 */
export async function sendAutomaticS2(
  to: string,
  message: S2Email,
): Promise<{ sent: boolean; error?: string }> {
  return deliver(to, message);
}

/**
 * One automatic Season 2 marketing email (the daily voter reminder): the
 * message already carries the unsubscribe line in its footer, and this adds
 * the same one-click List-Unsubscribe headers a campaign send does, so a mail
 * app's own Unsubscribe button works. Never throws.
 */
export async function sendAutomaticMarketingS2(
  to: string,
  message: S2Email,
  unsubscribeUrl: string,
): Promise<{ sent: boolean; error?: string }> {
  return deliver(to, message, {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
}

/**
 * The Season 2 you've-been-drawn email, sent by `drawSignup` right after the
 * DJ row is created. Never throws and never blocks the draw: whatever happens
 * comes back as `{ sent, error }` for the draw's success message. Logged in
 * the email ledger (kind drawn_notice) only when it actually went.
 */
export async function sendDrawnNoticeS2(
  email: string,
  stageName: string,
  window: { opensAt: string | null; closesAt: string | null },
  link: string,
): Promise<{ sent: boolean; error?: string; subject?: string }> {
  try {
    if (!process.env.RESEND_API_KEY) {
      if (process.env.NODE_ENV !== "production") {
        console.info(`[dev] drawn email for ${email} (${stageName}) not sent, no RESEND_API_KEY`);
      }
      return { sent: false, error: "email isn't configured" };
    }
    const message = drawnS2({ stageName, ...window, link });
    const result = await deliver(email, message);
    if (result.sent) {
      await logAutomaticEmail({ email, kind: "drawn_notice", subject: message.subject }).catch(
        () => undefined,
      );
    }
    return { ...result, subject: message.subject };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

/** YYYY-MM-DD, n days on. */
function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const at = new Date(Date.UTC(y!, m! - 1, d!));
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

export const SITE = "https://opendecks.taverndenver.com";

/**
 * "Fri Aug 21, 9:00 AM" — short enough to sit under a headline in the artwork.
 *
 * The body of the email states the same window in full. This is the version
 * that has to survive being set in a mono face at nineteen pixels across a
 * 432-pixel picture.
 */
function shortWhen(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  const day = at.toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const time = at.toLocaleTimeString("en-US", {
    timeZone: "America/Denver",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${day} \u00b7 ${time}`;
}

/**
 * The banner link for a message.
 *
 * The words travel in the URL, signed, and the picture is drawn on demand when
 * the recipient's mail client fetches it. Nothing is stored and nothing is
 * pre-rendered, so a headline is only ever drawn for an email somebody
 * actually opened.
 *
 * `origin` exists for the admin preview, which has to point at whichever
 * server is rendering it rather than at production.
 */
export function bannerUrl(spec: BannerSpec, origin: string = SITE): string {
  return `${origin}/api/email/art?t=${encodeURIComponent(
    signEmailArt({
      kicker: spec.kicker ?? null,
      title: spec.title,
      note: spec.note ?? null,
    }),
  )}`;
}

/**
 * The frame every message sits in.
 *
 * Shared rather than copied: two hand-maintained copies of the same masthead
 * is how one message quietly stops matching the rest. The caller supplies the
 * middle; the identity, the artwork and the footer are fixed.
 *
 * The banner is the change that makes these stop reading as memos. Mail
 * clients will not load a webfont, so a headline set in HTML is Helvetica
 * whatever the brand says — the display face can only reach an inbox as a
 * picture. It is drawn at the top and everything under it stays live text, so
 * a message with images blocked still says everything it needs to.
 */
function shell(
  inner: string,
  banner?: { url: string; alt: string } | null,
): string {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000000;margin:0;padding:0">
  <tr>
    <td align="center" style="padding:32px 14px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:#000000;border:1px solid ${INK.rule};border-radius:14px">
        <tr>
          <td align="center" style="padding:26px 32px 0;text-align:center">
            <img src="${SITE}/warehouse-logo.png"
                 width="160" height="49" alt="The Warehouse at the Tavern"
                 style="display:block;width:160px;height:auto;border:0;outline:none;text-decoration:none;margin:0 auto 14px" />
            <p style="margin:0;font-family:${MONO};font-size:10px;letter-spacing:.3em;text-transform:uppercase;color:${INK.gold};text-align:center">
              Open Decks
            </p>
            <p style="margin:5px 0 0;font-family:${MONO};font-size:9px;letter-spacing:.24em;text-transform:uppercase;color:${INK.faint};text-align:center">
              At The Warehouse &middot; Denver
            </p>
          </td>
        </tr>
        ${
          banner
            ? `<tr>
                 <td align="center" style="padding:22px 24px 0;text-align:center">
                   <img src="${escapeHtml(banner.url)}" width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}"
                        alt="${escapeHtml(banner.alt)}"
                        style="display:block;width:100%;max-width:${BANNER_WIDTH}px;height:auto;border:0;outline:none;text-decoration:none;margin:0 auto;border-radius:10px" />
                 </td>
               </tr>`
            : `<tr><td style="padding:22px 32px 0"><div style="height:1px;background:${INK.rule};line-height:1px">&nbsp;</div></td></tr>`
        }
        ${inner}
        <tr><td style="padding:30px 32px 0"><div style="height:1px;background:${INK.rule};line-height:1px">&nbsp;</div></td></tr>
        <tr>
          <td align="center" style="padding:16px 32px 28px;text-align:center">
            <a href="${SITE}"
               style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${INK.gold};text-decoration:none">
              opendecks.taverndenver.com
            </a>
            <p style="margin:8px 0 0;font-family:${MONO};font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:${INK.faint};text-align:center">
              The Warehouse at The Tavern &middot; 2301 Blake St #200 &middot; Denver, CO
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`.trim();
}

/** Tells a drawn competitor they are on the board, and how voting works. */
export async function sendDrawnNotice(
  email: string,
  stageName: string,
  /**
   * Their week's actual window, read from the row after it is set.
   *
   * This used to take a boolean meaning "staff ticked the open-voting box",
   * which is not the same thing as voting being open. Under the two-night
   * format it is never the same thing: the box is ticked on the night of the
   * draw and the window does not start until the Friday, so six competitors
   * were told their voting was "open now" while the site correctly refused
   * every vote.
   *
   * Taking the real timestamps also means the email states the dates staff set
   * in the Weeks panel rather than dates written into this file.
   */
  window: { opensAt: string | null; closesAt: string | null },
  /** Their own page, so the link goes somewhere that is about them. */
  slug?: string,
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, error: "email_not_configured" };

  /*
   * How many nights their week actually runs.
   *
   * Asserted rather than asked, this sentence told week four's competitors
   * that "both nights play first" for a week that has one. The calendar is the
   * only thing that knows, so the calendar is asked — and a week that later
   * gains or loses a night corrects itself with no edit here.
   */
  let twoNights = false;
  if (window.opensAt) {
    try {
      const supabase = createSupabaseAdminClient();
      const { data: weekOf } = await supabase.rpc("week_of", { at_time: window.opensAt });
      if (weekOf) {
        const { data: nights } = await supabase
          .from("events")
          .select("id, starts_at")
          .eq("kind", "lottery");
        const inWeek = (nights ?? []).filter(
          (n) => denverNightOf(n.starts_at as string) >= String(weekOf) &&
                 denverNightOf(n.starts_at as string) <= addDays(String(weekOf), 1),
        );
        twoNights = inWeek.length > 1;
      }
    } catch {
      // A wording nicety is never worth failing the email over.
    }
  }

  const site = "https://opendecks.taverndenver.com";
  const page = slug ? `${site}/djs/${slug}` : `${site}/djs`;

  const when = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString("en-US", {
          timeZone: "America/Denver",
          weekday: "long",
          month: "long",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : null;

  const opens = when(window.opensAt);
  const closes = when(window.closesAt);
  const votingOpen = Boolean(
    window.opensAt && new Date(window.opensAt).getTime() <= Date.now(),
  );

  const windowSentence = votingOpen
    ? `Voting for your week is open now and closes ${closes ?? "when the week ends"}, Denver time.`
    : opens && closes
      ? `Voting for your week opens ${opens} and closes ${closes}, Denver time.${
          twoNights
            ? " Both nights of the week play first, then the room votes, so nobody starts collecting while someone else is still waiting to play."
            : " Everyone drawn this week shares that one window, so nobody starts collecting before anyone else."
        }`
      : `Voting for your week hasn't opened yet. We'll email you when it does.`;

  /* The opening line has to agree with the window below it. "The public can
     vote for you" was written when a draw opened voting immediately; on the
     two-night format a competitor drawn on Wednesday is on the board with
     voting still two days away, and the email contradicted itself between its
     first line and its third paragraph. */
  const openingLine = votingOpen
    ? `You're on the board and the public can vote for you.`
    : `You're on the board. Your page is live now, and voting opens ${opens ?? "later this week"}.`;

  const lines = [
    openingLine,
    ``,
    `Your page is live: ${page}`,
    ``,
    ...(opens ? [`VOTING OPENS: ${opens}`] : []),
    ...(closes ? [`VOTING CLOSES: ${closes}`] : []),
    ``,
    `HOW VOTING WORKS`,
    windowSentence,
    ``,
    `People can vote once per person, per day, inside that window. Anyone who gives your name at the door on the night you play counts toward your score on top of the votes. That is the only time the door counts, it does not carry into the voting window.`,
    ``,
    `OPEN DECKS at The Warehouse, Denver`,
  ];

  try {
    const resend = new Resend(apiKey);
    const { error: sendError } = await resend.emails.send({
      from,
      ...(replyTo ? { replyTo } : {}),
      to: email,
      subject: `${stageName}, you're on the OPEN DECKS board`,
      text: lines.join("\n"),
      html: drawnNoticeHtml({
        stageName,
        page,
        opens,
        closes,
        opensAt: window.opensAt,
        votingOpen,
        twoNights,
      }),
    });
    await logAutomaticEmail({
      email,
      kind: "drawn_notice",
      subject: `${stageName}, you're on the OPEN DECKS board`,
    });
    if (sendError) {
      return { sent: false, error: sendError.message ?? "send_rejected" };
    }
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

/**
 * The you're-on-the-board notice, as HTML.
 *
 * Pulled out of the send so the admin preview renders the identical thing
 * rather than a second, drifting copy of it. Nothing here reads the clock or
 * the database — every decision the wording turns on arrives as an argument.
 */
export function drawnNoticeHtml({
  stageName,
  page,
  opens,
  closes,
  opensAt,
  votingOpen,
  twoNights,
  origin = SITE,
}: {
  stageName: string;
  page: string;
  /** The window, written out long, or null when it isn't set yet. */
  opens: string | null;
  closes: string | null;
  /** The same opening time as an ISO string, for the short form in the art. */
  opensAt: string | null;
  votingOpen: boolean;
  twoNights: boolean;
  origin?: string;
}): string {
  return shell(
    [
      para(
        votingOpen
          ? `Your page is live and the public can vote for you right now.`
          : `Your page is live. Share it now &mdash; it is the one people vote from once the window opens.`,
      ),
      // The two facts they will scroll back for on Friday morning, lifted out
      // of the prose and put where they can be found again.
      facts(
        [
          opens ? { label: "Voting opens", value: opens } : null,
          closes ? { label: "Voting closes", value: closes } : null,
        ].filter(Boolean) as Fact[],
      ),
      // A button, not a bare URL. This is the one thing they will want to tap,
      // and it should go to their own page rather than the roster.
      button("See your page", page),
      mark(),
      heading("How voting works"),
      para(
        twoNights
          ? `Both nights of the week play first, then the room votes. Nobody starts collecting while someone else is still waiting to play.`
          : `Everyone drawn this week shares that one window, so nobody starts collecting before anyone else.`,
      ),
      para(`One vote per person, per day, for as long as the window is open.`),
      heading("Bring your people"),
      para(
        `Anyone who gives your name at the door <strong style="color:${INK.haze}">on the night you play</strong> counts toward your score on top of the votes. That is the only time the door counts, it does not carry into the voting window.`,
      ),
    ].join(""),
    {
      url: bannerUrl(
        {
          kicker: "You're on the board",
          title: stageName,
          note: opensAt ? `Voting opens ${shortWhen(opensAt)}` : "Open Decks",
        },
        origin,
      ),
      alt: `${stageName} is on the OPEN DECKS board`,
    },
  );
}

/**
 * Receipt for a pre-sign up.
 *
 * Someone has just typed their legal name into a competition agreement and
 * handed it to a website. Nothing else confirms it — the form clears, and until
 * a draw night weeks later there is no other signal that the entry exists. This
 * is the record: what they entered as, that the agreement was countersigned and
 * which version of it, and the one thing they have to do next, which is turn up.
 *
 * Deliberately does not promise a slot. Being in the hat is not being drawn,
 * and an email that blurs the two sets someone up to feel cheated on a night
 * their name doesn't come out.
 */
export async function sendSignupConfirmation(
  email: string,
  stageName: string,
  termsVersion: string,
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[dev] sign-up confirmation for ${email} (${stageName})`);
      return { sent: true };
    }
    console.error("RESEND_API_KEY is not set, sign-up confirmation not sent.");
    return { sent: false, error: "email_not_configured" };
  }

  const site = "https://opendecks.taverndenver.com";
  const t = await getCopy();
  const nextDraw = await nextDrawNight();

  if (SEASON_TWO) {
    const message = signupConfirmationS2(stageName, termsVersion, t, nextDraw);
    const result = await deliver(email, message);
    if (result.sent) {
      await logAutomaticEmail({ email, kind: "signup_confirmation", subject: message.subject });
    }
    return result;
  }

  const vars = {
    name: stageName,
    version: termsVersion,
    site,
    next_draw: nextDraw?.when ?? "",
    prize: t("hero.prize", {}),
  };
  const plain = (key: string) => t(key, vars).replace(/\*\*([^*]+?)\*\*/g, "$1");
  const subject = t("email.signup_subject", vars);
  /* The final night gets its own sentence. Same slot, different words. */
  const drawKey = nextDraw?.last
    ? "email.signup_last_draw"
    : "email.signup_next_draw";

  // The plain-text part is the same words, so the two can never drift.
  const lines = [
    plain("email.signup_lede"),
    ``,
    plain("email.signup_caveat"),
    ``,
    plain("email.signup_next_heading").toUpperCase(),
    plain("email.signup_next_1"),
    ``,
    plain("email.signup_next_2"),
    ...(nextDraw ? [``, plain(drawKey)] : []),
    ``,
    plain("email.signup_board_heading").toUpperCase(),
    plain("email.signup_board_rounds"),
    plain("email.signup_board_prize"),
    plain("email.signup_board_extras"),
    ``,
    plain("email.signup_board_gigs"),
    ``,
    plain("email.signup_door_heading").toUpperCase(),
    plain("email.signup_door"),
    ``,
    site,
    ``,
    plain("email.signup_footer"),
    ``,
    `OPEN DECKS at The Warehouse, Denver`,
  ];

  try {
    const resend = new Resend(apiKey);
    const { error: sendError } = await resend.emails.send({
      from,
      ...(replyTo ? { replyTo } : {}),
      to: email,
      subject,
      text: lines.join("\n"),
      html: signupConfirmationHtml(stageName, termsVersion, site, t, nextDraw),
    });
    await logAutomaticEmail({
      email,
      kind: "signup_confirmation",
      subject,
    });
    if (sendError) {
      return { sent: false, error: sendError.message ?? "send_rejected" };
    }
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

/**
 * The sign-up confirmation, rendered from editable copy.
 *
 * Every sentence here used to be a string literal in this file, which meant
 * the first email anybody receives — the one that states the format — could
 * only be changed by a developer. It reads from the same store as the website
 * now, so staff edit it under Content, and `**bold**` works exactly as it does
 * in the composer.
 */
/**
 * The Season 2 receipt. The subject is still the editable
 * `email.signup_subject`; the prize comes from the front page's own copy
 * (s2.hero_prize, s2.hero_prize_terms) so the two can never disagree.
 */
export function signupConfirmationS2(
  stageName: string,
  termsVersion: string,
  t: Copy,
  nextDraw: NextDraw | null = null,
  origin: string = SITE,
): S2Email {
  return signupReceiptS2({
    stageName,
    version: termsVersion,
    prize: t("s2.hero_prize", {}),
    prizeTerms: t("s2.hero_prize_terms", {}),
    nextDraw,
    subject: t("email.signup_subject", { name: stageName, version: termsVersion, site: SITE }),
    site: SITE,
    headerUrl: s2HeaderFor(origin),
  });
}

export function signupConfirmationHtml(
  stageName: string,
  termsVersion: string,
  site: string,
  t: Copy,
  /** "Thursday, August 20, doors 8:00 PM", or null when the season is done. */
  nextDraw: { when: string; last: boolean; day?: string; doors?: string } | null = null,
  origin: string = SITE,
): string {
  if (SEASON_TWO) {
    const s2Draw = nextDraw
      ? {
          day: nextDraw.day ?? nextDraw.when.split(", doors")[0]!,
          doors: (nextDraw.doors ?? nextDraw.when.split("doors ")[1] ?? "8 PM").replace(":00", ""),
          last: nextDraw.last,
        }
      : null;
    return signupConfirmationS2(stageName, termsVersion, t, s2Draw, origin).html;
  }
  const vars = {
    name: stageName,
    version: termsVersion,
    site,
    next_draw: nextDraw?.when ?? "",
    // Read from the same store the front page reads, so the prize in this
    // email cannot drift from the prize on the site.
    prize: t("hero.prize", {}),
  };
  const body = (key: string) => para(inline(t(key, vars)));

  return shell(
    [
      body("email.signup_lede"),
      body("email.signup_caveat"),
      // The two things they have to do, as a card rather than as prose. Signed
      // up weeks before their name comes out of the hat, this is what somebody
      // digs the email back out to check.
      facts([
        { label: "Entered as", value: stageName },
        { label: "Agreement", value: `Countersigned, v${termsVersion}` },
      ]),
      mark(),
      heading(t("email.signup_next_heading", vars)),
      body("email.signup_next_1"),
      body("email.signup_next_2"),
      // Left out entirely when no night is on the calendar, rather than
      // rendering a sentence with a blank where the date should be.
      nextDraw
        ? body(
            nextDraw.last
              ? "email.signup_last_draw"
              : "email.signup_next_draw",
          )
        : "",
      heading(t("email.signup_board_heading", vars)),
      body("email.signup_board_rounds"),
      facts([
        { label: "Grand prize", value: t("email.signup_board_prize", vars) },
      ]),
      fine(inline(t("email.signup_board_extras", vars))),
      body("email.signup_board_gigs"),
      heading(t("email.signup_door_heading", vars)),
      body("email.signup_door"),
      button(t("email.signup_cta", vars), site),
      body("email.signup_footer"),
    ].join(""),
    {
      url: bannerUrl(
        {
          kicker: "You're in the hat",
          title: stageName,
          // The doors time is in the body; the picture only has room for
          // the day, and a note that reaches both margins reads as a mistake.
          note: nextDraw
            ? `${nextDraw.last ? "Last draw" : "Next draw"} ${nextDraw.when.split(", doors")[0]}`
            : "Open Decks · Denver",
        },
        origin,
      ),
      alt: `${stageName} is in the hat for OPEN DECKS`,
    },
  );
}

/**
 * A composed message, as HTML.
 *
 * The composer, the scheduled results letters and the admin preview all render
 * through here, so what staff look at before pressing send is the same string
 * that reaches the inbox.
 */
export function campaignHtml({
  subject,
  preheader,
  blocks,
  cta,
  unsubscribeUrl,
  banner,
  photo,
  origin = SITE,
}: {
  subject: string;
  preheader?: string;
  blocks: Block[];
  cta?: { label: string; url: string } | null;
  unsubscribeUrl?: string | null;
  banner?: BannerSpec | null;
  photo?: { url: string; alt: string } | null;
  origin?: string;
}): string {
  if (SEASON_TWO) {
    return campaignHtmlS2({
      subject,
      preheader,
      blocks,
      cta,
      unsubscribeUrl,
      banner,
      photo,
      headerUrl: s2HeaderFor(origin),
    });
  }
  const body = [
    // Above the words, because it is the thing that says at a glance that this
    // letter is about them and not about the competition in general.
    photo ? portrait(photo.url, photo.alt) : "",
    renderBlocks(blocks),
    cta?.label && cta.url ? button(cta.label, cta.url) : "",
    unsubscribeUrl
      ? `<tr>
          <td align="center" style="padding:26px 32px 0;text-align:center">
            <p style="margin:0;font-family:${MONO};font-size:10px;letter-spacing:.1em;color:${INK.faint};text-align:center">
              Don't want these? <a href="${escapeHtml(unsubscribeUrl)}" style="color:${INK.boneDim}">Unsubscribe</a>.
              The Warehouse at the Tavern, Denver, CO.
            </p>
          </td>
        </tr>`
      : "",
  ].join("");

  // `undefined` means "make one from the subject"; an explicit null means the
  // sender chose to go without.
  const art =
    banner === null
      ? null
      : {
          url: bannerUrl(banner ?? { title: subject }, origin),
          alt: banner?.title ?? subject,
        };

  return shell(
    [
      // Hidden, but it is what an inbox list shows after the subject. Left
      // out, mail clients scrape the masthead and show "Open Decks · At The
      // Warehouse · Denver" — the same nine words on every message we send.
      preheader ? preheaderRow(preheader) : "",
      body,
    ].join(""),
    art,
  );
}

/**
 * A composed message, to one person, in the same frame as everything else.
 *
 * Sent per-recipient rather than as one message with everyone in `bcc`. It
 * costs more calls, but a bcc blast means one bad address fails the whole
 * send, nobody can be unsubscribed individually, and the first mistake leaks
 * the competitor list to every competitor on it.
 */
export async function sendCampaignEmail({
  to,
  subject,
  preheader,
  paragraphs,
  cta,
  unsubscribeUrl,
  banner,
  photo,
  attachments,
  replyTo: replyToOverride,
}: {
  to: string;
  subject: string;
  /** Where a reply goes for this one send, instead of the site-wide reply address. */
  replyTo?: string | null;
  preheader?: string;
  paragraphs: string[];
  cta?: { label: string; url: string } | null;
  /** Promotional sends only. Adds the footer link and the one-click headers. */
  unsubscribeUrl?: string | null;
  /**
   * The headline picture.
   *
   * Defaults to the subject line, because the subject is already the sentence
   * the writer chose to lead with and nobody should have to fill in a second
   * box to get artwork. Pass `null` to send without any — which is what a
   * one-to-one reply from the inbox does, since a reply to a question should
   * look like a reply and not like a broadcast.
   */
  banner?: BannerSpec | null;
  /**
   * A portrait, shown under the artwork.
   *
   * Must be a raster image on a public URL — a mail client fetches it itself,
   * with no session and no cookies, and will not render an SVG. The caller
   * resolves that; anything it cannot vouch for it passes as null.
   */
  photo?: { url: string; alt: string } | null;
  /**
   * Files to send with the letter.
   *
   * For the one send that is not really a message: handing a competitor the
   * photograph the venue took of them. A link would expire, sit behind a login
   * or need a bucket made public; an attachment lands in their phone's inbox
   * and is theirs from that moment, which is the whole point of sending it.
   *
   * Kept small deliberately. These are half-megabyte JPEGs, and a mail server
   * that refuses a large message refuses the letter with it.
   */
  attachments?: { filename: string; content: Buffer }[];
}): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[dev] campaign "${subject}" -> ${to}`);
      return { sent: true };
    }
    return { sent: false, error: "email_not_configured" };
  }

  // Written as plain paragraphs, read as blocks. A body with none of the
  // shorthand in it comes out exactly as it always did — a run of centered
  // paragraphs — so nothing anybody has already written breaks.
  const blocks = parseBody(paragraphs.join("\n\n"));

  try {
    const resend = new Resend(apiKey);
    const { error: sendError } = await resend.emails.send({
      from,
      ...(replyToOverride || replyTo ? { replyTo: replyToOverride || replyTo } : {}),
      to,
      subject,
      text: SEASON_TWO
        ? campaignTextS2({ subject, preheader, blocks, cta, unsubscribeUrl, banner })
        : [
            ...(preheader ? [preheader, ""] : []),
            // The same blocks the HTML shows, so the two parts can never drift.
            ...blocksToText(blocks),
            ...(cta?.label && cta.url ? ["", `${cta.label}: ${cta.url}`] : []),
            ``,
            `OPEN DECKS at The Warehouse, Denver`,
            ...(unsubscribeUrl ? [``, `Unsubscribe: ${unsubscribeUrl}`] : []),
          ].join("\n"),
      html: campaignHtml({
        subject,
        preheader,
        blocks,
        cta,
        unsubscribeUrl,
        banner,
        photo,
      }),
      ...(attachments?.length
        ? {
            attachments: attachments.map((a) => ({
              filename: a.filename,
              content: a.content,
            })),
          }
        : {}),
      ...(unsubscribeUrl
        ? {
            headers: {
              "List-Unsubscribe": `<${unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }
        : {}),
    });
    if (sendError) {
      return { sent: false, error: sendError.message ?? "send_rejected" };
    }
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "unknown" };
  }
}

export function verificationHtml(
  code: string,
  djName: string,
  origin: string = SITE,
): string {
  if (SEASON_TWO) {
    return verificationS2({ code, djName, headerUrl: s2HeaderFor(origin) }).html;
  }
  // The code stays live text, boxed and set in mono — never in the artwork.
  // It has to be readable with images off, selectable to copy, and a 0 must
  // not be mistakable for an O when someone retypes it off a phone.
  return shell(
    [
      para(
        `Enter this on the site to lock in your vote for <strong style="color:${INK.haze}">${escapeHtml(djName)}</strong>.`,
      ),
      `<tr>
        <td align="center" style="padding:22px 34px 0;text-align:center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0f0f13;border:1px solid ${INK.haze};border-radius:12px">
            <tr>
              <td align="center" style="padding:24px 12px;text-align:center">
                <span style="font-family:${MONO};font-size:40px;font-weight:700;letter-spacing:.26em;color:${INK.haze};line-height:1">${code}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>`,
      para(
        `Good for <strong style="color:${INK.haze}">20 minutes</strong>. After that you&rsquo;re set &mdash; one vote a day for the rest of the competition, no email needed.`,
      ),
      /*
       * The rule, stated to the one person who can still choose to follow it.
       *
       * It is on the front page already, but nobody reads the front page at
       * the moment they are deciding whether a second address would work.
       * This email is that moment, so this is where it belongs. Worded to
       * match the site exactly: the votes come out of the count, and organized
       * attempts cost the DJ — which is the part that actually stops people,
       * because almost everyone doing it believes they are helping.
       */
      note(
        "One person, one vote, one day",
        `Voting from more than one email address on the same device or connection is detected automatically and flagged. Those votes are <strong style="color:${INK.gold}">removed from the final count</strong>, and organized attempts can <strong style="color:${INK.gold}">disqualify the DJ they were cast for</strong>, whether or not they knew about it.<br/><br/>Keep it to one vote a day from this address and your DJ&rsquo;s count is safe. Ten friends voting once each beats one friend voting ten times.`,
      ),
      para(
        `<span style="color:${INK.boneDim};font-size:14px">Didn&rsquo;t ask for this? Ignore it and nothing happens.</span>`,
      ),
    ].join(""),
    {
      url: bannerUrl({ kicker: "Voting", title: "Lock it in", note: djName }, origin),
      alt: `Lock in your vote for ${djName}`,
    },
  );
}
