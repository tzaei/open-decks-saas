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
