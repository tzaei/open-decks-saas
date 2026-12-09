-- Many venues, one database (docs/saas-architecture.md).
--
-- This adds the venues themselves, who runs each one, and the database role
-- the site uses for a request that belongs to one venue. On its own it
-- changes nothing for existing tables: `venue_server` gets no rows from them
-- until 0073 gives every table a venue_id and its policies. Fail closed.

-- ---------------------------------------------------------------- venues

create table if not exists public.venues (
  id uuid primary key default gen_random_uuid(),
  -- The venue's address on the platform: <slug>.<platform domain>.
  slug text not null unique
    check (slug ~ '^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,39}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  -- Their own domain (Pro), lowercase, no scheme. Null for none.
  custom_domain text unique check (custom_domain is null or custom_domain = lower(custom_domain)),
  -- Every "today", "tonight" and send time is worked out in this zone.
  timezone text not null default 'America/Denver',
  -- The look: one of the ready-made templates, or a custom build.
  template text not null default 'neon' check (template in ('neon', 'retro', 'street', 'custom')),
  -- trial → active (paid) → paused or cancelled. Nothing here locks a night
  -- in progress; see the never-lock rule in the plan.
  status text not null default 'trial' check (status in ('trial', 'active', 'paused', 'cancelled')),
  trial_ends_at timestamptz default now() + interval '7 days',
  created_at timestamptz not null default now()
);
alter table public.venues enable row level security;

-- A time zone Postgres doesn't know would break every date on the site.
create or replace function public.venues_check_timezone()
returns trigger language plpgsql as $$
begin
  perform now() at time zone new.timezone;
  return new;
exception when others then
  raise exception 'unknown time zone: %', new.timezone;
end;
$$;
drop trigger if exists venues_check_timezone on public.venues;
create trigger venues_check_timezone before insert or update of timezone on public.venues
  for each row execute function public.venues_check_timezone();

-- ---------------------------------------------------------------- members

-- Who runs which venue. Replaces the single-venue app_metadata.role.
-- door = check-in, the draw, walk-ins and voting on the night, nothing else,
-- and doesn't count as an admin seat.
create table if not exists public.venue_members (
  venue_id uuid not null references public.venues (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('superadmin', 'admin', 'door')),
  created_at timestamptz not null default now(),
  primary key (venue_id, user_id)
);
create index if not exists venue_members_user on public.venue_members (user_id);
alter table public.venue_members enable row level security;

-- ---------------------------------------------------------------- the venue role

do $$ begin
  create role venue_server nologin noinherit;
exception when duplicate_object then null; end $$;
-- Never bypasses row-level security: that is the whole point of it.
alter role venue_server nobypassrls;
grant venue_server to authenticator;

grant usage on schema public to venue_server;
grant select, insert, update, delete on all tables in schema public to venue_server;
grant usage, select on all sequences in schema public to venue_server;
grant execute on all functions in schema public to venue_server;
alter default privileges in schema public grant select, insert, update, delete on tables to venue_server;
alter default privileges in schema public grant usage, select on sequences to venue_server;
alter default privileges in schema public grant execute on functions to venue_server;

-- The venue a request is for, from its venue pass. Null when there is none,
-- which matches no rows.
create or replace function public.current_venue()
returns uuid
language sql
stable
as $$
  -- Read straight from the claims PostgREST sets, not auth.jwt(): the auth
  -- schema belongs to Supabase, and venue_server needn't be let into it.
  with c as (
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'venue_id' as v
  )
  select case
    when v ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v::uuid
  end
  from c
$$;

-- A venue request sees its own venue row and its own members, nothing else.
drop policy if exists venues_own on public.venues;
create policy venues_own on public.venues for select to venue_server using (id = public.current_venue());
drop policy if exists venue_members_own on public.venue_members;
create policy venue_members_own on public.venue_members for all to venue_server
  using (venue_id = public.current_venue()) with check (venue_id = public.current_venue());

-- Changing a venue's slug, domain, status or trial is a platform job
-- (service role), never something a venue request can do to itself.
revoke insert, update, delete on public.venues from venue_server;
