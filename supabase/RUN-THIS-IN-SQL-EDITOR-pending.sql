-- OPEN DECKS — everything still waiting to be applied to the live project.
-- Paste the whole file into the Supabase SQL editor and run it once.
-- Safe to re-run: every statement is guarded.

-- ============================================================
-- 0002_admin_audit.sql
-- ============================================================
-- Admin activity log, and a superadmin role above it.
--
-- Two staff tiers: `admin` runs the competition, `superadmin` can additionally
-- see who did what. Everything an admin does is recorded here — not to police
-- anyone, but because "who closed voting?" and "who deleted that DJ?" are
-- questions that only have answers if you write them down as they happen.

-- ---------------------------------------------------------------- roles

/**
 * Superadmin implies admin. Every existing policy checks is_admin(), so
 * widening it here promotes superadmins everywhere at once rather than
 * requiring sixteen policies to learn about a second role.
 */
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'superadmin'),
    false
  );
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'superadmin',
    false
  );
$$;

-- ---------------------------------------------------------------- audit

create table if not exists public.admin_audit (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid,
  actor_email  text,
  -- Verb-ish and stable, e.g. 'sign_in', 'dj.update', 'settings.update'.
  action       text not null,
  -- What was touched, in whatever shape the action needs.
  detail       jsonb not null default '{}'::jsonb,
  -- Derived from the user agent at write time: reading a raw UA string in a
  -- table is a chore, and "was this done from someone's phone at the venue?"
  -- is the actual question.
  device       text check (device in ('mobile', 'tablet', 'desktop', 'unknown')),
  user_agent   text,
  ip_hash      text,
  created_at   timestamptz not null default now()
);

create index if not exists admin_audit_time_idx on public.admin_audit (created_at desc);
create index if not exists admin_audit_actor_idx on public.admin_audit (actor_email, created_at desc);

alter table public.admin_audit enable row level security;

-- Only superadmins read it, and nobody edits or deletes it through the API —
-- an audit log an admin can quietly rewrite is not an audit log. Writes happen
-- through the service role in route handlers and server actions.
create policy admin_audit_superadmin_read on public.admin_audit
  for select to authenticated
  using (public.is_superadmin());

revoke all on public.admin_audit from anon, authenticated;
grant select on public.admin_audit to authenticated;
grant select, insert on public.admin_audit to service_role;

-- ============================================================
-- 0003_site_copy.sql
-- ============================================================
-- Editable page copy.
--
-- Only overrides live here. The defaults are in the application code, so this
-- table starts empty and stays sparse: a row exists only for a line someone
-- has actually changed. That keeps "reset to default" a delete rather than a
-- second copy of every sentence to maintain.

create table if not exists public.site_copy (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.site_copy enable row level security;

-- The public site reads copy through the service role during render, so anon
-- needs no access at all. Staff read and write it through the admin panel.
create policy site_copy_admin_all on public.site_copy
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.site_copy from anon, authenticated;
grant select, insert, update, delete on public.site_copy to authenticated;
grant select, insert, update, delete on public.site_copy to service_role;

-- ============================================================
-- 0004_dj_agreement.sql
-- ============================================================
-- Whether a DJ has signed the competition agreement.
--
-- The agreement itself is a paper form signed at the venue and filed there.
-- This column is only the record that it happened, so staff can see at a glance
-- who still needs to sign before they play. Nothing about it is public: the
-- column sits on a table anon can only read through the standings view, and
-- that view never selects it.

alter table public.djs
  add column if not exists signed_agreement boolean not null default false;

comment on column public.djs.signed_agreement is
  'Paper agreement signed at the venue and filed there. Admin-only.';

-- ============================================================
-- 0005_final_standings.sql
-- ============================================================
-- A fourth standings mode: the result.
--
-- 'final' is what the board becomes once the competition is over — the winner,
-- the runners-up, and every final vote count on the record. It differs from
-- 'public' in meaning rather than in data: 'public' is a live scoreboard that
-- is still moving, 'final' is a published result that isn't.

alter type tally_visibility add value if not exists 'final';

-- The view compares the setting as text on purpose. A new enum label cannot be
-- referenced in the same transaction that adds it, and this file is meant to be
-- pasted into the SQL editor and run in one go.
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
  case when s.tally_visibility::text in ('public', 'final')
       then coalesce(t.total_votes, 0) end as total_votes,
  case when s.tally_visibility::text in ('public', 'final') then coalesce(
         case when t.today_date = public.denver_today() then t.today_votes else 0 end, 0)
  end as today_votes,
  s.tally_visibility
from public.djs d
left join public.vote_tallies t on t.dj_id = d.id
cross join public.settings s
where d.status = 'active';

grant select on public.standings to anon, authenticated;

