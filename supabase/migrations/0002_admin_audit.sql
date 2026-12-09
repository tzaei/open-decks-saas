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
