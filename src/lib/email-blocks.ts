/**
 * The pieces an email is built from.
 *
 * Every message this site sends used to be a stack of paragraphs, and it read
 * like one: correct, complete, and asking to be skimmed past. The things
 * people actually need out of these — when voting opens, when it shuts, where
 * to be and at what time — were buried mid-sentence in the fourth paragraph,
 * which is the worst possible place for a fact somebody is going to want again
 * on Friday morning.
 *
 * So the body is a set of blocks rather than a wall of prose. A headline is a
 * headline, a date is a row in a card, and a divider is a divider. Prose is
 * still prose, centered and short.
 *
 * Two rules run through all of it:
 *
 *   Everything is centered. A 480px column of left-aligned text on a phone is a
 *   newsletter; the same words centered under a piece of artwork is a bill for a
 *   show, which is what this is.
 *
 *   Every block renders twice, once as HTML and once as plain text, from the
 *   same input. The two can never drift, because there is only one source.
 *
 * Pure string building on purpose — no database, no request — so the whole
 * design system is pinned by tests.
 */

export const MONO =
  "'SF Mono',SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
export const SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";

export const INK = {
  bone: "#ede9df",
  boneDim: "#a8a49b",
  gold: "#e7b857",
  haze: "#ff3eb5",
  acid: "#b8f135",
  rule: "#2a2a33",
  panel: "#0d0d11",
  faint: "#6f6b64",
} as const;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * `**bold**` becomes bold, in the brand pink.
 *
 * Escaping happens first and the markers are matched afterwards, so nothing a
 * writer types in the composer can smuggle markup into a message.
 */
export function inline(text: string): string {
  return (
    escapeHtml(text)
      .replace(/\*\*([^*]+?)\*\*/g, `<strong style="color:${INK.haze}">$1</strong>`)
      /*
       * `[words](https://…)` becomes a link.
       *
       * Only https, and only after escaping, so the pattern cannot be used to
       * smuggle a javascript: URL or an attribute out of a body somebody typed
       * in the composer. A bare URL in an email is a line of blue noise that
       * wraps badly on a phone; a linked phrase reads as a sentence.
       */
      .replace(
        /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
        `<a href="$2" style="color:${INK.gold};text-decoration:underline">$1</a>`,
      )
      // `[303-555-0100](tel:+13035550100)` dials on a tap; `(sms:…)` opens a text.
      // Digits, dashes and a leading + only, so nothing else rides along.
      .replace(
        /\[([^\]]+)\]\(((?:tel|sms):\+?[0-9-]{7,20})\)/g,
        `<a href="$2" style="color:${INK.gold};text-decoration:underline">$1</a>`,
      )
      .replace(/\n/g, "<br/>")
  );
}

/** The same text with the markers simply removed, for the plain-text part. */
export function plain(text: string): string {
  return text
    .replace(/\*\*([^*]+?)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\((?:tel|sms):\+?[0-9-]{7,20}\)/g, "$1");
}

// --------------------------------------------------------------- the blocks

/** Body copy. One size, one color, centered, all the way down. */
export function para(html: string): string {
  return `<tr><td align="center" style="padding:18px 34px 0;text-align:center"><p style="margin:0;font-family:${SANS};font-size:16px;line-height:1.65;color:${INK.bone};text-align:center">${html}</p></td></tr>`;
}

/** A small mono label above a block — the poster's own small voice. */
export function heading(text: string): string {
  return `<tr><td align="center" style="padding:26px 34px 0;text-align:center"><p style="margin:0;font-family:${MONO};font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:${INK.gold};text-align:center">${escapeHtml(text)}</p></td></tr>`;
}

/**
 * The one line the message is about, set as loudly as an inbox allows.
 *
 * Not the banner — that is a picture, and a picture can be switched off. This
 * is live text, so the message still lands with images blocked, and it is the
 * block a writer reaches for when a second thing needs to shout halfway down.
 */
export function statement(html: string): string {
  return `<tr><td align="center" style="padding:24px 30px 0;text-align:center"><p style="margin:0;font-family:${SANS};font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-.01em;text-transform:uppercase;color:${INK.bone};text-align:center">${html}</p></td></tr>`;
}

/**
 * A quieter line, under something louder.
 *
 * The front page sets the grand prize big and then says, in smaller type, that
 * plenty of other things get given away. That is a real distinction and the
 * email needs the same two weights: one number is the offer, the rest is
 * context, and running them at the same size makes the offer smaller.
 */
export function fine(html: string): string {
  return `<tr><td align="center" style="padding:14px 40px 0;text-align:center"><p style="margin:0;font-family:${SANS};font-size:13.5px;line-height:1.6;color:${INK.boneDim};text-align:center">${html}</p></td></tr>`;
}

/**
 * A red alert box: something the reader must act on or must not miss. Live
 * text in a bordered box, so it still shouts with images off.
 */
