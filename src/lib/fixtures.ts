import type {
  DjMedia,
  EventSlot,
  PublicDj,
  Settings,
  Standing,
  WarehouseEvent,
} from "./types";

/**
 * Development fixtures — a mirror of supabase/seed.sql, used only when Supabase
 * credentials are absent so the site renders before the project exists. Once
 * NEXT_PUBLIC_SUPABASE_URL is set, none of this is reachable.
 */

export const fixtureSettings: Settings = {
  voting_open: true,
  competition_start: "2026-08-05",
  competition_end: "2026-10-07",
  finale_date: "2026-10-14",
  current_round: 1,
  tally_visibility: "rank_only",
  challenge_range: 10,
  challenges_enabled: false,
  ip_registration_cap: 25,
  announcement_banner:
    "Week one is an OPEN DECKS night. Sign up beforehand, then come down for the draw.",
};

type Row = Omit<PublicDj, "id"> & { id: string; votes: number; today: number };

const rows: Row[] = [
  {
    id: "11111111-1111-4111-8111-000000000001",
    slug: "nite-shift",
    stage_name: "NITE SHIFT",
    city: "Denver",
    bio_short: "Warehouse techno built for the last hour of the night.",
    bio_long:
      "Marcus has been playing Denver basements since 2016, and NITE SHIFT is what happens when the room thins out and the people left actually want it. Long blends, no bangers, hardware only.",
    genres: ["techno", "industrial"],
    photo_url: "/dj/nite-shift.svg",
    hero_image_url: null,
    socials: { instagram: "niteshift.dnvr", soundcloud: "niteshift" },
    status: "active",
    display_order: 1,
    ladder_rank: 1,
    entered_at: "2026-08-05T20:00:00-06:00",
    votes: 412,
    today: 38,
  },
  {
    id: "11111111-1111-4111-8111-000000000002",
    slug: "kiki-vhs",
    stage_name: "KIKI VHS",
    city: "Aurora",
    bio_short: "Italo, freestyle, and anything that sounds like a mall in 1987.",
    bio_long:
      "Kiki collects tapes nobody else wants and finds the two minutes worth playing. Expect pitch-shifted disco edits and at least one song your mother owned.",
    genres: ["italo", "disco", "freestyle"],
    photo_url: "/dj/kiki-vhs.svg",
    hero_image_url: null,
    socials: { instagram: "kikivhs", soundcloud: "kikivhs" },
    status: "active",
    display_order: 2,
    ladder_rank: 2,
    entered_at: "2026-08-05T20:00:00-06:00",
    votes: 398,
    today: 44,
  },
  {
    id: "11111111-1111-4111-8111-000000000003",
    slug: "dj-front-range",
    stage_name: "DJ FRONT RANGE",
    city: "Denver",
    bio_short: "Denver house with the windows down.",
    bio_long:
      "Tomas plays the kind of house that works at a backyard party and a 2am basement equally well. Deep, warm, a little sloppy on purpose.",
    genres: ["house", "deep house"],
    photo_url: "/dj/dj-front-range.svg",
    hero_image_url: null,
    socials: { instagram: "djfrontrange" },
    status: "active",
    display_order: 3,
    ladder_rank: 3,
    entered_at: "2026-08-05T20:00:00-06:00",
    votes: 377,
    today: 31,
  },
  {
    id: "11111111-1111-4111-8111-000000000004",
    slug: "selecta-mo",
    stage_name: "SELECTA MO",
    city: "Denver",
    bio_short: "Afrobeats, amapiano, and a log drum that will not quit.",
    bio_long:
      "Mo runs a monthly at a restaurant that does not know it is a club yet. She has never once cleared a floor.",
    genres: ["amapiano", "afrobeats"],
    photo_url: "/dj/selecta-mo.svg",
    hero_image_url: null,
    socials: { instagram: "selectamo", spotify: "selectamo" },
    status: "active",
    display_order: 4,
    ladder_rank: 4,
    entered_at: "2026-08-05T20:00:00-06:00",
    votes: 356,
    today: 29,
  },
  {
    id: "11111111-1111-4111-8111-000000000005",
    slug: "grain-error",
    stage_name: "GRAIN ERROR",
    city: "Lakewood",
    bio_short: "Breakbeat and jungle at unreasonable tempos.",
    bio_long:
      "Sam builds his own edits and refuses to tell anyone what he is playing. Ask and he will lie to you politely.",
    genres: ["jungle", "breakbeat", "dnb"],
    photo_url: "/dj/grain-error.svg",
    hero_image_url: null,
    socials: { instagram: "grainerror", soundcloud: "grainerror" },
    status: "active",
    display_order: 5,
    ladder_rank: 5,
    entered_at: "2026-08-12T20:00:00-06:00",
    votes: 341,
    today: 27,
  },
  {
    id: "11111111-1111-4111-8111-000000000006",
    slug: "la-perra-brava",
    stage_name: "LA PERRA BRAVA",
    city: "Denver",
    bio_short: "Guaracha, tribal, and reggaeton with the low end turned up.",
    bio_long:
      "Valeria came up playing quinceañeras and weddings, which is why she can read a room faster than anyone else in this competition.",
    genres: ["guaracha", "reggaeton", "tribal"],
    photo_url: "/dj/la-perra-brava.svg",
    hero_image_url: null,
    socials: { instagram: "laperrabrava.dj" },
    status: "active",
    display_order: 6,
    ladder_rank: 6,
    entered_at: "2026-08-12T20:00:00-06:00",
    votes: 318,
    today: 22,
  },
  {
    id: "11111111-1111-4111-8111-000000000007",
    slug: "coldfront",
    stage_name: "COLDFRONT",
    city: "Denver",
    bio_short: "Electro and IDM for people who like drums that argue.",
    bio_long:
      "Devon plays records that sound like a fax machine having a good time. Somehow it works at midnight.",
    genres: ["electro", "idm"],
    photo_url: "/dj/coldfront.svg",
    hero_image_url: null,
    socials: { instagram: "coldfront.wav", soundcloud: "coldfront" },
    status: "active",
    display_order: 7,
    ladder_rank: 7,
    entered_at: "2026-08-12T20:00:00-06:00",
    votes: 297,
    today: 19,
  },
  {
    id: "11111111-1111-4111-8111-000000000008",
    slug: "auntie-jam",
    stage_name: "AUNTIE JAM",
    city: "Denver",
    bio_short: "Classic Chicago house, disco edits, and zero apologies.",
    bio_long:
      "Rochelle has been DJing longer than most of this field has been alive and treats the competition as a public service.",
    genres: ["chicago house", "disco"],
    photo_url: "/dj/auntie-jam.svg",
    hero_image_url: null,
    socials: { instagram: "auntiejamdenver" },
    status: "active",
    display_order: 8,
    ladder_rank: 8,
    entered_at: "2026-08-19T20:00:00-06:00",
    votes: 286,
    today: 18,
  },
  {
    id: "11111111-1111-4111-8111-000000000009",
    slug: "pager",
    stage_name: "PAGER",
    city: "Denver",
    bio_short: "Trance revival, unironically.",
    bio_long:
      "Ivan believes the 1999 trance canon deserves another look and he is slowly convincing an entire basement he is right.",
    genres: ["trance", "progressive"],
    photo_url: "/dj/pager.svg",
    hero_image_url: null,
    socials: { instagram: "pager.mp3" },
    status: "active",
    display_order: 9,
    ladder_rank: 9,
    entered_at: "2026-08-19T20:00:00-06:00",
    votes: 240,
    today: 15,
  },
  {
    id: "11111111-1111-4111-8111-000000000010",
    slug: "static-cling",
    stage_name: "STATIC CLING",
    city: "Englewood",
    bio_short: "Post-punk, EBM, and darkwave for the leather jacket contingent.",
    bio_long: "Bree DJs like she is daring you to leave, and nobody ever does.",
    genres: ["ebm", "darkwave", "post-punk"],
    photo_url: "/dj/static-cling.svg",
    hero_image_url: null,
    socials: { instagram: "staticcling.dj" },
    status: "active",
    display_order: 10,
    ladder_rank: 10,
    entered_at: "2026-08-19T20:00:00-06:00",
    votes: 221,
    today: 12,
  },
  {
    id: "11111111-1111-4111-8111-000000000011",
    slug: "mile-high-mickey",
    stage_name: "MILE HIGH MICKEY",
    city: "Denver",
    bio_short: "Open format, all killer, built for a packed room.",
    bio_long: "Mickey plays weddings on Saturdays and does not consider that an insult.",
    genres: ["open format", "hip hop"],
    photo_url: "/dj/mile-high-mickey.svg",
    hero_image_url: null,
    socials: { instagram: "milehighmickey" },
    status: "active",
    display_order: 11,
    ladder_rank: 11,
    entered_at: "2026-08-26T20:00:00-06:00",
    votes: 190,
    today: 9,
  },
];

