-- OPEN DECKS — complete setup.
-- Paste this whole file into the Supabase SQL Editor and press Run.
-- It creates every table, security policy, and the starting data.

-- OPEN DECKS at The Warehouse — core schema
-- Every table has RLS enabled. Public (anon) reads are restricted to exactly what
-- the front end renders; everything private goes through views or admin-only policy.

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ---------------------------------------------------------------- enums

create type dj_status       as enum ('draft', 'active', 'eliminated', 'withdrawn');
create type media_kind      as enum ('mix', 'youtube', 'twitch_vod', 'soundcloud', 'spotify', 'external_link');
create type event_kind      as enum ('lottery', 'challenger', 'showcase', 'showdown', 'special');
create type event_status    as enum ('scheduled', 'live', 'complete', 'cancelled');
create type challenge_status as enum ('proposed', 'accepted', 'declined', 'settled', 'void');
create type tally_visibility as enum ('public', 'rank_only', 'hidden');

-- ---------------------------------------------------------------- helpers

-- Admin check. Admins are Supabase Auth users carrying {"role":"admin"} in
-- app_metadata, which only the service role can write.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin',
    false
  );
$$;

-- The competition's day boundary is midnight America/Denver, never UTC.
create or replace function public.denver_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'America/Denver')::date;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- djs

