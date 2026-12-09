-- Two-step sign-in for staff. A session only counts as staff once it has
-- passed the authenticator-app code (aal2), so a stolen password alone reads
-- or changes nothing, even going straight at the database with the public
-- key. Kept in step with getAdminUser() in src/lib/admin.ts.
create or replace function public.is_admin()
returns boolean
language sql
stable security definer
set search_path to 'public', 'auth'
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'superadmin')
      and (auth.jwt() ->> 'aal') = 'aal2',
    false
  );
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable security definer
set search_path to 'public', 'auth'
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'superadmin'
      and (auth.jwt() ->> 'aal') = 'aal2',
    false
  );
$$;
