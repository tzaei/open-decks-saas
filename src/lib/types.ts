export type DjStatus = "draft" | "active" | "eliminated" | "withdrawn";

export type MediaKind =
  | "mix"
  | "youtube"
  | "twitch_vod"
  | "soundcloud"
  | "spotify"
  | "external_link";

/**
 * Night types. The format is still being worked out, so code never renders
 * these — it renders `events.label`, which the admin panel can rewrite. The
 * kind only decides behavior (does this night take challenges?).
 */
export type EventKind =
  | "lottery"
  | "challenger"
  | "showcase"
  | "showdown"
  | "special";

export type EventStatus = "scheduled" | "live" | "complete" | "cancelled";
/**
 * How much of the vote the public sees.
 *
 * `final` is the result rather than a scoreboard: the same numbers `public`
 * shows, but presented as the outcome — winner, runners-up, final counts.
 */
export type TallyVisibility = "public" | "rank_only" | "hidden" | "final";

export type PublicDj = {
  id: string;
  /** The exact lead photo (lead-photos.ts), so its address changes when the photo does. */
  default_photo_id?: string | null;
  /** Which season they competed in (public_djs.season). */
  season?: number | null;
  slug: string;
  stage_name: string;
  city: string;
  bio_short: string | null;
  bio_long: string | null;
  genres: string[];
  /** Legacy. Genres are no longer drawn for a competitor — they play what
   *  they like. The column stays so old rows still read; nothing sets it. */
  drawn_genre?: string | null;
  photo_url: string | null;
  /**
   * Whether the venue has its own photograph of them.
   *
   * The reference itself — `djs.press_photo_url` — points into a private
   * bucket and never leaves the server. `/djs/[slug]/photo/press` is the only
   * way the picture reaches a browser, and it arrives watermarked.
   */
  has_press_photo?: boolean | null;
  hero_image_url: string | null;
  socials: Record<string, string>;
  status: DjStatus;
  display_order: number;
  ladder_rank: number | null;
  entered_at: string | null;
};

export type DjMedia = {
  id: string;
  dj_id: string;
  kind: MediaKind;
  title: string | null;
  url: string;
  provider_id: string | null;
  published_at: string | null;
  sort_order: number;
};

export type WarehouseEvent = {
  id: string;
  slug: string;
  kind: EventKind;
  label: string;
  tagline: string | null;
  round_number: number | null;
  starts_at: string;
  doors_at: string | null;
  room: string;
  twitch_url: string | null;
  youtube_url: string | null;
  recap_url: string | null;
  status: EventStatus;
};

export type EventSlot = {
  id: string;
  event_id: string;
  dj_id: string | null;
  walkup_name: string | null;
  assigned_genre: string | null;
  set_time: string | null;
  sort_order: number;
  result: string | null;
};

export type Standing = {
  id: string;
  /** The exact lead photo (lead-photos.ts), so its address changes when the photo does. */
  default_photo_id?: string | null;
  slug: string;
  stage_name: string;
  city: string;
  genres: string[];
  photo_url: string | null;
  /** Whether the venue has a photograph of them. The path itself stays
   *  private; this is the cue to ask `/djs/[slug]/photo/press` for it. */
  has_press_photo?: boolean | null;
  ladder_rank: number | null;
  vote_rank: number;
  total_votes: number | null;
  today_votes: number | null;
  /**
   * Votes plus door points — the number the order is actually built from.
   *
   * Unlike `total_votes` this is not withheld under `rank_only`, which is what
   * makes it usable for spotting a tie while counts are hidden: two names can
   * be shown as level without either number being named.
   */
  score?: number | null;
  tally_visibility: TallyVisibility;
  /**
   * This competitor's own 72-hour window. Optional until migration 0010 has
   * been run against the project — the standings view simply won't return the
   * columns before then, and the countdown stays hidden rather than breaking.
   */
  voting_opens_at?: string | null;
  voting_closes_at?: string | null;
  /**
   * Their result, once their own window has closed — only during the OPEN
   * DECKS rounds (current_round <= 4), null otherwise. Optional until
   * migration 0012 has been run; while it's absent the board simply stays a
   * single ranked list.
   */
  final_votes?: number | null;
};

export type Settings = {
  voting_open: boolean;
  competition_start: string;
  competition_end: string;
  finale_date: string | null;
  current_round: number;
  tally_visibility: TallyVisibility;
  challenge_range: number;
  challenges_enabled: boolean;
  ip_registration_cap: number;
  announcement_banner: string | null;
};
