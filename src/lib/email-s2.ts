/**
 * The Season 2 email look.
 *
 * One dark card on black, the neon OPEN DECKS header picture on top, and
 * everything under it centered live text: a small pink label, one big white
 * headline, a few short lines, at most one neon button. Approved as a set of
 * four (sign-up receipt, voting code, drawn notice, announcement) and built
 * here once, so the four cannot drift apart.
 *
 * Email-safe on purpose: tables and inline styles only, the system sans stack
 * (no mail client loads a webfont), nothing essential inside the picture. The
 * header has alt text and the words under it say everything, so a message
 * read with images off loses the neon and nothing else.
 *
 * Every message is built from the same runs of words twice, once as HTML and
 * once as the plain-text part, so the two can never say different things.
 *
 * Pure string building: no database, no clock, no network. The send paths in
 * email.ts call these with whatever they read, and the tests call them with
 * fixed rows.
 */

import { BRAND } from "./brand.ts";
import { blocksToText, escapeHtml, plain, type Block, type Fact } from "./email-blocks.ts";

// The venue's details are placeholders here, filled in for whichever venue
// is sending, just before it goes (src/lib/brand.ts, brand-server.ts).
export const S2_SITE = BRAND.site;
export const S2_HEADER_URL = `${S2_SITE}/email/s2-header.jpg`;
export const S2_HEADER_ALT = `OPEN DECKS at ${BRAND.name}`;
export const S2_ADDRESS = BRAND.address;

export const S2_SANS =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
export const S2_MONO = "'SF Mono',SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

export const S2_INK = {
  page: "#000000",
  card: "#0c0809",
  border: "#3a1630",
  pink: "#ff3eb5",
  amber: "#ffb15c",
  bone: "#ede9df",
  dim: "#a8a49b",
  rule: "#2a2228",
  white: "#ffffff",
  pillBorder: "#ffd9ee",
  pillFill: "#140a10",
  pillText: "#fff3f9",
} as const;

// ------------------------------------------------------------------ runs

/**
 * A piece of a line. Strings are plain words; the objects are the only
 * emphasis the design uses: white bold for a name or a prize, amber bold for
 * the lead-in word ("Next:", "Voting:").
 */
export type Run = string | { strong: string } | { lead: string };
export type Line = { runs: Run[]; tone?: "main" | "dim"; size?: number };

function runHtml(run: Run): string {
  if (typeof run === "string") return escapeHtml(run);
  if ("strong" in run) {
    return `<strong style="color:${S2_INK.white};font-weight:700">${escapeHtml(run.strong)}</strong>`;
  }
  return `<strong style="color:${S2_INK.amber};font-weight:700">${escapeHtml(run.lead)}</strong>`;
}

function runText(run: Run): string {
  if (typeof run === "string") return run;
  return "strong" in run ? run.strong : run.lead;
}

export function lineText(line: Line): string {
  return line.runs.map(runText).join("");
}

// ------------------------------------------------------------------ pieces

const P = `margin:0;font-family:${S2_SANS};text-align:center`;

export function s2Label(text: string): string {
  return `<p style="${P};margin:0 0 8px;font-size:11px;line-height:1.4;font-weight:700;letter-spacing:.28em;text-transform:uppercase;color:${S2_INK.pink}">${escapeHtml(text)}</p>`;
}

export function s2Headline(html: string, size = 30): string {
  return `<h1 style="${P};font-size:${size}px;line-height:1.1;font-weight:800;letter-spacing:-.01em;text-transform:uppercase;color:${S2_INK.white};word-break:break-word">${html}</h1>`;
}

export function s2Para(html: string, tone: "main" | "dim" = "main", size?: number): string {
  const px = size ?? (tone === "dim" ? 14 : 16);
  return `<p style="${P};margin:14px 0 0;font-size:${px}px;line-height:1.55;color:${tone === "dim" ? S2_INK.dim : S2_INK.bone}">${html}</p>`;
}

export function s2Line(line: Line): string {
  return s2Para(line.runs.map(runHtml).join(""), line.tone, line.size);
}

/** The one thing to tap: a neon pill. */
export function s2Pill(label: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:26px auto 0;border-collapse:separate">
  <tr>
    <td align="center" bgcolor="${S2_INK.pillFill}" style="border:2px solid ${S2_INK.pillBorder};border-radius:999px;background:${S2_INK.pillFill};box-shadow:0 0 18px rgba(255,62,181,.6)">
      <a href="${escapeHtml(url)}" style="display:inline-block;padding:15px 34px;font-family:${S2_SANS};font-size:13px;line-height:1.2;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:${S2_INK.pillText};text-decoration:none">${escapeHtml(label)}</a>
    </td>
  </tr>
</table>`;
}

/**
 * The voting code, as live text in a box. Never in a picture: it has to read
 * with images off, copy with a long-press, and a 0 must not pass for an O.
 */
export function s2Code(code: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:22px auto 0;border-collapse:separate">
  <tr>
    <td align="center" bgcolor="${S2_INK.pillFill}" style="border:2px solid ${S2_INK.pink};border-radius:16px;padding:16px 22px 16px 30px;background:${S2_INK.pillFill}">
      <span style="font-family:${S2_MONO};font-size:40px;line-height:1;font-weight:700;letter-spacing:.32em;color:${S2_INK.white}">${escapeHtml(code)}</span>
    </td>
  </tr>
</table>`;
}

/** A thin rule, for a break inside a longer message. */
export function s2Rule(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 0"><tr><td style="height:1px;line-height:1px;font-size:1px;background:${S2_INK.rule}">&nbsp;</td></tr></table>`;
}

/** A round portrait under the headline, for letters about one competitor. */
export function s2Portrait(src: string, alt: string, size = 150): string {
  return `<img src="${escapeHtml(src)}" width="${size}" height="${size}" alt="${escapeHtml(alt)}" style="display:block;width:${size}px;height:${size}px;max-width:${size}px;object-fit:cover;border:2px solid ${S2_INK.pink};border-radius:${size}px;margin:22px auto 0;outline:none;text-decoration:none" />`;
}

/** Hidden, but it is the line an inbox list shows after the subject. */
function preheaderHtml(text: string): string {
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:${S2_INK.page}">${escapeHtml(text)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>`;
}

// ------------------------------------------------------------------ the shell

export type ShellOptions = {
  /** The middle of the card, already rendered. */
  inner: string;
  preheader?: string;
  /** Small grey line above the site link ("Didn't ask for this? Ignore it."). */
  footNote?: string;
  /** Marketing mail only. Renders the unsubscribe line exactly as before. */
  unsubscribeUrl?: string | null;
  /** The header picture. Overridable only for local renders. */
  headerUrl?: string;
  title?: string;
};

