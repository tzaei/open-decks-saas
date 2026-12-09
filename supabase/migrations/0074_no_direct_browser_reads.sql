-- Browsers no longer read or write venue data directly.
--
-- With one venue, the public key (anon) and signed-in staff (authenticated)
-- could read some tables straight from the database, under policies like
-- "staff read signups: is_admin()". With many venues that is a leak: an admin
-- at one venue is "an admin" to those policies at every venue, and the
-- public key sees every venue's public rows mixed together.
--
-- The site now reads every venue's data on the server, as that venue
-- (venue_server, 0072/0073), and filters what's public itself
-- (src/lib/data.ts). Browsers use Supabase only to sign in.

do $$
declare
  t text;
  p record;
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
  loop
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and policyname <> 'venue_isolation'
      and not (roles && array['venue_server']::name[])
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- Sequences too (nothing in a browser should be numbering rows).
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
