-- Sign-ups belong to a season.
--
-- Until now an email could appear in `signups` once, ever, and the sign-up
-- form saved by upserting on email. A Season 1 entrant signing up for Season 2
-- therefore overwrote their own Season 1 row: the agreement they signed for
-- Season 1 was replaced, and they kept Season 1's status ("drawn") and DJ link,
-- so they never appeared in Season 2's hat.
--
-- Each entry now records its season, and an email is unique per season. The
-- form upserts on (season, email): signing up twice for the same season still
-- updates the one entry; a new season makes a new one.
--
-- Additive: existing rows are all Season 1 and keep everything they had.

alter table public.signups
  add column if not exists season integer not null default 1;

-- Agreement 1.4 is the first Season 2 agreement (see src/lib/seasons.ts).
update public.signups
   set season = 2
 where season = 1
   and (split_part(terms_version, '.', 1)::int > 1
        or (split_part(terms_version, '.', 1)::int = 1
            and nullif(split_part(terms_version, '.', 2), '')::int >= 4));

create unique index if not exists signups_season_email_key
  on public.signups (season, email);

-- The old one-email-ever rule, now replaced by the per-season index above.
alter table public.signups drop constraint if exists signups_email_key;
drop index if exists public.signups_email_key;

create index if not exists signups_season_idx
  on public.signups (season, status, created_at desc);