export function s2Shell({
  inner,
  preheader,
  footNote,
  unsubscribeUrl,
  headerUrl = S2_HEADER_URL,
  title = "OPEN DECKS",
}: ShellOptions): string {
  const foot = [
    footNote
      ? `<p style="${P};margin:0 0 14px;font-size:12px;line-height:1.6;color:${S2_INK.dim}">${escapeHtml(footNote)}</p>`
      : "",
    unsubscribeUrl
      ? `<p style="${P};margin:0 0 14px;font-size:12px;line-height:1.6;color:${S2_INK.dim}">Don't want these? <a href="${escapeHtml(unsubscribeUrl)}" style="color:${S2_INK.dim};text-decoration:underline">Unsubscribe</a>.</p>`
      : "",
    `<p style="${P};font-size:12px;line-height:1.6;color:${S2_INK.dim}"><a href="${S2_SITE}" style="color:${S2_INK.amber};text-decoration:none;font-weight:700">${BRAND.host}</a><br/>${escapeHtml(S2_ADDRESS)}</p>`,
  ].join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="dark" />
<meta name="supported-color-schemes" content="dark" />
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${S2_INK.page}">
${preheader ? preheaderHtml(preheader) : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${S2_INK.page}" style="background:${S2_INK.page};margin:0;padding:0">
  <tr>
    <td align="center" style="padding:28px 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${S2_INK.card}" style="max-width:520px;background:${S2_INK.card};border:1px solid ${S2_INK.border};border-radius:18px;border-collapse:separate">
        <tr>
          <td align="center" style="padding:0;border-radius:18px 18px 0 0;font-family:${S2_SANS};font-size:22px;font-weight:800;letter-spacing:.08em;color:${S2_INK.pink}">
            <img src="${escapeHtml(headerUrl)}" width="520" alt="${S2_HEADER_ALT}" style="display:block;width:100%;max-width:520px;height:auto;border:0;outline:none;text-decoration:none;border-radius:18px 18px 0 0;font-family:${S2_SANS};font-size:22px;font-weight:800;color:${S2_INK.pink};text-align:center" />
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:30px 34px 6px;text-align:center">
            ${inner}
          </td>
        </tr>
        <tr>
          <td style="padding:30px 34px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="height:1px;line-height:1px;font-size:1px;background:${S2_INK.rule}">&nbsp;</td></tr></table></td>
        </tr>
        <tr>
          <td align="center" style="padding:16px 34px 26px;text-align:center">
            ${foot}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** The footer, as the plain-text part has it. */
function footerText(opts: { footNote?: string; unsubscribeUrl?: string | null }): string[] {
  return [
    ...(opts.footNote ? ["", opts.footNote] : []),
    "",
    BRAND.host,
    S2_ADDRESS,
    ...(opts.unsubscribeUrl ? ["", `Unsubscribe: ${opts.unsubscribeUrl}`] : []),
  ];
}

export type S2Email = { subject: string; html: string; text: string };

// ------------------------------------------------------------------ dates

/**
 * "Fri Nov 6, 12 PM": a Denver wall-clock time, short. Minutes only when they
 * are not :00, so a noon window does not read as a timestamp.
 */
export function denverShort(iso: string | Date): string {
  const at = typeof iso === "string" ? new Date(iso) : iso;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const minute = get("minute");
  const time = `${get("hour")}${minute && minute !== "00" ? `:${minute}` : ""} ${get("dayPeriod").toUpperCase()}`;
  return `${get("weekday")} ${get("month")} ${get("day")}, ${time}`;
}

/** "Fri Nov 6, 12 PM to Mon Nov 9, 12 PM". */
export function votingWindowText(opensAt: string, closesAt: string): string {
  return `${denverShort(opensAt)} to ${denverShort(closesAt)}`;
}

// ------------------------------------------------------------------ messages

/** A ready-made piece (a table, a callout) with its own plain-text version. */
type RawBlock = { html: string; text: string };
const isRaw = (l: Line | RawBlock): l is RawBlock => "html" in l;

function build(
  subject: string,
  parts: { label: string; headline?: string; lines: (Line | RawBlock)[]; button?: { label: string; url: string } | null },
  shell: Omit<ShellOptions, "inner" | "title"> = {},
): S2Email {
  const inner = [
    s2Label(parts.label),
    parts.headline ? s2Headline(escapeHtml(parts.headline)) : "",
    ...parts.lines.map((l) => (isRaw(l) ? l.html : s2Line(l))),
    parts.button ? s2Pill(parts.button.label, parts.button.url) : "",
  ].join("");
  const text = [
    parts.label.toUpperCase(),
    ...(parts.headline ? [parts.headline] : []),
    "",
    ...parts.lines.flatMap((l) => [isRaw(l) ? l.text : lineText(l), ""]),
    ...(parts.button ? [`${parts.button.label}: ${parts.button.url}`] : []),
    ...footerText(shell),
  ];
  return {
    subject,
    html: s2Shell({ ...shell, inner, title: subject }),
    text: text.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  };
}

/** The next draw night, as the receipt needs it. */
export type NextDraw = { day: string; doors: string; last: boolean };

/** Receipt for a Season 2 sign-up. */
export function signupReceiptS2({
  stageName,
  version,
  prize,
  prizeTerms,
  nextDraw = null,
  subject,
  site = S2_SITE,
  headerUrl,
}: {
  stageName: string;
  version: string;
  /** Site copy s2.hero_prize, e.g. "6-Month Residency". */
  prize: string;
  /** Site copy s2.hero_prize_terms, e.g. "$6,000 payout at The Warehouse". */
  prizeTerms: string;
  nextDraw?: NextDraw | null;
  subject: string;
  site?: string;
  headerUrl?: string;
}): S2Email {
  const when = nextDraw
    ? `${nextDraw.last ? "the last draw night, " : "a draw night. "}${nextDraw.day} at ${BRAND.name}, doors ${nextDraw.doors}.`
    : `a draw night at ${BRAND.name}. Every date is on the calendar.`;
  const prizeLine: Line | null =
    prize.trim() || prizeTerms.trim()
      ? {
          tone: "dim",
          runs: [
            "Grand prize: ",
            { strong: prize.trim() },
            prizeTerms.trim() ? `, ${prizeTerms.trim()}.` : ".",
          ],
        }
      : null;
  return build(
    subject,
    {
      label: "You're in the hat",
      headline: stageName,
      lines: [
        { runs: [`Your entry and signed agreement (v${version}) are on file. Keep this email as your record.`] },
        { runs: [{ lead: "Next:" }, ` come to ${when} Names are only drawn from people in the room.`] },
        ...(prizeLine ? [prizeLine] : []),
      ],
      button: { label: "See Season 2", url: site },
    },
    {
      preheader: "Your entry and signed agreement are on file.",
      headerUrl,
    },
  );
}

/** The six-digit voting code. */
export function verificationS2({
  code,
  djName,
  headerUrl,
}: {
  code: string;
  djName: string;
  headerUrl?: string;
}): S2Email {
  const subject = `${code} is your OPEN DECKS voting code`;
  const lines: Line[] = [
    { runs: ["Enter it on the site to lock in your vote for ", { strong: djName }, ". It works for 20 minutes."] },
    {
      tone: "dim",
      size: 13,
      runs: [
        "After this you can vote once a day in one tap. One vote per person, per day: extra accounts are caught and those votes are removed.",
      ],
    },
  ];
  const footNote = "Didn't ask for this? Ignore it.";
  const inner = [s2Label("Your voting code"), s2Code(code), ...lines.map(s2Line)].join("");
  const text = [
    `Your OPEN DECKS voting code is ${code}.`,
    "",
    ...lines.flatMap((l) => [lineText(l), ""]),
    ...footerText({ footNote }),
  ];
  return {
    subject,
    html: s2Shell({
      inner,
      footNote,
      headerUrl,
      title: subject,
      preheader: `Enter it on the site to lock in your vote for ${djName}.`,
    }),
    text: text.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  };
}

/** Sent the moment a Season 2 entrant is drawn and goes on the board. */
export function drawnS2({
  stageName,
  opensAt,
  closesAt,
  link,
  headerUrl,
}: {
  stageName: string;
  opensAt: string | null;
  closesAt: string | null;
  /** Their kit page, or their profile when there is no kit token. */
  link: string;
  headerUrl?: string;
}): S2Email {
  const subject = `${stageName}, you're on the OPEN DECKS Season 2 board`;
  const window =
    opensAt && closesAt
      ? `${votingWindowText(opensAt, closesAt)} (Denver time).`
      : "dates coming soon, we'll email you.";
  return build(
    subject,
    {
      label: "You've been drawn",
      headline: stageName,
      lines: [
        { runs: ["You're on the board for Season 2. Your profile is live and your share posts are ready."] },
        { runs: [{ lead: "Voting:" }, ` ${window} One vote per person, per day. Send everyone your link.`] },
      ],
      button: { label: "Your page & posts", url: link },
    },
    { preheader: "Your profile is live and your share posts are ready.", headerUrl },
  );
}

// ------------------------------------------------------------------ voting week

/**
 * Where a DJ stands on their own draw night, for the voting-week emails.
 * Null when places aren't shown (ranks hidden in Settings, or the night still
 * level). Never a count. `night` is "Night 1" and so on.
 */
export type VotingPlace = { rank: number; of: number; tied: boolean; night?: string | null } | null;

/** "#3 of 11 on Night 1", or "tied for #3 of 11 on Night 1". */
export function placeText(place: NonNullable<VotingPlace>): string {
  return `${place.tied ? "tied for " : ""}#${place.rank} of ${place.of}${place.night ? ` on ${place.night}` : ""}`;
}

/** "the main page with the results", where the closed email points. */
export const S2_RESULTS_URL = `${S2_SITE}/#vote`;

/** "Your page & posts": the button on every email sent while voting runs. */
const KIT_BUTTON = "Your page & posts";

/** Sent the moment a drawn DJ's voting window opens. */
export function votingOpenS2({
  stageName,
  closesAt,
  link,
  headerUrl,
}: {
  stageName: string;
  closesAt: string;
  /** Their kit page, or their profile when there is no kit token. */
  link: string;
  headerUrl?: string;
}): S2Email {
  return build(
    `Voting's open, ${stageName}`,
    {
      label: "Voting is open",
      headline: "Go get your votes",
      lines: [
        {
          runs: [
            { strong: stageName },
            ", the clock is running. Everyone gets one vote a day, so post your link and ask people back tomorrow.",
          ],
        },
        { runs: [{ lead: "Closes:" }, ` ${denverShort(closesAt)}, Denver time.`] },
      ],
      button: { label: KIT_BUTTON, url: link },
    },
    { preheader: "Your share posts are ready to go.", headerUrl },
  );
}

/** The once-a-day nudge while voting runs, with their place when it means something. */
export function dailyReminderS2({
  day,
  days,
  closesAt,
  place,
  link,
  headerUrl,
}: {
  /** Which day of voting this is (the first reminder lands on day 2). */
  day: number;
  /** How many days voting runs. */
  days: number;
  closesAt: string;
  place: VotingPlace;
  link: string;
  headerUrl?: string;
}): S2Email {
  const ask = "Everyone who voted yesterday can vote again today. Ask them back, then find someone new.";
  const lines: Line[] = [
    { runs: [place?.rank === 1 && !place.tied ? `Top of the board, so hold on to it. ${ask}` : ask] },
    { runs: [{ lead: "Closes:" }, ` ${denverShort(closesAt)}, Denver time.`] },
  ];
  return build(
    `Day ${day} of ${days}: new day, new votes`,
    {
      label: `Voting · day ${day} of ${days}`,
      headline: place ? `You're ${placeText(place)} right now` : "Keep it going",
      lines,
      button: { label: KIT_BUTTON, url: link },
    },
    { preheader: "Your link still works. Use it.", headerUrl },
  );
}

/** The last call, a couple of hours before voting closes. */
export function finalHoursS2({
  hours,
  closesAt,
  place,
  link,
  headerUrl,
}: {
  hours: number;
  closesAt: string;
  place: VotingPlace;
  link: string;
  headerUrl?: string;
}): S2Email {
  const left = hours === 1 ? "1 hour left" : `${hours} hours left`;
  return build(
    `${left} to vote`,
    {
      label: "Last call",
      headline: left,
      lines: [
        ...(place
          ? [{ runs: ["You're ", { strong: placeText(place) }, " going into the final stretch."] } as Line]
          : []),
        {
          runs: [
            "Voting closes ",
            { strong: denverShort(closesAt) },
            ", Denver time. Anyone who hasn't voted today still can. One last push.",
          ],
        },
      ],
      button: { label: KIT_BUTTON, url: link },
    },
    { preheader: "Send your link one more time.", headerUrl },
  );
}

/** Voting has closed: their final place, and the button to the results. */
export function votingClosedS2({
  stageName,
  place,
  headerUrl,
}: {
  stageName: string;
  place: VotingPlace;
  headerUrl?: string;
}): S2Email {
  return build(
    `Voting's closed, ${stageName}`,
    {
      label: "Voting's closed",
      headline: place ? `You finished ${placeText(place)}` : "That's a wrap",
      lines: [
        { runs: ["Thank you for every share and every ask. The final board is up on the site now."] },
        {
          runs: [
            { lead: "You're through to the Knockouts." },
            " Every DJ drawn plays one battle, head to head, and the judges pick the winner. Your result on your night helps set your seed.",
          ],
        },
        {
          runs: [
            { lead: "You don't need to come to the rest of the Open Decks nights." },
            " You're welcome to come and cheer, but you're not required.",
          ],
        },
        {
          runs: [
            { lead: "Keep an eye on your email and the site." },
            " Your Knockout night date and who you're up against come by email once every Open Decks night is done.",
          ],
        },
      ],
      button: { label: "See the results", url: S2_RESULTS_URL },
    },
    { preheader: "You're through to the Knockouts.", headerUrl },
  );
}

// ------------------------------------------------------------------ knockout nights ("challenger" internally)

/** Where every Season 2 night is, in one line for a letter. */
export const S2_VENUE_LINE = BRAND.venueLine;

/** The public Knockouts schedule. */
export const S2_CHALLENGERS_URL = `${S2_SITE}/knockouts`;

/** "Wednesday, Nov 25": a night's date written out, in Denver. */
export function denverLongDay(iso: string | Date): string {
  const at = typeof iso === "string" ? new Date(iso) : iso;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")}, ${get("month")} ${get("day")}`;
}

/** "8 PM", or "8:30 PM", in Denver. */
export function denverTime(iso: string | Date): string {
  return denverShort(iso).split(", ").at(-1) ?? "";
}

/** One DJ's Knockout battle, as the letters need it. */
export type BattleLetter = {
  stageName: string;
  seed: number;
  opponentName: string;
  opponentSeed: number;
  /**
   * The three-way battle only (the three lowest seeds of an odd field): their
   * other opponent. Null or absent for a battle of two.
   */
  secondOpponent?: { name: string; seed: number } | null;
  /** The night's start (ISO); its date is written out from this. */
  startsAt: string;
  /** Doors (ISO), the time to be there by. Falls back to the start. */
  doorsAt: string | null;
  headerUrl?: string;
};

/** "#72 KALEIDO", or "#72 KALEIDO and #73 JDAWG" in the three-way. */
function againstText(l: BattleLetter): string {
  const first = `#${l.opponentSeed} ${l.opponentName}`;
  return l.secondOpponent ? `${first} and #${l.secondOpponent.seed} ${l.secondOpponent.name}` : first;
}

/** "KALEIDO", or "KALEIDO and JDAWG" in the three-way. */
function againstNames(l: BattleLetter): string {
  return l.secondOpponent ? `${l.opponentName} and ${l.secondOpponent.name}` : l.opponentName;
}

/** Door tickets on a Knockout night: 2 points each (migration 0053). */
const BRING_YOUR_PEOPLE: Line = {
  runs: [
    { lead: "Bring your people:" },
    " have them give your name at the door on their ticket. Each ticket is 2 points on top of the judges' score.",
  ],
};

function battleLines(l: BattleLetter): Line[] {
  const day = denverLongDay(l.startsAt);
  const doors = denverTime(l.doorsAt ?? l.startsAt);
  const starts = denverTime(l.startsAt);
  const yourBattle: Line = l.secondOpponent
    ? {
        runs: [
          { lead: "Your battle:" },
          ` you're seed #${l.seed}, in a three-way battle against `,
          { strong: againstText(l) },
          ". All three of you play, the judges pick one winner, and only that DJ goes through.",
        ],
      }
    : {
        runs: [
          { lead: "Your battle:" },
          ` you're seed #${l.seed}, up against `,
          { strong: againstText(l) },
          ". One battle, head to head, and the judges pick the winner.",
        ],
      };
  return [
    {
      runs: [
        { lead: "When:" },
        ` ${day}. Be there by ${doors}, when doors open, and check in at the door.${starts !== doors ? ` The battles start at ${starts}.` : ""}`,
      ],
    },
    { runs: [{ lead: "Where:" }, ` ${S2_VENUE_LINE}.`] },
    yourBattle,
    { runs: ["Win and you're through to the Quarter Finals. Lose and your Season 2 run ends that night."] },
    BRING_YOUR_PEOPLE,
    {
      tone: "dim",
      runs: ["Can't make it? Reply to this email straight away."],
    },
  ];
}

/**
 * Season 2's Knockout schedule was declared final on Dec 9, 2026: a change
 * email for a battle up to the last Knockout night (Wed Dec 16) says so.
 */
const FINAL_SCHEDULE_THROUGH = Date.parse("2026-12-17T07:00:00Z");

/**
 * "Your Knockout battle": sent to each DJ in a battle once the schedule is
 * confirmed. With `moved`, the corrected version after their night or
 * opponent changed, which says plainly that it replaces the first.
 */
export function challengerBattleS2(l: BattleLetter & { moved?: boolean }): S2Email {
  const day = denverLongDay(l.startsAt);
  const doors = denverTime(l.doorsAt ?? l.startsAt);
  return build(
    l.moved ? `Change: your Knockout battle is now ${day}` : `Your Knockout battle: ${day}`,
    {
      label: l.moved ? "Your battle moved" : "Your Knockout battle",
      headline: `${l.stageName} vs ${l.secondOpponent ? `${l.opponentName} vs ${l.secondOpponent.name}` : l.opponentName}`,
      lines: [
        ...(l.moved
          ? [
              {
                runs: [
                  { lead: "This replaces our earlier email." } as Run,
                  " Your Knockout battle has changed, and the details below are the ones that count.",
                ],
              },
              ...(Date.parse(l.startsAt) < FINAL_SCHEDULE_THROUGH
                ? [
                    {
                      runs: [
                        { lead: "This is the final schedule." } as Run,
                        " There will be no more changes to the Knockout battles this week or next.",
                      ],
                    },
                  ]
                : []),
            ]
          : []),
        ...battleLines(l),
      ],
      button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
    },
    {
      preheader: `${day}, be there by ${doors}. You vs ${againstText(l)}${l.secondOpponent ? ", a three-way battle" : ""}.`,
      headerUrl: l.headerUrl,
    },
  );
}

/**
 * A bye: no battle; straight through to the Quarter Finals, with their date
 * when it is on the calendar. Byes were dropped (migration 0052: an odd
 * field's three lowest seeds play a three-way instead), so this only goes to
 * a bye row left from before then.
 */
export function challengerByeS2({
  stageName,
  seed,
  knockoutStartsAt,
  moved = false,
  headerUrl,
}: {
  stageName: string;
  seed: number;
  knockoutStartsAt: string | null;
  moved?: boolean;
  headerUrl?: string;
}): S2Email {
  const next = knockoutStartsAt
    ? ` the Quarter Finals, ${denverLongDay(knockoutStartsAt)}, at ${BRAND.name}. We'll email you the details before then.`
    : " the Quarter Finals. We'll email you the date as soon as it's set.";
  return build(
    "You're straight through to the Quarter Finals",
    {
      label: moved ? "Your Knockouts changed" : "Knockouts: you have a bye",
      headline: stageName,
      lines: [
        ...(moved
          ? [{ runs: [{ lead: "This replaces our earlier email." } as Run, " Here's where you stand now."] }]
          : []),
        {
          runs: [
            `You're seed #${seed}, and you have a bye: no battle for you, `,
            { strong: "you're straight through to the Quarter Finals" },
            ".",
          ],
        },
        { runs: [{ lead: "Next:" }, next] },
        { tone: "dim", runs: ["You're welcome at the Knockout nights, but you don't have to be there."] },
      ],
      button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
    },
    { preheader: "No battle for you: you go straight through.", headerUrl },
  );
}

/**
 * Marked out of the Knockouts (didn't show, disqualified), sent once
 * "Publish changes" makes it final. `startsAt` is the night of the battle they missed.
 */
export function challengerOutS2({
  stageName,
  startsAt,
  headerUrl,
}: {
  stageName: string;
  startsAt: string | null;
  headerUrl?: string;
}): S2Email {
  return build(
    `Your Knockout battle, ${stageName}`,
    {
      label: "Knockouts: your result",
      headline: "Your Knockouts have ended",
      lines: [
        {
          runs: [
            startsAt
              ? `You've been marked out of the Knockouts (your battle was on ${denverLongDay(startsAt)}), so your Season 2 run ends here.`
              : "You've been marked out of the Knockouts, so your Season 2 run ends here.",
          ],
        },
        { runs: ["Thank you for stepping up to play, and for being part of OPEN DECKS Season 2."] },
        { runs: [{ lead: "We'd love to see you back next season." }] },
        {
          runs: [
            { lead: "Come and support the rest of Season 2." },
            " The remaining nights are on the website, and you're always welcome in the room.",
          ],
        },
      ],
      button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
    },
    { preheader: "Thank you for being part of Season 2.", headerUrl },
  );
}

/**
 * Taken off their battle onto the waiting list for a new night, sent once
 * "Publish changes" makes it final. Their new night comes in its own email.
 */
export function challengerWaitingS2({ stageName, headerUrl }: { stageName: string; headerUrl?: string }): S2Email {
  return build(
    "Your Knockout battle is changing",
    {
      label: "Your Knockouts changed",
      headline: stageName,
      lines: [
        { runs: [{ lead: "This replaces our earlier email." } as Run, " Your Knockout battle isn't going ahead as planned."] },
        {
          runs: [
            "You're still in. You're on the ",
            { strong: "waiting list for a new night" },
            ", and we'll email you your night and opponent as soon as they're set.",
          ],
        },
      ],
      button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
    },
    { preheader: "You're still in: your new night is on its way.", headerUrl },
  );
}

/** "Knockout night reminder": 10 AM on the day of their battle. */
export function challengerReminderS2(l: BattleLetter): S2Email {
  const doors = denverTime(l.doorsAt ?? l.startsAt);
  return build(
    `Tonight: your Knockout battle vs ${againstNames(l)}`,
    {
      label: "Knockout night",
      headline: "Tonight's your battle",
      lines: [
        { runs: [{ lead: "Tonight:" }, ` ${denverLongDay(l.startsAt)}, ${S2_VENUE_LINE}.`] },
        { runs: [{ lead: "Be there by:" }, ` ${doors}, and check in at the door.`] },
        {
          runs: [
            { lead: "Your battle:" },
            ` #${l.seed} ${l.stageName} vs `,
            { strong: l.secondOpponent ? `#${l.opponentSeed} ${l.opponentName} vs #${l.secondOpponent.seed} ${l.secondOpponent.name}` : againstText(l) },
            l.secondOpponent ? ". A three-way battle: the judges pick one winner of the three." : ". The judges pick the winner.",
          ],
        },
        BRING_YOUR_PEOPLE,
        { tone: "dim", runs: ["Running late or can't make it? Reply to this email now."] },
      ],
      button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
    },
    { preheader: `Be there by ${doors}. You vs ${againstText(l)}.`, headerUrl: l.headerUrl },
  );
}

/** One DJ's published Knockout result, as the result letter needs it. */
export type ResultLetter = {
  stageName: string;
  /** They won: through to the Quarter Finals. */
  through: boolean;
  /** Everyone else in the battle: one name, or two in the three-way. */
  opponents: string[];
  winnerName: string;
  /** Their Knockout night's start (ISO), for its date. */
  startsAt: string;
  /**
   * Every DJ's points, winner first ("GRVF: judges 20 + 3 door tickets (+6) =
   * 26 points"). Empty when the judges' totals weren't entered.
   */
  scores: string[];
  /** The same as table rows, winner first. Empty when no totals were entered. */
  rows?: ScoreTableRow[];
  /** They lost, and the judges saved them: through to the Quarter Finals too. */
  saved?: boolean;
  /** The Quarter Finals night, when it's on the calendar. Winners and saves only. */
  quarterFinal?: { startsAt: string; doorsAt: string | null } | null;
  headerUrl?: string;
};

/** One DJ's points in a published battle (as ScoreRow in s2-challengers). */
export type ScoreTableRow = { name: string; judges: number; tickets: number; door: number; total: number; won: boolean };

const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/**
 * The battle's points as a small table: DJ, judges, door tickets, total, the
 * winner's row lit up. Falls back to plain lines when only the strings exist.
 */
function scoreBlocks(scores: string[], rows: ScoreTableRow[] = []): (Line | RawBlock)[] {
  if (rows.length) return [s2ScoreTable(rows)];
  if (!scores.length) return [];
  return [
    { runs: [{ lead: "The scores:" }, " the judges' total, plus 2 points for each door ticket."] },
    ...scores.map((s): Line => ({ tone: "dim", runs: [s] })),
  ];
}

export function s2ScoreTable(rows: ScoreTableRow[]): RawBlock {
  const th = `padding:0 8px 8px;font-family:${S2_SANS};font-size:10px;line-height:1.2;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:${S2_INK.dim}`;
  const td = `padding:12px 8px;font-family:${S2_SANS};font-size:15px;line-height:1.3;border-top:1px solid ${S2_INK.rule}`;
  const body = rows
    .map((r) => {
      const ink = r.won ? S2_INK.white : S2_INK.bone;
      const bg = r.won ? "background:#1d0a16;" : "";
      const door = r.tickets
        ? `+${num(r.door)}<br><span style="font-size:11px;color:${S2_INK.dim}">${r.tickets} ticket${r.tickets === 1 ? "" : "s"}</span>`
        : `<span style="color:${S2_INK.dim}">0</span>`;
      return `<tr>
    <td align="left" style="${td};${bg}color:${ink};font-weight:${r.won ? 800 : 500}">${escapeHtml(r.name)}${
      r.won ? `<br><span style="font-size:10px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:${S2_INK.pink}">Winner</span>` : ""
    }</td>
    <td align="center" style="${td};${bg}color:${ink}">${num(r.judges)}</td>
    <td align="center" style="${td};${bg}color:${ink}">${door}</td>
    <td align="right" style="${td};${bg}font-family:${S2_MONO};font-size:20px;font-weight:800;color:${r.won ? S2_INK.pink : S2_INK.bone}">${num(r.total)}</td>
  </tr>`;
    })
    .join("");
  const html = `<p style="${P};margin:22px 0 10px;font-size:11px;line-height:1.4;font-weight:700;letter-spacing:.28em;text-transform:uppercase;color:${S2_INK.amber}">The scores</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${S2_INK.border};border-radius:14px">
  <tr>
    <th align="left" style="${th};padding-top:12px">DJ</th>
    <th align="center" style="${th};padding-top:12px">Judges</th>
    <th align="center" style="${th};padding-top:12px">Door</th>
    <th align="right" style="${th};padding-top:12px">Points</th>
  </tr>
  ${body}
</table>
<p style="${P};margin:8px 0 0;font-size:12px;line-height:1.5;color:${S2_INK.dim}">Points are the judges' total plus 2 for every door ticket.</p>`;
  const text = [
    "THE SCORES",
    ...rows.map(
      (r) =>
        `${r.won ? "WINNER " : ""}${r.name}: judges ${num(r.judges)}${
          r.tickets ? ` + ${r.tickets} door ticket${r.tickets === 1 ? "" : "s"} (+${num(r.door)}) = ${num(r.total)}` : ""
        } points`,
    ),
    "Points are the judges' total plus 2 for every door ticket.",
  ].join("\n");
  return { html, text };
}

/** A boxed warning that can't be missed: "Attending is mandatory". */
function s2Mandatory(title: string, body: string): RawBlock {
  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;border-collapse:separate">
  <tr>
    <td align="center" bgcolor="#1d0a16" style="border:2px solid ${S2_INK.pink};border-radius:16px;padding:18px 18px;background:#1d0a16;box-shadow:0 0 18px rgba(255,62,181,.35)">
      <p style="${P};font-size:20px;line-height:1.2;font-weight:800;letter-spacing:.02em;text-transform:uppercase;color:${S2_INK.white}">${escapeHtml(title)}</p>
      <p style="${P};margin:8px 0 0;font-size:15px;line-height:1.5;color:${S2_INK.bone}">${escapeHtml(body)}</p>
    </td>
  </tr>
</table>`;
  return { html, text: `${title}.\n${body}` };
}

/**
 * "Knockout result": an hour after their Knockout night's results are
 * published, to everyone who played. The winner hears they're through to the
 * Quarter Finals (the date when it's set) and that they have to be there;
 * everyone else gets a thank-you and an invitation back.
 */
export function challengerResultS2(l: ResultLetter): S2Email {
  const day = denverLongDay(l.startsAt);
  const three = l.opponents.length > 1;
  const names = l.opponents.join(" and ");
  if (l.through) {
    const qf = l.quarterFinal;
    return build(
      `You're through to the Quarter Finals, ${l.stageName}`,
      {
        label: "Knockouts: you won",
        headline: "You're through to the Quarter Finals",
        lines: [
          {
            runs: [
              three
                ? `Congratulations. You won your three-way battle against ${names} on ${day}.`
                : `Congratulations. You beat ${names} in your Knockout battle on ${day}.`,
              " You're through to the ",
              { strong: "Quarter Finals" },
              ".",
            ],
          },
          ...scoreBlocks(l.scores, l.rows),
          s2Mandatory(
            "Attending is mandatory",
            qf
              ? `You must be at the Quarter Finals on ${denverLongDay(qf.startsAt)} at ${S2_VENUE_LINE}, by ${denverTime(qf.doorsAt ?? qf.startsAt)}. If you're not there, you're out of the competition.`
              : "You must be at the Quarter Finals. The date is on its way. If you're not there, you're out of the competition.",
          ),
          {
            runs: [
              { lead: "Keep an eye on your email and the website." },
              " The details are coming: how many go through, who's judging and the timings.",
            ],
          },
        ],
        button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
      },
      { preheader: "Congratulations. Attending the Quarter Finals is mandatory.", headerUrl: l.headerUrl },
    );
  }
  if (l.saved) {
    const qf = l.quarterFinal;
    return build(
      `You've been saved, ${l.stageName}`,
      {
        label: "Knockouts: saved by the judges",
        headline: "The judges saved you",
        lines: [
          {
            runs: [
              three
                ? `${l.winnerName} won your three-way battle on ${day}, but the judges have `
                : `${l.winnerName} won your Knockout battle on ${day}, but the judges have `,
              { strong: "saved" },
              " you. You're through to the ",
              { strong: "Quarter Finals" },
              ".",
            ],
          },
          { runs: [`The battle's result stands: ${l.winnerName} won it. You're going through alongside.`] },
          ...scoreBlocks(l.scores, l.rows),
          s2Mandatory(
            "Attending is mandatory",
            qf
              ? `You must be at the Quarter Finals on ${denverLongDay(qf.startsAt)} at ${S2_VENUE_LINE}, by ${denverTime(qf.doorsAt ?? qf.startsAt)}. If you're not there, you're out of the competition.`
              : "You must be at the Quarter Finals. The date is on its way. If you're not there, you're out of the competition.",
          ),
          {
            runs: [
              { lead: "Keep an eye on your email and the website." },
              " The details are coming: how many go through, who's judging and the timings.",
            ],
          },
        ],
        button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
      },
      { preheader: "A second chance. Attending the Quarter Finals is mandatory.", headerUrl: l.headerUrl },
    );
  }
  return build(
    `Thank you for playing, ${l.stageName}`,
    {
      label: "Knockouts: your result",
      headline: "Thank you for playing",
      lines: [
        {
          runs: [
            three
              ? `${l.winnerName} won your three-way battle on ${day}, so your Season 2 run ends here.`
              : `${l.winnerName} won your Knockout battle on ${day}, so your Season 2 run ends here.`,
          ],
        },
        ...scoreBlocks(l.scores, l.rows),
        { runs: ["Thank you for stepping up to play, and for being part of OPEN DECKS Season 2."] },
        { runs: [{ lead: "We'd love to see you back next season." }] },
        {
          runs: [
            { lead: "Come and support the rest of Season 2." },
            " The remaining nights are on the website, and you're always welcome in the room.",
          ],
        },
      ],
      button: { label: "See the Knockouts", url: S2_CHALLENGERS_URL },
    },
    { preheader: "Thank you for being part of Season 2.", headerUrl: l.headerUrl },
  );
}