export const ALERT_RED = "#ff4d4d";
export function alert(title: string, html: string): string {
  return `<tr><td style="padding:22px 26px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr><td align="center" bgcolor="#2a0b0b" style="border:2px solid ${ALERT_RED};border-radius:14px;padding:18px 20px;background:#2a0b0b;text-align:center"><p style="margin:0;font-family:${SANS};font-size:12px;line-height:1.3;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:${ALERT_RED}">⚠ ${escapeHtml(title)}</p>${
    html ? `<p style="margin:10px 0 0;font-family:${SANS};font-size:16px;line-height:1.6;color:${INK.bone};text-align:center">${html}</p>` : ""
  }</td></tr></table></td></tr>`;
}

export type Fact = { label: string; value: string };

/**
 * The facts, lifted out of the prose and put in a box.
 *
 * A date inside a sentence is read once and lost. The same date as a row with
 * a label over it is what somebody scrolls back up to find on Friday morning,
 * and it is the single biggest reason these emails stopped being walls of
 * words.
 */
export function facts(rows: Fact[]): string {
  if (rows.length === 0) return "";
  const cells = rows
    .map(
      (row, i) => `
        <tr>
          <td align="center" style="padding:${i === 0 ? "16px" : "14px"} 20px ${
            i === rows.length - 1 ? "16px" : "14px"
          };text-align:center;${i > 0 ? `border-top:1px solid ${INK.rule}` : ""}">
            <p style="margin:0;font-family:${MONO};font-size:9px;letter-spacing:.22em;text-transform:uppercase;color:${INK.boneDim};text-align:center">${escapeHtml(row.label)}</p>
            <p style="margin:7px 0 0;font-family:${SANS};font-size:17px;line-height:1.3;font-weight:700;color:${INK.gold};text-align:center">${inline(row.value)}</p>
          </td>
        </tr>`,
    )
    .join("");

  return `<tr>
    <td style="padding:22px 34px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${INK.panel};border:1px solid ${INK.rule};border-radius:12px">
        ${cells}
      </table>
    </td>
  </tr>`;
}

/**
 * A break in the message.
 *
 * A record between two hairlines, drawn in type rather than fetched as an
 * image — it costs nothing, it survives image blocking, and it gives a long
 * email somewhere to breathe that is not another blank paragraph.
 */
export function mark(): string {
  return `<tr>
    <td align="center" style="padding:28px 34px 0;text-align:center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto">
        <tr>
          <td width="60" style="padding:0"><div style="height:1px;width:60px;background:${INK.rule};line-height:1px">&nbsp;</div></td>
          <td style="padding:0 12px;font-family:${MONO};font-size:15px;color:${INK.gold};line-height:1">&#9673;</td>
          <td width="60" style="padding:0"><div style="height:1px;width:60px;background:${INK.rule};line-height:1px">&nbsp;</div></td>
        </tr>
      </table>
    </td>
  </tr>`;
}

/** The one thing to tap. */
export function button(label: string, url: string): string {
  return `<tr>
    <td align="center" style="padding:26px 34px 0;text-align:center">
      <a href="${escapeHtml(url)}" style="display:inline-block;background:${INK.haze};color:#000000;font-family:${MONO};font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;text-decoration:none;padding:15px 30px;border-radius:999px">${escapeHtml(label)}</a>
    </td>
  </tr>`;
}

/**
 * A photograph, in the record-label round.
 *
 * Circular rather than square: it is the shape a label is, it is the shape the
 * site already crops portraits to, and it means a photo framed for a wide card
 * still centers on a face here. Outlook ignores border-radius and shows the
 * square, which is a worse version of the same picture rather than a broken
 * one.
 */
export function portrait(src: string, alt: string, size = 168): string {
  return `<tr>
    <td align="center" style="padding:26px 34px 0;text-align:center">
      <img src="${escapeHtml(src)}" width="${size}" height="${size}" alt="${escapeHtml(alt)}"
           style="display:block;width:${size}px;height:${size}px;max-width:${size}px;object-fit:cover;border:2px solid ${INK.gold};border-radius:${size}px;margin:0 auto;outline:none;text-decoration:none" />
    </td>
  </tr>`;
}

/**
 * A rule the reader is better off knowing before they break it.
 *
 * Panelled and tinted gold rather than set as another paragraph, because a
 * warning that looks exactly like the sentence above it gets read at the same
 * speed as the sentence above it — which is to say, not at all. Used sparingly;
 * a message with two of these has one too many.
 */
