-- A venue request sees only its own venue, and can't change venues.
\set ON_ERROR_STOP 1
begin;
insert into public.venues (id, slug, name) values
  ('11111111-1111-1111-1111-111111111111', 'bar-one', 'Bar One'),
  ('22222222-2222-2222-2222-222222222222', 'bar-two', 'Bar Two');

-- A bad time zone is refused.
do $$ begin
  insert into public.venues (slug, name, timezone) values ('bar-three', 'Bar Three', 'Mars/Olympus');
  raise exception 'bad time zone was accepted';
exception when raise_exception then
  if sqlerrm = 'bad time zone was accepted' then raise; end if;
end $$;

set local role venue_server;
set local request.jwt.claims = '{"role":"venue_server","venue_id":"11111111-1111-1111-1111-111111111111"}';
do $$ begin
  if (select count(*) from public.venues) <> 1 then raise exception 'venue_server saw other venues'; end if;
  if (select slug from public.venues) <> 'bar-one' then raise exception 'wrong venue'; end if;
  -- Existing tables show nothing until they have venue_id (0073): fail closed.
  if exists (select 1 from public.djs) then raise exception 'djs visible without a venue rule'; end if;
end $$;

-- No pass, no venue.
set local request.jwt.claims = '{"role":"venue_server"}';
do $$ begin
  if exists (select 1 from public.venues) then raise exception 'saw a venue with no pass'; end if;
end $$;
set local request.jwt.claims = '{"role":"venue_server","venue_id":"not-a-uuid"}';
do $$ begin
  if exists (select 1 from public.venues) then raise exception 'saw a venue with a junk pass'; end if;
end $$;

-- A venue can't rename itself or change its status.
set local request.jwt.claims = '{"role":"venue_server","venue_id":"11111111-1111-1111-1111-111111111111"}';
do $$ begin
  update public.venues set status = 'active';
  raise exception 'venue_server changed its own status';
exception when insufficient_privilege then null;
end $$;
rollback;

-- v1: Mountain time only (0077).
begin;
do $$ begin
  insert into public.venues (slug, name, timezone) values ('ny-bar', 'NY Bar', 'America/New_York');
  raise exception 'a non-Mountain venue was accepted';
exception when check_violation then null;
end $$;
rollback;