// ------------------------------------------------------------------ draw-night mornings

/**
 * "Still in the hat": the morning of every Open Decks night but the first, to
 * everyone still waiting to be drawn. On the last one, it says so.
 */
export function stillInHatS2({
  stageName,
  startsAt,
  doorsAt,
  last,
  headerUrl,
}: {
  stageName: string;
  startsAt: string;
  doorsAt: string | null;
  /** The last Open Decks night on the calendar. */
  last: boolean;
  headerUrl?: string;
}): S2Email {
  const day = denverLongDay(startsAt);
  const doors = denverTime(doorsAt ?? startsAt);
  return build(
    last ? "Last draw night tonight: your name's still in the hat" : "Tonight: your name's still in the hat",
    {
      label: last ? "Last draw night" : "Still in the hat",
      headline: stageName,
      lines: [
        { runs: ["Your name is still in the hat for OPEN DECKS Season 2."] },
        { runs: [{ lead: "Tonight:" }, ` ${day} at ${S2_VENUE_LINE}. Doors ${doors}.`] },
        {
          runs: [
            "Check in at the door and you have another chance to be drawn. ",
            { strong: "You have to be in the room to be picked." },
          ],
        },
        ...(last
          ? [
              {
                runs: [
                  { lead: "Last chance:" } as Run,
                  " this is the last draw night of Season 2. After tonight, no more names come out of the hat.",
                ],
              },
            ]
          : []),
      ],
      button: { label: "See Season 2", url: S2_SITE },
    },
    { preheader: last ? "Last chance to be drawn: check in at the door tonight." : `Check in at the door tonight, doors ${doors}.`, headerUrl },
  );
}

