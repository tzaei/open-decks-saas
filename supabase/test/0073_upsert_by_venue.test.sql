-- The site saves settings with "insert, or update if that key exists" and
-- never names the venue: the venue comes from the pass. Check that's still
-- one row per venue and key.
\set ON_ERROR_STOP 1
begin;
select public.create_venue('bar-one', 'Bar One') as a \gset
select public.create_venue('bar-two', 'Bar Two') as b \gset
set local role venue_server;
select set_config('request.jwt.claims', json_build_object('venue_id', :'a')::text, true);
insert into public.site_copy (key, value) values ('k', 'one') on conflict (venue_id, key) do update set value = excluded.value;
insert into public.site_copy (key, value) values ('k', 'one again') on conflict (venue_id, key) do update set value = excluded.value;
select set_config('request.jwt.claims', json_build_object('venue_id', :'b')::text, true);
insert into public.site_copy (key, value) values ('k', 'two') on conflict (venue_id, key) do update set value = excluded.value;
reset role;
do $$ begin
  if (select count(*) from public.site_copy where key = 'k') <> 2 then raise exception 'expected one row per venue'; end if;
  if (select value from public.site_copy s join public.venues v on v.id = s.venue_id where v.slug = 'bar-one' and key = 'k') <> 'one again' then
    raise exception 'update went to the wrong row';
  end if;
end $$;
rollback;
