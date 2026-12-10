import { BRAND } from "./brand.ts";

/**
 * Handing a competitor the photographs the venue took of them.
 *
 * Every picture of them on this site is watermarked, because the marked copy
 * is the only one the public gets and that is deliberate. This is the other
 * half of that bargain: the clean file goes to the person in it, at the size
 * it was shot, with nothing written across it.
 *
 * Sent as attachments rather than links. A link expires, or needs a login, or
 * means making a private bucket public for an afternoon. An attachment is in
 * their phone the moment they open it and is still there in six months when
 * they want a press shot.
 *
 * Pure functions on plain rows, so every claim is pinned by a test.
 */

export type PhotoDrop = {
  stageName: string;
  slug: string;
  email: string | null;
  /** How many clean files are going with the letter. */
  count: number;
  /** A small marked copy for the artwork, or null. */
  photoUrl: string | null;
};

export type PhotoLetter = {
  to: string | null;
  stageName: string;
  slug: string;
  subject: string;
  preheader: string;
  paragraphs: string[];
  cta: { label: string; url: string };
  banner: { kicker: string; title: string; note: string };
  photo: { url: string; alt: string } | null;
};

const SITE = BRAND.site;

export function photoLetter(row: PhotoDrop): PhotoLetter {
  const many = row.count > 1;

  return {
    to: row.email,
    stageName: row.stageName,
    slug: row.slug,
    subject: many
      ? `${row.stageName}, here are your photos from ${BRAND.name}`
      : `${row.stageName}, here is your photo from ${BRAND.name}`,
    preheader: many
      ? `${row.count} full size files, attached, no watermark.`
      : `Full size, attached, no watermark.`,
    paragraphs: [
      `${row.stageName}, ${many ? `**${row.count} photographs** of you are attached` : `a **photograph** of you is attached`}, shot at ${BRAND.name}. Full size, no watermark, nothing written across ${many ? "them" : "it"}.`,
      `## They are yours`,
      /* Said without conditions. A gift with terms attached is not a gift, and
         a competitor who has to work out whether they are allowed to use their
         own face simply will not use it. */
      `Use ${many ? "them" : "it"} for anything you like. Press, socials, your own posters, a booking pack. No credit required and nothing to ask us first. If you want to tag the room that is always welcome, but it is not a condition.`,
      `## Why the ones on the site are marked`,
      `The copies on your OPEN DECKS page carry a watermark because that is the version the internet gets. The clean file only goes to the person in the picture, which is what has just landed in your inbox.`,
      `---`,
      `~ If ${many ? "the attachments do" : "the attachment does"} not come through, reply to this email and we will send ${many ? "them" : "it"} another way.`,
    ],
    cta: { label: "See your page", url: `${SITE}/djs/${row.slug}` },
    banner: {
      kicker: BRAND.name,
      title: many ? "Your photos" : "Your photo",
      note: "FULL SIZE, NO WATERMARK",
    },
    photo: row.photoUrl
      ? { url: row.photoUrl, alt: `${row.stageName} at OPEN DECKS` }
      : null,
  };
}

/**
 * What a file is called when it lands on somebody's phone.
 *
 * Their name first, because that is what they will search for, and a number
 * only when there is more than one so a single photograph is not called
 * "something-1".
 */
export function fileName(
  slug: string,
  index: number,
  total: number,
  contentType: string,
): string {
  const ext = /png/i.test(contentType) ? "png" : /webp/i.test(contentType) ? "webp" : "jpg";
  const n = total > 1 ? `-${index + 1}` : "";
  return `${slug}-open-decks${n}.${ext}`;
}