/**
 * "You're in the hat": the same morning, to someone who signed up since the
 * last Open Decks night. They haven't been to a draw yet, so "still" would be
 * wrong: it welcomes them and says how tonight works.
 */
export function newInHatS2({
  stageName,
  startsAt,
  doorsAt,
  last,
  headerUrl,
}: {
  stageName: string;
  startsAt: string;
  doorsAt: string | null;
  last: boolean;
  headerUrl?: string;
}): S2Email {
  const day = denverLongDay(startsAt);
  const doors = denverTime(doorsAt ?? startsAt);
  return build(
    last ? "Last draw night tonight: you're in the hat" : "Tonight: you're in the hat",
    {
      label: last ? "Last draw night" : "You're in the hat",
      headline: stageName,
      lines: [
        { runs: ["Thanks for signing up for OPEN DECKS Season 2. Your name is in the hat."] },
        { runs: [{ lead: "Tonight:" }, ` ${day} at ${S2_VENUE_LINE}. Doors ${doors}.`] },
        {
          runs: [
            "Check in at the door and you're in tonight's draw. ",
            { strong: "You have to be in the room to be picked." },
          ],
        },
        {
          runs: [
            { lead: "Bring:" } as Run,
            " we play on an AlphaTheta XDJ-AZ, so bring your USB, or your laptop and stand. If you're drawn, expect 10 to 15 minutes.",
          ],
        },
        ...(last
          ? [
              {
                runs: [
                  { lead: "Last chance:" } as Run,
                  " this is the last draw night of Season 2. After tonight, no more names come out of the hat.",
                ],
              },
            ]
          : []),
      ],
      button: { label: "Read the FAQ", url: `${S2_SITE}/faq` },
    },
    { preheader: last ? "The last draw night: check in at the door tonight." : `Check in at the door tonight, doors ${doors}.`, headerUrl },
  );
}