export function note(title: string, html: string): string {
  return `<tr>
    <td style="padding:24px 34px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:rgba(231,184,87,0.06);border:1px solid rgba(231,184,87,0.32);border-radius:12px">
        <tr>
          <td align="center" style="padding:18px 20px;text-align:center">
            <p style="margin:0;font-family:${MONO};font-size:9px;letter-spacing:.22em;text-transform:uppercase;color:${INK.gold};text-align:center">${escapeHtml(title)}</p>
            <p style="margin:9px 0 0;font-family:${SANS};font-size:14px;line-height:1.6;color:${INK.bone};text-align:center">${html}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}

/** Hidden, but it is the line an inbox list shows after the subject. */
export function preheader(text: string): string {
  return `<tr><td style="padding:0;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;color:#000000">${escapeHtml(text)}</td></tr>`;
}

// ------------------------------------------------------------- the shorthand

export type Block =
  | { kind: "para"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "statement"; text: string }
  | { kind: "facts"; rows: Fact[] }
  | { kind: "fine"; text: string }
  | { kind: "alert"; title: string; text: string }
  | { kind: "mark" };

/**
 * The composer's body, as blocks.
 *
 * Staff write these emails in a plain textarea at eleven at night, so the
 * shorthand has to be the kind of thing that can be remembered without looking
 * anything up:
 *
 *   # BIG LINE            a headline in the body
 *   ## Small label        a gold mono label above what follows
 *   - Label: Value        a row in the facts card; consecutive rows share one
 *   ~ small print         a quieter line, for context under something louder
 *   ! TITLE               a red alert box: this line is its title, the rest
 *                         of the paragraph (lines under it) its text
 *   ---                   a record, as a break
 *   anything else         a paragraph
 *
 * Nothing here can fail. A line that matches no rule is a paragraph, which is
 * exactly what it was before any of this existed — so an email written with no
 * knowledge of the shorthand comes out looking the way it always did.
 */
export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  // Paragraphs are separated by blank lines, as they always have been.
  for (const chunk of body.split(/\n\s*\n/)) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;

    // "! Title" opens a red alert box; the rest of the paragraph is its text.
    if (trimmed.startsWith("! ")) {
      const [first, ...rest] = trimmed.split("\n");
      blocks.push({ kind: "alert", title: first!.slice(2).trim(), text: rest.map((l) => l.trim()).join("\n") });
      continue;
    }

    const lines = trimmed.split("\n").map((l) => l.trim());
    // A run of "- Label: Value" lines is one card, so the dates in a message
    // sit together rather than stacking as four separate boxes.
    const pending: Fact[] = [];
    const flush = () => {
      if (pending.length) blocks.push({ kind: "facts", rows: pending.splice(0) });
    };
    // Loose text inside a chunk that also has fact rows still reads as one
    // paragraph, so a stray sentence above a list is not chopped into pieces.
    const prose: string[] = [];
    const flushProse = () => {
      if (prose.length) blocks.push({ kind: "para", text: prose.splice(0).join("\n") });
    };

    for (const line of lines) {
      // A blank line inside a chunk only happens when a placeholder resolved to
      // nothing — "{door_row}" on a week where nobody brought guests. Skipping
      // it keeps the fact rows around it in one card instead of splitting them
      // into two, and keeps an empty paragraph out of the message.
      if (!line) continue;

      const fact = /^[-•]\s+([^:]{1,40}):\s*(.+)$/.exec(line);
      if (fact) {
        flushProse();
        pending.push({ label: fact[1]!.trim(), value: fact[2]!.trim() });
        continue;
      }
      flush();

      if (/^-{3,}$/.test(line)) {
        flushProse();
        blocks.push({ kind: "mark" });
      } else if (line.startsWith("~ ")) {
        flushProse();
        blocks.push({ kind: "fine", text: line.slice(2).trim() });
      } else if (line.startsWith("## ")) {
        flushProse();
        blocks.push({ kind: "heading", text: line.slice(3).trim() });
      } else if (line.startsWith("# ")) {
        flushProse();
        blocks.push({ kind: "statement", text: line.slice(2).trim() });
      } else {
        prose.push(line);
      }
    }
    flush();
    flushProse();
  }
  return blocks;
}

/** The blocks as HTML rows. */
export function renderBlocks(blocks: Block[]): string {
  return blocks
    .map((block) => {
      switch (block.kind) {
        case "para":
          return para(inline(block.text));
        case "heading":
          return heading(block.text);
        case "statement":
          return statement(inline(block.text));
        case "facts":
          return facts(block.rows);
        case "fine":
          return fine(inline(block.text));
        case "alert":
          return alert(block.title, inline(block.text));
        case "mark":
          return mark();
      }
    })
    .join("");
}

/** The same blocks as plain text, for the part a screen reader or a plain
 *  client shows. Labels are upper-cased and facts keep their pairing. */
export function blocksToText(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case "para":
        out.push(plain(block.text), "");
        break;
      case "heading":
        out.push(block.text.toUpperCase(), "");
        break;
      case "statement":
        out.push(plain(block.text).toUpperCase(), "");
        break;
      case "facts":
        for (const row of block.rows) {
          out.push(`${row.label.toUpperCase()}: ${plain(row.value)}`);
        }
        out.push("");
        break;
      case "alert":
        out.push(`!! ${block.title.toUpperCase()} !!`, ...(block.text ? [plain(block.text)] : []), "");
        break;
      case "fine":
        // Plain text has one size, so the distinction the design makes is
        // carried by the words alone. Nothing is lost that mattered.
        out.push(plain(block.text), "");
        break;
      case "mark":
        out.push("---", "");
        break;
    }
  }
  // One trailing blank line is enough, however the message ended.
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}
