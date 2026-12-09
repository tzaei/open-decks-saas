/**
 * Text reduced to what a poster font can actually draw.
 *
 * Satori renders a glyph it does not have as a tofu box, and the shipped faces
 * carry 122 glyphs — Latin, digits, common punctuation. A competitor whose bio
 * is decorated with emoji got a row of gray rectangles across their poster, on
 * the one image they were being asked to post to their own following.
 *
 * Coverage is passed in rather than looked up here, so this stays pure text
 * handling and the caller supplies the same metrics the typesetter measures
 * with — the two can never disagree about what will render.
 */
export function renderableWith(
  text: string,
  hasGlyph: (ch: string) => boolean,
): string {
  const kept = [...text]
    .map((ch) => (ch === " " || ch === "\n" || hasGlyph(ch) ? ch : ""))
    .join("");

  // Dropping the emoji is only half of it. What survived one real bio was
  // `-- Dog Girl °°,,°,,°, -- Trap Music DJ` — punctuation that had been
  // spacing emoji out, now spacing out nothing. Three or more marks in a row
  // with no letter or digit among them was decoration around something that
  // has gone, so it goes too. Runs of dots are spared: an ellipsis is writing.
  return kept
    .replace(/(?:[^\p{L}\p{N}\s]\s*){3,}/gu, (run) =>
      /^[.\s]+$/.test(run) ? run : " ",
    )
    .replace(/\s+([,.!?:;])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
