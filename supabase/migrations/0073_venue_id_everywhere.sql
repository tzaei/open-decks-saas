-- Every venue-owned row says which venue it belongs to, and the venue_server
-- role sees only its own venue's rows (docs/saas-architecture.md, step 3).
--
-- Written for a fresh SaaS database. The few rows earlier migrations insert
-- are The Warehouse's (Season 2's dates, its settings and billing row); they
-- are removed here, and each new venue gets its own (create_venue, below).

-- ---------------------------------------------------------------- Tavern rows out

delete from public.competition_weeks;
delete from public.events;
delete from public.membership;
delete from public.settings;

-- ---------------------------------------------------------------- venue_id

do $$
declare
  t text;
  tables text[] := array[
    'admin_audit', 'auto_emails', 'challenger_arrivals', 'challenger_battles',
    'challenger_holds', 'challenger_published', 'challenger_seasons', 'challenger_seeds',
    'challenges', 'competition_weeks', 'contact_messages', 'dj_media', 'dj_photos',
    'dj_points', 'djs', 'door_devices', 'email_campaigns', 'email_recipients',
    'event_slots', 'events', 'ip_registrations', 'membership', 'press_photo_pool',
    'round_scores', 'scheduled_jobs', 'season_rounds', 'settings', 'signups', 'site_copy',
    'vote_tallies', 'voter_reminder_log', 'voter_tokens', 'voters', 'votes'
  ];