export const fixtureDjs: PublicDj[] = rows.map(({ votes, today, ...dj }) => {
  void votes;
  void today;
  return dj;
});

export const fixtureStandings: Standing[] = [...rows]
  .sort((a, b) => b.votes - a.votes || a.stage_name.localeCompare(b.stage_name))
  .map((row, index) => ({
    id: row.id,
    slug: row.slug,
    stage_name: row.stage_name,
    city: row.city,
    genres: row.genres,
    photo_url: row.photo_url,
    ladder_rank: row.ladder_rank,
    vote_rank: index + 1,
    total_votes:
      ["public", "final"].includes(fixtureSettings.tally_visibility) ? row.votes : null,
    today_votes:
      ["public", "final"].includes(fixtureSettings.tally_visibility) ? row.today : null,
    tally_visibility: fixtureSettings.tally_visibility,
  }));

export const fixtureMedia: DjMedia[] = [
  {
    id: "med-1",
    dj_id: rows[0].id,
    kind: "soundcloud",
    title: "Warehouse Set. Aug 2026",
    url: "https://soundcloud.com/niteshift/warehouse-aug-2026",
    provider_id: null,
    published_at: null,
    sort_order: 1,
  },
  {
    id: "med-2",
    dj_id: rows[0].id,
    kind: "youtube",
    title: "Live from The Warehouse",
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    provider_id: "dQw4w9WgXcQ",
    published_at: null,
    sort_order: 2,
  },
  {
    id: "med-3",
    dj_id: rows[1].id,
    kind: "soundcloud",
    title: "Tape Rip Vol. 4",
    url: "https://soundcloud.com/kikivhs/tape-rip-4",
    provider_id: null,
    published_at: null,
    sort_order: 1,
  },
];