/**
 * "You don't need to come tonight": the morning of an Open Decks night, to
 * every DJ drawn on an earlier one and still in. They're through to the
 * Knockouts; their next date comes by email and on the site.
 */
export function noNeedTonightS2({
  stageName,
  startsAt,
  headerUrl,
}: {
  stageName: string;
  startsAt: string;
  headerUrl?: string;
}): S2Email {
  return build(
    `No need to come tonight, ${stageName}`,
    {
      label: "You're through",
      headline: "No need to come tonight",
      lines: [
        {
          runs: [
            `You don't need to be at tonight's Open Decks night (${denverLongDay(startsAt)}). You've already been drawn, so `,
            { strong: "you're through to the Knockouts" },
            ". You're welcome to come and cheer, of course.",
          ],
        },
        { runs: [{ lead: "What's next:" }, " every drawn DJ plays one battle on a Knockout night, head to head, and the judges decide."] },
        {
          runs: [
            { lead: "Your next date:" },
            " the night you need to be there will be emailed to you and shown on the website soon. Keep an eye on your inbox and the site.",
          ],
        },
      ],
      button: { label: "How the Knockouts work", url: S2_CHALLENGERS_URL },
    },
    { preheader: "You're through to the Knockouts. Your next date is coming soon.", headerUrl },
  );
}