create table public.djs (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique
                 check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  stage_name     text not null,
  real_name      text,                       -- private
  city           text not null default 'Denver',
  bio_short      text check (char_length(bio_short) <= 280),
  bio_long       text,
  genres         text[] not null default '{}',
  -- The genre drawn for them on a lottery night, when that is how they entered.
  drawn_genre    text,
  photo_url      text,
  hero_image_url text,
  socials        jsonb not null default '{}'::jsonb,
  booking_email  citext,                     -- private
  status         dj_status not null default 'draft',
  display_order  integer not null default 0,
  -- Ladder position. Null until they are placed; unique among placed DJs.
  ladder_rank    integer check (ladder_rank > 0),
  entered_at     timestamptz,                -- the night they got on the board
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create unique index djs_ladder_rank_key on public.djs (ladder_rank)
  where ladder_rank is not null;
create index djs_status_order_idx on public.djs (status, display_order);

create trigger djs_touch before update on public.djs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- dj_media

create table public.dj_media (
  id           uuid primary key default gen_random_uuid(),
  dj_id        uuid not null references public.djs(id) on delete cascade,
  kind         media_kind not null,
  title        text,
  url          text not null,
  provider_id  text,                          -- resolved embed id
  published_at timestamptz,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

create index dj_media_dj_idx on public.dj_media (dj_id, sort_order);

-- ---------------------------------------------------------------- events (nights)

-- Night types are data, not code: the format is still being worked out, so the
-- admin panel can rename a night, change its kind, and reorder the calendar
-- without a deploy.
create table public.events (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  kind          event_kind not null default 'lottery',
  -- Free-text label shown to the public, e.g. "Bingo Ball Night".
  -- Verbiage is unsettled; the site renders this, never the enum.
  label         text not null,
  tagline       text,
  round_number  integer,
  starts_at     timestamptz not null,
  doors_at      timestamptz,
  room          text not null default 'The Warehouse',
  twitch_url    text,
  youtube_url   text,
  recap_url     text,
  status        event_status not null default 'scheduled',
  notes         text,                          -- private, admin only
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index events_starts_idx on public.events (starts_at);

create trigger events_touch before update on public.events
  for each row execute function public.touch_updated_at();

-- Who is playing a given night, and in what order.
create table public.event_slots (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  dj_id         uuid references public.djs(id) on delete set null,
  -- Lottery nights fill this before a DJ record exists.
  walkup_name   text,
  assigned_genre text,
  set_time      timestamptz,
  sort_order    integer not null default 0,
  result        text,
  created_at    timestamptz not null default now(),
  constraint event_slots_has_performer
    check (dj_id is not null or walkup_name is not null)
);

create index event_slots_event_idx on public.event_slots (event_id, sort_order);

-- ---------------------------------------------------------------- challenges

-- Phases in after the base is built. A DJ may challenge anyone within
-- settings.challenge_range spots of their own ladder rank.
create table public.challenges (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid references public.events(id) on delete set null,
  challenger_id  uuid not null references public.djs(id) on delete cascade,
  defender_id    uuid not null references public.djs(id) on delete cascade,
  challenger_rank_at_issue integer,
  defender_rank_at_issue   integer,
  status         challenge_status not null default 'proposed',
  winner_id      uuid references public.djs(id) on delete set null,
  settled_at     timestamptz,
  created_at     timestamptz not null default now(),
  constraint challenges_distinct check (challenger_id <> defender_id)
);

create index challenges_event_idx on public.challenges (event_id);

-- ---------------------------------------------------------------- voters

create table public.voters (
  id              uuid primary key default gen_random_uuid(),
  email_hash      text not null unique,       -- HMAC(email, server pepper)
  email_encrypted text not null,              -- AES-GCM, key held server side
  verified_at     timestamptz,
  marketing_opt_in boolean not null default false,
  flagged         boolean not null default false,
  flag_reason     text,
  created_ip_hash text,
  created_at      timestamptz not null default now()
);

create index voters_verified_idx on public.voters (verified_at);

-- One-time codes for email verification.
create table public.voter_tokens (
  id          uuid primary key default gen_random_uuid(),
  voter_id    uuid not null references public.voters(id) on delete cascade,
  code_hash   text not null,
  purpose     text not null default 'verify',
  dj_id       uuid references public.djs(id) on delete set null,  -- vote held pending
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);

create index voter_tokens_voter_idx on public.voter_tokens (voter_id, expires_at);

-- ---------------------------------------------------------------- votes

create table public.votes (
  id         uuid primary key default gen_random_uuid(),
  dj_id      uuid not null references public.djs(id) on delete cascade,
  voter_id   uuid not null references public.voters(id) on delete cascade,
  ip_hash    text,                            -- salted hash, never a raw address
  vote_date  date not null default public.denver_today(),
  round_number integer,
  user_agent text,
  created_at timestamptz not null default now(),
  -- One vote per person per day. Hard stop, enforced by the database.
  constraint votes_one_per_voter_per_day unique (voter_id, vote_date)
);

create index votes_dj_date_idx on public.votes (dj_id, vote_date);
create index votes_ip_date_idx on public.votes (ip_hash, vote_date);

-- Per-IP-per-day registration throttle: counts NEW voter registrations, not votes,
-- so a venue full of people on one wifi can all vote.
create table public.ip_registrations (
  ip_hash    text not null,
  reg_date   date not null default public.denver_today(),
  count      integer not null default 0,
  primary key (ip_hash, reg_date)
);

-- Atomic per-IP-per-day registration counter. Done in the database so two
-- simultaneous signups can't both read the same count and slip past the cap.
create or replace function public.increment_ip_registration(
  p_ip_hash text,
  p_date date
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
begin
  insert into public.ip_registrations (ip_hash, reg_date, count)
  values (p_ip_hash, p_date, 1)
  on conflict (ip_hash, reg_date) do update
    set count = public.ip_registrations.count + 1
  returning count into new_count;
  return new_count;
end;
$$;

revoke all on function public.increment_ip_registration(text, date) from public, anon, authenticated;
grant execute on function public.increment_ip_registration(text, date) to service_role;

-- ---------------------------------------------------------------- settings

create table public.settings (
  id                     boolean primary key default true check (id),
  voting_open            boolean not null default false,
  competition_start      date not null default date '2026-08-05',
  competition_end        date not null default date '2026-10-07',
  finale_date            date default date '2026-10-14',
  current_round          integer not null default 0,
  tally_visibility       tally_visibility not null default 'rank_only',
  challenge_range        integer not null default 10,
  challenges_enabled     boolean not null default false,
  ip_registration_cap    integer not null default 25,
  announcement_banner    text,
  updated_at             timestamptz not null default now()
);

create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

insert into public.settings (id) values (true);

-- ---------------------------------------------------------------- tally

-- Aggregate table kept current by trigger. Reads never scan the votes table.
create table public.vote_tallies (
  dj_id       uuid primary key references public.djs(id) on delete cascade,
  total_votes bigint not null default 0,
  today_votes bigint not null default 0,
  today_date  date not null default public.denver_today(),
  updated_at  timestamptz not null default now()
);

create or replace function public.apply_vote_to_tally()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := public.denver_today();
begin
  insert into public.vote_tallies (dj_id, total_votes, today_votes, today_date, updated_at)
  values (new.dj_id, 1, 1, d, now())
  on conflict (dj_id) do update
    set total_votes = public.vote_tallies.total_votes + 1,
        today_votes = case
          when public.vote_tallies.today_date = d then public.vote_tallies.today_votes + 1
          else 1 end,
        today_date  = d,
        updated_at  = now();
  return new;
end;
$$;

create trigger votes_tally after insert on public.votes
  for each row execute function public.apply_vote_to_tally();

-- Public standings. Counts are exposed only when settings say so; rank always is.
-- Deliberately a definer view (security_invoker off): it is the ONLY way the
-- public reaches vote data, and it reaches it as a pre-aggregated,
-- visibility-filtered projection. Anon has no grant on vote_tallies itself, so
-- there is no path to raw counts when tally_visibility is not 'public'.
create or replace view public.standings
with (security_invoker = false)
as
select
  d.id,
  d.slug,
  d.stage_name,
  d.city,
  d.genres,
  d.photo_url,
  d.ladder_rank,
  rank() over (order by coalesce(t.total_votes, 0) desc, d.stage_name asc) as vote_rank,
  case when s.tally_visibility = 'public' then coalesce(t.total_votes, 0) end as total_votes,
  case when s.tally_visibility = 'public' then coalesce(
         case when t.today_date = public.denver_today() then t.today_votes else 0 end, 0)
  end as today_votes,
  s.tally_visibility
from public.djs d
left join public.vote_tallies t on t.dj_id = d.id
cross join public.settings s
where d.status = 'active';

-- ---------------------------------------------------------------- RLS

alter table public.djs              enable row level security;
alter table public.dj_media         enable row level security;
alter table public.events           enable row level security;
alter table public.event_slots      enable row level security;
alter table public.challenges       enable row level security;
alter table public.votes            enable row level security;
alter table public.voters           enable row level security;
alter table public.voter_tokens     enable row level security;
alter table public.ip_registrations enable row level security;
alter table public.settings         enable row level security;
alter table public.vote_tallies     enable row level security;

-- djs: the public sees active DJs only. Private columns (real_name,
-- booking_email) are withheld by the public_djs view below, which is what the
-- front end actually queries.
create policy djs_public_read on public.djs
  for select to anon, authenticated
  using (status in ('active', 'eliminated'));

create policy djs_admin_all on public.djs
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy dj_media_public_read on public.dj_media
  for select to anon, authenticated
  using (exists (select 1 from public.djs d
                 where d.id = dj_media.dj_id and d.status in ('active','eliminated')));

create policy dj_media_admin_all on public.dj_media
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy events_public_read on public.events
  for select to anon, authenticated using (true);

create policy events_admin_all on public.events
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy event_slots_public_read on public.event_slots
  for select to anon, authenticated using (true);

create policy event_slots_admin_all on public.event_slots
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy challenges_public_read on public.challenges
  for select to anon, authenticated
  using (status in ('accepted', 'settled'));

create policy challenges_admin_all on public.challenges
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy settings_public_read on public.settings
  for select to anon, authenticated using (true);

create policy settings_admin_write on public.settings
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy tallies_admin_read on public.vote_tallies
  for select to authenticated using (public.is_admin());

-- Votes, voters, tokens, and IP counters: no anon access at all. Writes happen
-- through the service role in route handlers, which run the rate limiting and
-- Turnstile checks the client cannot be trusted to run.
create policy votes_admin_read on public.votes
  for select to authenticated using (public.is_admin());

create policy voters_admin_read on public.voters
  for select to authenticated using (public.is_admin());

create policy challenges_never_anon_write on public.challenges
  for insert to anon with check (false);

-- ---------------------------------------------------------------- grants

-- Supabase grants anon/authenticated blanket SELECT on new public tables by
-- default. We do not want that for vote and voter data, so privileges are
-- revoked wholesale and then handed back one table at a time. RLS is the second
-- lock; this is the first.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on public.djs         to anon, authenticated;
grant select on public.dj_media    to anon, authenticated;
grant select on public.events      to anon, authenticated;
grant select on public.event_slots to anon, authenticated;
grant select on public.challenges  to anon, authenticated;
grant select on public.settings    to anon, authenticated;

-- votes, voters, voter_tokens, ip_registrations, vote_tallies: no anon grant at
-- all. They are reached only by the service role inside route handlers, and by
-- admins through policies.
grant select, insert, update, delete on all tables in schema public to service_role;

-- Admin UI reads these as an authenticated user; policies still gate on is_admin().
grant select on public.votes        to authenticated;
grant select on public.voters       to authenticated;
grant select on public.vote_tallies to authenticated;
grant insert, update, delete on
  public.djs, public.dj_media, public.events, public.event_slots,
  public.challenges, public.settings to authenticated;

-- ---------------------------------------------------------------- public views

-- What the front end reads for DJ cards and profiles: no private columns.
create or replace view public.public_djs
with (security_invoker = true)
as
select
  d.id, d.slug, d.stage_name, d.city, d.bio_short, d.bio_long,
  d.genres, d.drawn_genre, d.photo_url, d.hero_image_url, d.socials,
  d.status, d.display_order, d.ladder_rank, d.entered_at
from public.djs d
where d.status in ('active', 'eliminated');

grant select on public.public_djs to anon, authenticated;
grant select on public.standings  to anon, authenticated;


-- ============================ seed data ============================

-- Seed data for local development.
-- Ten Wednesdays from Aug 5 2026 (last competing night Oct 7), finale Oct 14.
-- Night labels are placeholders: verbiage is still being worked out, and the
-- site renders events.label, never the enum.

update public.settings set
  voting_open        = true,
  competition_start  = date '2026-08-05',
  competition_end    = date '2026-10-07',
  finale_date        = date '2026-10-14',
  current_round      = 1,
  tally_visibility   = 'rank_only',
  challenge_range    = 10,
  challenges_enabled = false,
  announcement_banner = 'Week 1 is a sign-up night. Walk in, get your name on a ball.'
where id;

-- ---------------------------------------------------------------- djs

insert into public.djs
  (slug, stage_name, real_name, city, bio_short, bio_long, genres, drawn_genre,
   socials, booking_email, status, display_order, ladder_rank, entered_at)
values
('nite-shift', 'NITE SHIFT', 'Marcus Ellery', 'Denver',
 'Warehouse techno built for the last hour of the night.',
 'Marcus has been playing Denver basements since 2016, and NITE SHIFT is what happens when the room thins out and the people left actually want it. Long blends, no bangers, hardware only.',
 array['techno','industrial'], 'techno',
 '{"instagram":"niteshift.dnvr","soundcloud":"niteshift"}'::jsonb,
 'booking@niteshift.example', 'active', 1, 1, timestamptz '2026-08-05 20:00-06'),

('kiki-vhs', 'KIKI VHS', 'Kiana Ruiz', 'Aurora',
 'Italo, freestyle, and anything that sounds like a mall in 1987.',
 'Kiki collects tapes nobody else wants and finds the two minutes worth playing. Expect pitch-shifted disco edits and at least one song your mother owned.',
 array['italo','disco','freestyle'], 'disco',
 '{"instagram":"kikivhs","soundcloud":"kikivhs"}'::jsonb,
 'kiki@example.com', 'active', 2, 2, timestamptz '2026-08-05 20:00-06'),

('dj-front-range', 'DJ FRONT RANGE', 'Tomas Beltran', 'Denver',
 'Denver house with the windows down.',
 'Tomas plays the kind of house that works at a backyard party and a 2am basement equally well. Deep, warm, a little sloppy on purpose.',
 array['house','deep house'], 'house',
 '{"instagram":"djfrontrange"}'::jsonb,
 'tomas@example.com', 'active', 3, 3, timestamptz '2026-08-05 20:00-06'),

('selecta-mo', 'SELECTA MO', 'Maureen Achieng', 'Denver',
 'Afrobeats, amapiano, and a log drum that will not quit.',
 'Mo runs a monthly at a restaurant that does not know it is a club yet. She has never once cleared a floor.',
 array['amapiano','afrobeats'], 'amapiano',
 '{"instagram":"selectamo","spotify":"selectamo"}'::jsonb,
 'mo@example.com', 'active', 4, 4, timestamptz '2026-08-05 20:00-06'),

('grain-error', 'GRAIN ERROR', 'Sam Whitlock', 'Lakewood',
 'Breakbeat and jungle at unreasonable tempos.',
 'Sam builds his own edits and refuses to tell anyone what he is playing. Ask and he will lie to you politely.',
 array['jungle','breakbeat','dnb'], 'jungle',
 '{"instagram":"grainerror","soundcloud":"grainerror"}'::jsonb,
 'sam@example.com', 'active', 5, 5, timestamptz '2026-08-12 20:00-06'),

('la-perra-brava', 'LA PERRA BRAVA', 'Valeria Ocampo', 'Denver',
 'Guaracha, tribal, and reggaeton with the low end turned up.',
 'Valeria came up playing quinceañeras and weddings, which is why she can read a room faster than anyone else in this competition.',
 array['guaracha','reggaeton','tribal'], 'reggaeton',
 '{"instagram":"laperrabrava.dj"}'::jsonb,
 'valeria@example.com', 'active', 6, 6, timestamptz '2026-08-12 20:00-06'),

('coldfront', 'COLDFRONT', 'Devon Park', 'Denver',
 'Electro and IDM for people who like drums that argue.',
 'Devon plays records that sound like a fax machine having a good time. Somehow it works at midnight.',
 array['electro','idm'], 'electro',
 '{"instagram":"coldfront.wav","soundcloud":"coldfront"}'::jsonb,
 'devon@example.com', 'active', 7, 7, timestamptz '2026-08-12 20:00-06'),

('auntie-jam', 'AUNTIE JAM', 'Rochelle Davis', 'Denver',
 'Classic Chicago house, disco edits, and zero apologies.',
 'Rochelle has been DJing longer than most of this field has been alive and treats the competition as a public service.',
 array['chicago house','disco'], 'house',
 '{"instagram":"auntiejamdenver"}'::jsonb,
 'rochelle@example.com', 'active', 8, 8, timestamptz '2026-08-19 20:00-06'),

('pager', 'PAGER', 'Ivan Novak', 'Denver',
 'Trance revival, unironically.',
 'Ivan believes the 1999 trance canon deserves another look and he is slowly convincing an entire basement he is right.',
 array['trance','progressive'], 'trance',
 '{"instagram":"pager.mp3"}'::jsonb,
 'ivan@example.com', 'active', 9, 9, timestamptz '2026-08-19 20:00-06'),

('static-cling', 'STATIC CLING', 'Bree Hollis', 'Englewood',
 'Post-punk, EBM, and darkwave for the leather jacket contingent.',
 'Bree DJs like she is daring you to leave, and nobody ever does.',
 array['ebm','darkwave','post-punk'], 'darkwave',
 '{"instagram":"staticcling.dj"}'::jsonb,
 'bree@example.com', 'active', 10, 10, timestamptz '2026-08-19 20:00-06'),

('mile-high-mickey', 'MILE HIGH MICKEY', 'Michael Trann', 'Denver',
 'Open format, all killer, built for a packed room.',
 'Mickey plays weddings on Saturdays and does not consider that an insult.',
 array['open format','hip hop'], 'hip hop',
 '{"instagram":"milehighmickey"}'::jsonb,
 'mickey@example.com', 'active', 11, 11, timestamptz '2026-08-26 20:00-06'),

('unsigned-tbd', 'TBD', null, 'Denver', null, null, array[]::text[], null,
 '{}'::jsonb, null, 'draft', 99, null, null);

-- ---------------------------------------------------------------- media

insert into public.dj_media (dj_id, kind, title, url, provider_id, sort_order)
select id, 'soundcloud', 'Warehouse Set — Aug 2026',
       'https://soundcloud.com/niteshift/warehouse-aug-2026', null, 1
from public.djs where slug = 'nite-shift';

insert into public.dj_media (dj_id, kind, title, url, provider_id, sort_order)
select id, 'youtube', 'Live from The Warehouse',
       'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ', 2
from public.djs where slug = 'nite-shift';

insert into public.dj_media (dj_id, kind, title, url, provider_id, sort_order)
select id, 'soundcloud', 'Tape Rip Vol. 4',
       'https://soundcloud.com/kikivhs/tape-rip-4', null, 1
from public.djs where slug = 'kiki-vhs';

-- ---------------------------------------------------------------- events

-- Weeks 1-3 are sign-up/lottery nights while the field is built. Challenger
-- segments begin once there is a base, then alternate. All labels are editable.
insert into public.events (slug, kind, label, tagline, round_number, starts_at, doors_at, status)
values
('week-01', 'lottery',    'Night One — Sign Up & Draw',
 'Put your name on a ball. Get a genre. Play it.',                1, timestamptz '2026-08-05 21:00-06', timestamptz '2026-08-05 20:00-06', 'scheduled'),
('week-02', 'lottery',    'Night Two — Sign Up & Draw',
 'Same deal. New balls, new genres.',                             2, timestamptz '2026-08-12 21:00-06', timestamptz '2026-08-12 20:00-06', 'scheduled'),
('week-03', 'lottery',    'Night Three — Sign Up & Draw',
 'Last of the open draws before the challenges start.',           3, timestamptz '2026-08-19 21:00-06', timestamptz '2026-08-19 20:00-06', 'scheduled'),
('week-04', 'challenger', 'Challenger Night',
 'Call out anyone within ten spots of you.',                      4, timestamptz '2026-08-26 21:00-06', timestamptz '2026-08-26 20:00-06', 'scheduled'),
('week-05', 'lottery',    'Draw Night',                null,      5, timestamptz '2026-09-02 21:00-06', timestamptz '2026-09-02 20:00-06', 'scheduled'),
('week-06', 'challenger', 'Challenger Night',          null,      6, timestamptz '2026-09-09 21:00-06', timestamptz '2026-09-09 20:00-06', 'scheduled'),
('week-07', 'lottery',    'Draw Night',                null,      7, timestamptz '2026-09-16 21:00-06', timestamptz '2026-09-16 20:00-06', 'scheduled'),
('week-08', 'challenger', 'Challenger Night',          null,      8, timestamptz '2026-09-23 21:00-06', timestamptz '2026-09-23 20:00-06', 'scheduled'),
('week-09', 'challenger', 'Challenger Night',          null,      9, timestamptz '2026-09-30 21:00-06', timestamptz '2026-09-30 20:00-06', 'scheduled'),
('week-10', 'challenger', 'Last Call — Final Challenges',
 'The last night to move on the ladder.',                        10, timestamptz '2026-10-07 21:00-06', timestamptz '2026-10-07 20:00-06', 'scheduled'),
('finale',  'showdown',   'The Final Showdown',
 'Best DJ in Denver. One night, one room, $12,000 on the line.', 11, timestamptz '2026-10-14 21:00-06', timestamptz '2026-10-14 20:00-06', 'scheduled');

-- Night one's draw
insert into public.event_slots (event_id, dj_id, assigned_genre, sort_order, set_time)
select e.id, d.id, d.drawn_genre, d.display_order,
       e.starts_at + (d.display_order - 1) * interval '45 minutes'
from public.events e
join public.djs d on d.slug in ('nite-shift','kiki-vhs','dj-front-range','selecta-mo')
where e.slug = 'week-01';

-- A walk-up who has not been given a profile yet: exactly what night one produces.
insert into public.event_slots (event_id, walkup_name, assigned_genre, sort_order)
select id, 'RAY (walk-up)', 'baltimore club', 5
from public.events where slug = 'week-01';

-- ---------------------------------------------------------------- tallies

-- Plausible standing so rank-only mode has something to order.
insert into public.vote_tallies (dj_id, total_votes, today_votes, today_date)
select d.id,
       (array[412,398,377,356,341,318,297,286,240,221,190])[d.display_order],
       (array[ 38, 44, 31, 29, 27, 22, 19, 18, 15, 12,  9])[d.display_order],
       public.denver_today()
from public.djs d
where d.status = 'active';
