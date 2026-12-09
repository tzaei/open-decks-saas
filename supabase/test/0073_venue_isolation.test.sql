-- Two venues on one database never see or touch each other's rows.
\set ON_ERROR_STOP 1
begin;
select public.create_venue('bar-one', 'Bar One') as a \gset
select public.create_venue('bar-two', 'Bar Two', 'America/New_York') as b \gset
update public.settings set voting_open = true where venue_id = :'a';

-- As Bar One.
set local role venue_server;
select set_config('request.jwt.claims', json_build_object('role','venue_server','venue_id', :'a')::text, true);
insert into public.djs (slug, stage_name, voting_opens_at, voting_closes_at)
  values ('dj-nova', 'DJ Nova', now() - interval '1 hour', now() + interval '1 day');
insert into public.site_copy (key, value) values ('home.title', 'Bar One nights');
insert into public.voters (email_hash, email_encrypted) values ('h1', 'e1');
insert into public.votes (dj_id, voter_id) select d.id, v.id from public.djs d, public.voters v;

-- As Bar Two: the same slug and key are fine here, and Bar One's rows are invisible.
select set_config('request.jwt.claims', json_build_object('role','venue_server','venue_id', :'b')::text, true);
insert into public.djs (slug, stage_name) values ('dj-nova', 'A different DJ Nova');
insert into public.site_copy (key, value) values ('home.title', 'Bar Two nights');
do $$ begin
  if (select count(*) from public.djs) <> 1 then raise exception 'Bar Two saw Bar One''s DJs'; end if;
  if (select stage_name from public.djs) <> 'A different DJ Nova' then raise exception 'wrong DJ'; end if;
  if (select value from public.site_copy where key = 'home.title') <> 'Bar Two nights' then raise exception 'wrong copy'; end if;
  if exists (select 1 from public.votes) or exists (select 1 from public.vote_tallies) then raise exception 'saw Bar One''s votes'; end if;
  if (select count(*) from public.settings) <> 1 then raise exception 'saw more than one settings row'; end if;
  if exists (select 1 from public.public_djs where stage_name = 'DJ Nova') then raise exception 'a view leaked Bar One'; end if;
  -- Bar Two's settings say voting is closed, and that's what Bar Two sees.
  if (select voting_open from public.settings) then raise exception 'wrong settings row'; end if;
end $$;

-- Bar Two can't write into Bar One, even naming it outright.
do $$ begin
  execute format('insert into public.djs (venue_id, slug, stage_name) values (%L, ''sneaky'', ''Sneaky'')',
    (select id from public.venues where slug = 'bar-two') ) ;
end $$;
do $$
declare one uuid;
begin
  reset role;
  select id into one from public.venues where slug = 'bar-one';
  set local role venue_server;
  begin
    execute format('insert into public.djs (venue_id, slug, stage_name) values (%L, ''sneaky2'', ''Sneaky'')', one);
    raise exception 'wrote into another venue';
  exception when insufficient_privilege then null;
  end;
  update public.djs set stage_name = 'hacked' where venue_id = one;
  delete from public.djs where venue_id = one;
end $$;

reset role;
do $$ begin
  if (select stage_name from public.djs d join public.venues v on v.id = d.venue_id where v.slug = 'bar-one' and d.slug = 'dj-nova') <> 'DJ Nova' then
    raise exception 'Bar Two changed Bar One''s DJ';
  end if;
  -- The vote counted once, for Bar One's DJ, in Bar One.
  if (select total_votes from public.vote_tallies t join public.venues v on v.id = t.venue_id where v.slug = 'bar-one') <> 1 then
    raise exception 'vote tally wrong';
  end if;
  -- Voting-open reads each DJ's own venue switch.
  if not (select public.dj_voting_open(d.id) from public.djs d join public.venues v on v.id = d.venue_id where v.slug = 'bar-one') then
    raise exception 'Bar One voting should be open';
  end if;
end $$;

-- No pass, no rows, and nothing can be written without a venue.
set local role venue_server;
select set_config('request.jwt.claims', '{"role":"venue_server"}', true);
do $$ begin
  if exists (select 1 from public.djs) then raise exception 'saw DJs with no venue'; end if;
  begin
    insert into public.djs (slug, stage_name) values ('orphan', 'Orphan');
    raise exception 'wrote a row with no venue';
  exception when not_null_violation or insufficient_privilege then null;
  end;
end $$;

-- The billing lock reads only the venue it's asked about.
reset role;
insert into public.site_copy (venue_id, key, value) values (:'a', 'billing.lock', 'on');
do $$ begin
  if not public.billing_locked((select id from public.venues where slug = 'bar-one')) then raise exception 'Bar One should be locked'; end if;
  if public.billing_locked((select id from public.venues where slug = 'bar-two')) then raise exception 'Bar Two locked for Bar One''s bill'; end if;
  if public.billing_locked(null) then raise exception 'locked with no venue'; end if;
end $$;
rollback;