// ------------------------------------------------------------------ voters

/** "Mon 12 PM": a Denver weekday and time, for a voter's reminder. */
export function denverWeekdayTime(iso: string | Date): string {
  const short = denverShort(iso); // "Mon Nov 9, 12 PM"
  return `${short.split(" ")[0]} ${short.split(", ").at(-1)}`;
}

/** The voter reminder's button: the vote on the main page. */
export const S2_VOTE_URL = `${S2_SITE}/#vote`;

/**
 * The once-a-day reminder to a voter who ticked the box (voter-reminders.ts).
 *
 * Marketing mail: always carries the unsubscribe line, and the send adds the
 * one-click List-Unsubscribe headers, exactly like a campaign. No DJ names:
 * the voter may have voted for anyone, and it is their vote, not a DJ's ask.
 */
export function voterReminderS2({
  night,
  closesAt,
  today,
  link = S2_VOTE_URL,
  unsubscribeUrl,
  headerUrl,
}: {
  /** The night's name as the board shows it: "Night 1". */
  night: string;
  closesAt: string;
  /** The Denver day it goes out (YYYY-MM-DD), to say "today" on the last day. */
  today?: string;
  /** The vote on the main page, with ?night= when two nights are open. */
  link?: string;
  unsubscribeUrl: string | null;
  headerUrl?: string;
}): S2Email {
  const closeDay = new Date(closesAt).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
  const closesToday = today === closeDay;
  const weekday = new Date(closesAt).toLocaleDateString("en-US", { timeZone: "America/Denver", weekday: "long" });
  const time = denverShort(closesAt).split(", ").at(-1) ?? "";
  return build(
    `Your vote is back: ${night} closes ${closesToday ? "today" : weekday}`,
    {
      label: "OPEN DECKS",
      headline: "Your vote is back",
      lines: [
        {
          runs: [
            "One vote a day. ",
            closesToday ? `${night} voting closes today at ${time}.` : `${night} voting closes ${denverWeekdayTime(closesAt)}.`,
          ],
        },
      ],
      button: { label: "Vote now", url: link },
    },
    {
      preheader: "Today's vote is waiting.",
      footNote: `You asked for voting reminders and OPEN DECKS news from ${BRAND.name} when you voted.`,
      unsubscribeUrl,
      headerUrl,
    },
  );
}