const night = (n: number) => {
  // Ten Wednesdays from Aug 5 2026, 9pm MT.
  const base = Date.UTC(2026, 7, 6, 3, 0, 0); // Aug 5 21:00 MDT
  return new Date(base + (n - 1) * 7 * 86_400_000).toISOString();
};

export const fixtureEvents: WarehouseEvent[] = [
  ["week-01", "lottery", "Night One. Sign Up & Draw", "Put your name on a ball. Get a genre. Play it."],
  ["week-02", "lottery", "Night Two. Sign Up & Draw", "Same deal. New balls, new genres."],
  ["week-03", "lottery", "Night Three. Sign Up & Draw", "Last of the open draws before the challenges start."],
  ["week-04", "challenger", "Challenger Night", "Call out anyone within ten spots of you."],
  ["week-05", "lottery", "Draw Night", null],
  ["week-06", "challenger", "Challenger Night", null],
  ["week-07", "lottery", "Draw Night", null],
  ["week-08", "challenger", "Challenger Night", null],
  ["week-09", "challenger", "Challenger Night", null],
  ["week-10", "challenger", "Last Call. Final Challenges", "The last night to move on the ladder."],
  ["finale", "showdown", "The Final Showdown", "Best DJ in Denver. One night, one room, $12,000 on the line."],
].map((entry, index) => {
  const [slug, kind, label, tagline] = entry as [
    string,
    WarehouseEvent["kind"],
    string,
    string | null,
  ];
  return {
    id: `evt-${slug}`,
    slug,
    kind,
    label,
    tagline,
    round_number: index + 1,
    starts_at: night(index + 1),
    doors_at: null,
    room: "The Warehouse",
    twitch_url: null,
    youtube_url: null,
    recap_url: null,
    status: "scheduled" as const,
  };
});

export const fixtureSlots: EventSlot[] = rows.slice(0, 4).map((row, i) => ({
  id: `slot-${i}`,
  event_id: "evt-week-01",
  dj_id: row.id,
  walkup_name: null,
  assigned_genre: null,
  set_time: new Date(
    new Date(fixtureEvents[0].starts_at).getTime() + i * 45 * 60_000,
  ).toISOString(),
  sort_order: i + 1,
  result: null,
}));