begin
  foreach t in array tables loop
    -- Delete anything still unowned (a fresh database has none) so the column can be required.
    execute format('alter table public.%I add column if not exists venue_id uuid', t);
    execute format('delete from public.%I where venue_id is null', t);
    execute format('alter table public.%I alter column venue_id set default public.current_venue()', t);
    execute format('alter table public.%I alter column venue_id set not null', t);
    execute format(
      'alter table public.%I add constraint %I foreign key (venue_id) references public.venues (id) on delete cascade',
      t, t || '_venue_fk');
    execute format('create index if not exists %I on public.%I (venue_id)', t || '_venue_idx', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists venue_isolation on public.%I', t);
    execute format(
      'create policy venue_isolation on public.%I for all to venue_server
         using (venue_id = public.current_venue()) with check (venue_id = public.current_venue())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- one-per-venue rows

-- settings and membership were one row for the whole site (id = true). Now
-- one row per venue. `id` stays (always true) so existing code that reads
-- `.eq("id", true)` keeps working: the venue rule leaves one row to match.
alter table public.settings drop constraint settings_pkey;
alter table public.settings add primary key (venue_id);
alter table public.membership drop constraint membership_pkey;
alter table public.membership add primary key (venue_id);

-- ---------------------------------------------------------------- unique per venue, not per platform

-- Keys a person picks or a venue counts (slugs, seasons, dates, email
-- hashes) must be unique within a venue: two venues can both have a DJ
-- called dj-nova. Random tokens and per-row uuids stay unique everywhere.

alter table public.site_copy drop constraint site_copy_pkey;
alter table public.site_copy add primary key (venue_id, key);

alter table public.djs drop constraint djs_slug_key;
alter table public.djs add constraint djs_slug_key unique (venue_id, slug);
drop index if exists public.djs_ladder_rank_key;
create unique index djs_ladder_rank_key on public.djs (venue_id, ladder_rank) where ladder_rank is not null;

alter table public.events drop constraint events_slug_key;
alter table public.events add constraint events_slug_key unique (venue_id, slug);

alter table public.competition_weeks drop constraint competition_weeks_pkey;
alter table public.competition_weeks add primary key (venue_id, week_of);

alter table public.voters drop constraint voters_email_hash_key;
alter table public.voters add constraint voters_email_hash_key unique (venue_id, email_hash);

drop index if exists public.signups_season_email_key;
create unique index signups_season_email_key on public.signups (venue_id, season, email);

alter table public.ip_registrations drop constraint ip_registrations_pkey;
alter table public.ip_registrations add primary key (venue_id, ip_hash, reg_date);

alter table public.press_photo_pool drop constraint press_photo_pool_original_ref_key;
alter table public.press_photo_pool add constraint press_photo_pool_original_ref_key unique (venue_id, original_ref);

alter table public.door_devices drop constraint door_devices_code_hash_key;
alter table public.door_devices add constraint door_devices_code_hash_key unique (venue_id, code_hash);

-- Challenger seasons are numbered per venue; the tables that point at a
-- season point at the venue's season.
alter table public.challenger_battles drop constraint if exists challenger_battles_season_fkey;
alter table public.challenger_seeds drop constraint if exists challenger_seeds_season_fkey;
alter table public.challenger_seasons drop constraint challenger_seasons_pkey;
alter table public.challenger_seasons add primary key (venue_id, season);
alter table public.challenger_battles add constraint challenger_battles_season_fkey
  foreign key (venue_id, season) references public.challenger_seasons (venue_id, season) on delete cascade;
alter table public.challenger_seeds add constraint challenger_seeds_season_fkey
  foreign key (venue_id, season) references public.challenger_seasons (venue_id, season) on delete cascade;
alter table public.challenger_seeds drop constraint challenger_seeds_pkey;
alter table public.challenger_seeds add primary key (venue_id, season, seed);
alter table public.challenger_holds drop constraint challenger_holds_pkey;
alter table public.challenger_holds add primary key (venue_id, season, dj_id);
alter table public.challenger_published drop constraint challenger_published_pkey;
alter table public.challenger_published add primary key (venue_id, season, dj_id);

-- ---------------------------------------------------------------- views obey the venue rule

-- A view normally reads as its owner, which skips row-level security. As
-- the caller instead, a venue sees only its own rows through it.
do $$
declare v text;
begin
  for v in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' loop
    execute format('alter view public.%I set (security_invoker = true)', v);
  end loop;
end $$;

-- ---------------------------------------------------------------- functions obey the venue rule

-- Functions marked security definer also skip row-level security. Those the
-- server calls for one venue now run as the caller (venue_server), so the
-- venue rule applies inside them too. The service role, which skips the rule
-- anyway, sees no change. Left as they were:
--   is_admin, is_superadmin, dj_voting_open: read only the caller's token or one row by id.
--   billing_locked: still the single-venue lock; replaced in the billing step.
--   call_hourly_check: a platform job across venues.
--   venues_check_timezone, current_venue: no venue data.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and p.proname not in ('is_admin', 'is_superadmin', 'dj_voting_open', 'billing_locked', 'call_hourly_check')
  loop
    execute format('alter function %s security invoker', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- a new venue

-- Makes a venue with the rows every venue needs from day one. A platform
-- job (service role): called when someone signs up.
create or replace function public.create_venue(p_slug text, p_name text, p_timezone text default 'America/Denver')
returns uuid
language plpgsql
as $$
declare v uuid;
begin
  insert into public.venues (slug, name, timezone) values (p_slug, p_name, p_timezone) returning id into v;
  insert into public.settings (venue_id) values (v);
  insert into public.membership (venue_id, plan_id) values (v, 'pro');
  return v;
end;
$$;
revoke all on function public.create_venue(text, text, text) from public, anon, authenticated, venue_server;

-- ---------------------------------------------------------------- two functions that read one venue's row

-- Voting is open for a DJ only if their own venue's switch is on. (This read
-- "the" settings row; with many venues there are many.)
create or replace function public.dj_voting_open(dj uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $$
  select coalesce(
    (select d.voting_opens_at is not null
        and now() >= d.voting_opens_at
        and now() <  d.voting_closes_at
        -- The venue's switch still wins. A closed competition closes every window.
        and coalesce((select s.voting_open from public.settings s where s.venue_id = d.venue_id), false)
       from public.djs d
      where d.id = dj),
    false)
$$;

-- The billing lock, for one venue only. It used to read "the" billing keys,
-- which with many venues could lock one venue for another's bill. Until the
-- billing step gives it the venue properly, a call without a venue never
-- locks: never cutting off a venue by mistake beats enforcing a bill.
create or replace function public.billing_locked(p_venue uuid default public.current_venue())
returns boolean
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  v_mode text;
  v_on text;
  v_claimed text;
  v_settled boolean;
  v_due boolean;
  v_pending boolean;
  v_tz text;
begin
  if p_venue is null then
    return false;
  end if;
  select timezone into v_tz from public.venues where id = p_venue;
  select lower(nullif(trim(value), '')) into v_mode from public.site_copy where venue_id = p_venue and key = 'billing.lock';
  select nullif(trim(value), '') into v_on from public.site_copy where venue_id = p_venue and key = 'billing.lock_on';
  select nullif(trim(value), '') into v_claimed from public.site_copy where venue_id = p_venue and key = 'billing.claimed_at';
  v_mode := coalesce(v_mode, '');
  v_settled := v_mode in ('paid', 'off');
  v_due := v_on ~ '^\d{4}-\d{2}-\d{2}$' and (now() at time zone coalesce(v_tz, 'America/Denver'))::date > v_on::date;
  v_pending := not v_settled and v_claimed is not null
    and v_claimed::timestamptz > now() - interval '48 hours'
    and v_claimed::timestamptz <= now() + interval '1 minute';
  return not coalesce(v_pending, false) and (v_mode = 'on' or (not v_settled and coalesce(v_due, false)));
exception when others then
  return false;
end;
$$;
drop function if exists public.billing_locked();
grant execute on function public.billing_locked(uuid) to authenticated, venue_server;