// ------------------------------------------------------------------ campaigns

/** `**bold**` in white and `[words](https://…)` in amber. Escapes first. */
export function inlineS2(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*]+?)\*\*/g, `<strong style="color:${S2_INK.white};font-weight:700">$1</strong>`)
    .replace(
      /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
      `<a href="$2" style="color:${S2_INK.amber};text-decoration:underline">$1</a>`,
    )
    // `[303-555-0100](tel:+13035550100)` taps to call, `(sms:…)` to text. Digits, dashes, a leading + only.
    .replace(
      /\[([^\]]+)\]\(((?:tel|sms):\+?[0-9-]{7,20})\)/g,
      `<a href="$2" style="color:${S2_INK.amber};text-decoration:underline">$1</a>`,
    )
    .replace(/\n/g, "<br/>");
}

function factsS2(rows: Fact[]): string {
  if (!rows.length) return "";
  const cells = rows
    .map(
      (row, i) => `<tr><td align="center" style="padding:12px 18px;text-align:center;${i > 0 ? `border-top:1px solid ${S2_INK.rule}` : ""}">
        <p style="${P};font-size:10px;line-height:1.4;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:${S2_INK.dim}">${escapeHtml(row.label)}</p>
        <p style="${P};margin:5px 0 0;font-size:16px;line-height:1.35;font-weight:700;color:${S2_INK.white}">${inlineS2(row.value)}</p>
      </td></tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0;border:1px solid ${S2_INK.border};border-radius:12px;border-collapse:separate">${cells}</table>`;
}

/** Composer blocks, in the Season 2 style. */
export function renderBlocksS2(blocks: Block[]): string {
  return blocks
    .map((block) => {
      switch (block.kind) {
        case "para":
          return s2Para(inlineS2(block.text));
        case "heading":
          return `<p style="${P};margin:26px 0 0;font-size:11px;line-height:1.4;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:${S2_INK.pink}">${escapeHtml(block.text)}</p>`;
        case "statement":
          return `<p style="${P};margin:24px 0 0;font-size:24px;line-height:1.15;font-weight:800;letter-spacing:-.01em;text-transform:uppercase;color:${S2_INK.white}">${inlineS2(block.text)}</p>`;
        case "facts":
          return factsS2(block.rows);
        case "fine":
          return s2Para(inlineS2(block.text), "dim", 13);
        case "alert":
          return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;border-collapse:separate"><tr><td align="center" bgcolor="#2a0b0b" style="border:2px solid #ff4d4d;border-radius:16px;padding:18px 18px;background:#2a0b0b;box-shadow:0 0 18px rgba(255,77,77,.35)"><p style="${P};font-size:13px;line-height:1.3;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#ff4d4d">&#9888; ${escapeHtml(block.title)}</p>${
            block.text ? `<p style="${P};margin:10px 0 0;font-size:16px;line-height:1.55;color:${S2_INK.bone}">${inlineS2(block.text)}</p>` : ""
          }</td></tr></table>`;
        case "mark":
          return s2Rule();
      }
    })
    .join("");
}

/**
 * Picks the label and headline for a composed message and takes the headline
 * out of the body so it is not said twice.
 *
 * The banner the old look drew as a picture becomes live text: its kicker is
 * the label and its title the headline. With no banner, the body's first
 * `# BIG LINE` is the headline, then the subject. A reply (banner: null) gets
 * no subject-as-headline: "Re: your message" in neon would read as a blast.
 */
/** Same words, ignoring case, punctuation and spacing: "Voting opens Friday!" = "VOTING OPENS FRIDAY". */
function sameWords(a: string, b: string): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return norm(a) === norm(b);
}

export function campaignParts({
  subject,
  blocks,
  banner,
}: {
  subject: string;
  blocks: Block[];
  banner?: { kicker?: string | null; title: string; note?: string | null } | null;
}): { label: string; headline: string | null; note: string | null; blocks: Block[] } {
  const label = banner?.kicker?.trim() || "Open Decks";
  const first = blocks.findIndex((b) => b.kind === "statement");
  if (banner?.title?.trim()) {
    const title = banner.title.trim();
    // A body that opens on the same big line would say it twice.
    const same = (b: Block) =>
      b.kind === "statement" && sameWords(plain(b.text), title);
    return {
      label,
      headline: title,
      note: banner.note?.trim() || null,
      blocks: first >= 0 && same(blocks[first]!) ? blocks.filter((_, i) => i !== first) : blocks,
    };
  }
  if (first >= 0) {
    const block = blocks[first] as { kind: "statement"; text: string };
    return {
      label,
      headline: plain(block.text),
      note: null,
      blocks: blocks.filter((_, i) => i !== first),
    };
  }
  return { label, headline: banner === null ? null : subject, note: null, blocks };
}

export function campaignHtmlS2({
  subject,
  preheader,
  blocks,
  cta,
  unsubscribeUrl,
  banner,
  photo,
  headerUrl,
}: {
  subject: string;
  preheader?: string;
  blocks: Block[];
  cta?: { label: string; url: string } | null;
  unsubscribeUrl?: string | null;
  banner?: { kicker?: string | null; title: string; note?: string | null } | null;
  photo?: { url: string; alt: string } | null;
  headerUrl?: string;
}): string {
  const parts = campaignParts({ subject, blocks, banner });
  const inner = [
    s2Label(parts.label),
    parts.headline ? s2Headline(escapeHtml(parts.headline)) : "",
    parts.note ? s2Para(escapeHtml(parts.note), "dim", 13) : "",
    photo ? s2Portrait(photo.url, photo.alt) : "",
    renderBlocksS2(parts.blocks),
    cta?.label && cta.url ? s2Pill(cta.label, cta.url) : "",
  ].join("");
  return s2Shell({ inner, preheader, unsubscribeUrl, headerUrl, title: subject });
}

/** The same composed message as plain text. */
export function campaignTextS2({
  subject,
  preheader,
  blocks,
  cta,
  unsubscribeUrl,
  banner,
}: {
  subject: string;
  preheader?: string;
  blocks: Block[];
  cta?: { label: string; url: string } | null;
  unsubscribeUrl?: string | null;
  banner?: { kicker?: string | null; title: string; note?: string | null } | null;
}): string {
  const parts = campaignParts({ subject, blocks, banner });
  return [
    ...(preheader ? [preheader, ""] : []),
    ...(parts.headline ? [parts.headline.toUpperCase(), ""] : []),
    ...(parts.note ? [parts.note, ""] : []),
    ...blocksToText(parts.blocks),
    ...(cta?.label && cta.url ? ["", `${cta.label}: ${cta.url}`] : []),
    ...footerText({ unsubscribeUrl }),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ------------------------------------------------------------------ admin to-do reminder

/** One job for the admin, as the reminder lists it. */
export type TodoLine = { title: string; detail: string; href: string; isNew: boolean; cta?: string };

/**
 * To the main admin: what needs doing on the site. Sent when a new job
 * appears, and once a morning while any is still open. One job: it is the
 * headline and the button goes straight to its page. Several: each with its
 * own link, the new ones marked, and the button opens the admin.
 */
export function adminTodoS2({ todos, site = S2_SITE }: { todos: TodoLine[]; site?: string }): S2Email {
  const fresh = todos.filter((t) => t.isNew);
  const one = todos.length === 1 ? todos[0]! : null;
  const subject = one
    ? `${one.isNew ? "To do" : "Reminder"}: ${one.title}`
    : fresh.length > 0
      ? `To do: ${fresh.length} new, ${todos.length} in all`
      : `Reminder: ${todos.length} things still need doing`;
  const footnote = {
    runs: ["You get this when something new needs doing, and once a morning while anything is left. Turn it off in Admin → Settings."],
    tone: "dim" as const,
  };
  return build(
    subject,
    one
      ? {
          label: one.isNew ? "OPEN DECKS · to do" : "OPEN DECKS · still to do",
          headline: one.title,
          lines: [{ runs: [one.detail] }, footnote],
          button: { label: one.cta ?? "Open the admin", url: `${site}${one.href}` },
        }
      : {
          label: fresh.length > 0 ? "OPEN DECKS · to do" : "OPEN DECKS · still to do",
          headline: `${todos.length} things need doing`,
          lines: [
            ...todos.map((t) => ({
              runs: [{ lead: `${t.isNew ? "New: " : ""}${t.title}.` }, ` ${t.detail} ${site}${t.href}`] as Run[],
            })),
            footnote,
          ],
          button: { label: "Open the admin", url: `${site}/admin` },
        },
    { preheader: one ? one.detail : (todos[0]?.title ?? "") },
  );
}

/** What happened yesterday and what's coming, for the morning email. */
export type DigestFacts = {
  yesterday: { signups: number; votes: number; emails: { name: string; count: number }[] };
  today: { tonight: string | null; emails: { name: string; count: number; time: string }[]; next: string | null };
};

/**
 * The main admin's morning email, every day from 9 AM: what needs doing (if
 * anything), what happened yesterday, and what's on today and next.
 */
export function adminDigestS2({
  todos,
  facts,
  site = S2_SITE,
}: {
  todos: TodoLine[];
  facts: DigestFacts;
  site?: string;
}): S2Email {
  const n = todos.length;
  const subject = `Good morning: ${n ? `${n} to do` : "nothing to do"}${facts.today.tonight ? ` · ${facts.today.tonight.split(",")[0]} tonight` : ""}`;
  const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const y = facts.yesterday;
  const lines: Line[] = [];

  lines.push({ runs: [{ lead: n ? "To do" : "To do: nothing." }, n ? "" : " The list on Home is clear."] });
  for (const t of todos) {
    lines.push({ runs: [{ strong: `${t.isNew ? "New: " : ""}${t.title}.` }, ` ${t.detail}${n > 1 ? ` ${site}${t.href}` : ""}`] });
  }

  lines.push({ runs: [{ lead: "Yesterday" }] });
  lines.push({
    runs: [
      `${plural(y.signups, "new sign-up")} · ${plural(y.votes, "vote")} cast`,
      y.emails.length
        ? ` · sent by the site: ${y.emails.map((e) => `“${e.name}” to ${e.count}`).join(", ")}`
        : " · no emails went out",
      ".",
    ],
  });

  const td = facts.today;
  lines.push({ runs: [{ lead: "Today" }] });
  lines.push({
    runs: [
      td.tonight ? `Tonight: ${td.tonight}. ` : "No show tonight. ",
      td.emails.length
        ? `The site sends ${td.emails.map((e) => `“${e.name}” to ${e.count} around ${e.time}`).join(", ")}.`
        : "No automatic emails are due today.",
      td.next ? ` Next on the calendar: ${td.next}.` : "",
    ],
  });
  lines.push({
    runs: ["You get this every morning, and a separate email whenever something new needs doing. Turn it off in Admin → Settings."],
    tone: "dim",
  });

  return build(
    subject,
    {
      label: "OPEN DECKS · good morning",
      headline: n ? `${plural(n, "thing")} to do today` : "Nothing to do today",
      lines,
      button: n === 1 && todos[0]!.cta ? { label: todos[0]!.cta, url: `${site}${todos[0]!.href}` } : { label: "Open the admin", url: `${site}/admin` },
    },
    { preheader: n ? todos[0]!.title : "Yesterday's numbers and today's plan." },
  );
}

// ------------------------------------------------------------------ billing

/**
 * To the Open Decks team when a venue taps "I've paid": check the payment
 * arrived (Cash App, etc.), then confirm it on Membership & billing, which
 * lifts the lock. Until then the lock is paused for 48 hours.
 */
export function paymentReportedS2({
  venue,
  amount,
  by,
  site = S2_SITE,
}: {
  venue: string;
  amount: string | null;
  by: string;
  site?: string;
}): S2Email {
  return build(
    `${venue} says they've paid${amount ? ` ${amount}` : ""}`,
    {
      label: "Payment reported",
      headline: `${venue} says they've paid`,
      lines: [
        { runs: [`${by} tapped "I've paid"${amount ? ` for ${amount}` : ""} on Membership & billing.`] },
        { runs: [{ lead: "Next:" }, " check it arrived (your Cash App), then tap \"Mark as paid\" on Membership & billing. That removes the banner and the lock for good."] },
        { tone: "dim", runs: ["Until you confirm, the lock is paused for 48 hours. If it hasn't arrived, tap \"Not received\" and the deadline applies again."] },
      ],
      button: { label: "Open Membership & billing", url: `${site}/admin/billing` },
    },
    { preheader: "Check your Cash App, then confirm it on the site." },
  );
}

/** To the Open Decks team when a forwarded Cash App receipt marked a payment paid. */
export function paymentAutoPaidS2({
  amount,
  subject,
  source = "Cash App",
  site = S2_SITE,
}: {
  amount: string | null;
  subject: string;
  /** Where the payment was seen: "Cash App" (a forwarded receipt) or "Stripe". */
  source?: "Cash App" | "Stripe";
  site?: string;
}): S2Email {
  const seen =
    source === "Stripe"
      ? `Stripe confirmed ${amount ?? "the amount due"} paid`
      : `Your Cash App receipt${subject ? ` ("${subject}")` : ""} showed ${amount ?? "the amount due"} received`;
  return build(
    `Paid ✓ ${amount ?? ""} (${source === "Stripe" ? "through Stripe" : "from your Cash App receipt"})`.replace(/\s+/g, " "),
    {
      label: "Payment received",
      headline: "Marked as paid",
      lines: [
        { runs: [`${seen}, so the venue is marked as paid. The banner and the lock are gone.`] },
        { tone: "dim", runs: ["Wrong? Open Membership & billing and tap Undo."] },
      ],
      button: { label: "Open Membership & billing", url: `${site}/admin/billing` },
    },
    { preheader: "The venue's payment came in." },
  );
}

/** The receipt for a venue's payment: to its main admin, with a copy to the Open Decks team. */
export function paymentReceiptS2({
  receipt,
  when,
  site = S2_SITE,
}: {
  receipt: {
    no: string;
    venue: string;
    paidTo: string;
    method: string;
    items: { name: string; standard: string | null; price: string; note: string | null }[];
    total: string;
    standardTotal: string | null;
    savings: string | null;
    covers: string;
  };
  when: string;
  site?: string;
}): S2Email {
  return build(
    `Receipt ${receipt.no}: ${receipt.total} paid to Open Decks`,
    {
      label: "Receipt · Paid",
      headline: `${receipt.total} paid. Thank you!`,
      lines: [
        { runs: [{ lead: "Receipt:" }, ` ${receipt.no}`] },
        { runs: [{ lead: "Date paid:" }, ` ${when}`] },
        { runs: [{ lead: "Paid by:" }, ` ${receipt.venue}`] },
        { runs: [{ lead: "Paid to:" }, ` ${receipt.paidTo}`] },
        { runs: [{ lead: "Method:" }, ` ${receipt.method}`] },
        ...receipt.items.map((it) => ({
          runs: [
            { lead: `${it.name}:` } as Run,
            ` ${it.price}${it.standard ? ` (standard ${it.standard}${it.note ? `, ${it.note}` : ""})` : ""}`,
          ],
        })),
        { runs: [{ lead: "Total paid:" }, " ", { strong: receipt.total }, receipt.standardTotal ? ` (standard ${receipt.standardTotal})` : ""] },
        ...(receipt.savings ? [{ runs: [{ strong: `You saved ${receipt.savings}.` }] }] : []),
        { tone: "dim" as const, runs: [`Covers: ${receipt.covers}`] },
      ],
      button: { label: "View or print the receipt", url: `${site}/admin/billing/receipt` },
    },
    { preheader: `Receipt ${receipt.no} for ${receipt.venue}.` },
  );
}
