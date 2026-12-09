-- The public key and signed-in staff can't read any venue's data directly.
\set ON_ERROR_STOP 1
begin;
select public.create_venue('bar-one', 'Bar One') as a \gset
insert into public.djs (venue_id, slug, stage_name, status) values (:'a', 'dj-nova', 'DJ Nova', 'active');
set local role anon;
do $$ begin
  perform 1 from public.djs;
  raise exception 'anon read djs';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.public_djs;
  raise exception 'anon read public_djs';
exception when insufficient_privilege then null;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","aal":"aal2","app_metadata":{"role":"admin"}}', true);
do $$ begin
  perform 1 from public.signups;
  raise exception 'a signed-in admin read signups directly';
exception when insufficient_privilege then null;
end $$;
rollback;
