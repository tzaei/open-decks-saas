-- Season 2 Knockouts (internally "challenger"): no bye. With an odd number of
-- DJs, the three lowest seeds play one three-way battle and the judges pick
-- one winner; everyone else pairs top v bottom as before (1 v N-3, 2 v N-4,
-- ...). 73 DJs: 35 battles of two and one of three, 36 winners.
--
-- A battle is three-way when dj_c is set. Losers of every battle (one or two)
-- and what they were before publish are kept in losers_prior, so unpublish
-- puts back exactly that. loser_prior_status stays, set to 'active' when
-- publish marked anyone out, for the app's existing reads.
--
-- Additive and safe to run twice. Mirrors pairSeeds / decideBattle /
-- publishBattleNight in src/lib/s2-challengers.ts.

alter table public.challenger_battles add column if not exists seed_c integer;
alter table public.challenger_battles add column if not exists dj_c uuid references public.djs (id);
alter table public.challenger_battles add column if not exists score_c numeric;
alter table public.challenger_battles add column if not exists losers_prior jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'challenger_battles_score_c') then
    alter table public.challenger_battles add constraint challenger_battles_score_c check (score_c is null or score_c >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'challenger_battles_three_shape') then
    alter table public.challenger_battles add constraint challenger_battles_three_shape check (
      (dj_c is null) = (seed_c is null)
      and (dj_c is null or (dj_b is not null and dj_c <> dj_a and dj_c <> dj_b))
    );
  end if;
end $$;

alter table public.challenger_battles drop constraint if exists challenger_battles_winner;
alter table public.challenger_battles add constraint challenger_battles_winner
  check (winner is null or winner = dj_a or winner = dj_b or winner = dj_c);

create unique index if not exists challenger_battles_dj_c_idx on public.challenger_battles (season, dj_c) where dj_c is not null;

-- ------------------------------------------------------------------ lock

create or replace function public.challenger_lock(
  p_season integer,
  p_seeds jsonb,
  p_tie_order jsonb,
  p_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  v_now timestamptz := now();
  v_n integer;
  v_lo integer := 1;
  v_hi integer;
  v_pos integer := 0;
  v_open text;
  v_missing text;
begin
  perform pg_advisory_xact_lock(hashtext('challenger_lock'), p_season);
  c := public.challenger_lock_season(p_season, null);
  if c.season is not null and c.locked_at is not null then
    raise exception 'The Knockout battles are already locked.';
  end if;

  select x.label into v_open
    from (
      select e.label, e.starts_at,
             coalesce(e.vote_closes_at, (
               select max(d.voting_closes_at)
                 from public.signups s2
                 join public.djs d on d.id = s2.dj_id
                where s2.drawn_event_id = e.id and s2.status = 'drawn'
             )) as closes_at,
             exists (select 1 from public.signups s2 where s2.drawn_event_id = e.id and s2.status = 'drawn') as drawn
        from public.events e
        left join public.season_rounds sr on sr.id = e.round_id
       where e.season = p_season
         and (sr.kind = 'draw' or (e.round_id is null and e.kind = 'lottery'))
         and e.status <> 'cancelled'
         and not coalesce(e.hidden, false)
    ) x
   where x.starts_at > v_now
      or (x.drawn and (x.closes_at is null or x.closes_at > v_now))
   order by x.starts_at
   limit 1;
  if v_open is not null then
    raise exception 'Voting for “%” isn''t over yet. The battles can be locked once every Open Decks night''s voting has closed.', v_open;
  end if;

  v_n := jsonb_array_length(coalesce(p_seeds, '[]'::jsonb));
  if v_n < 2 then
    raise exception 'At least two DJs have to be still in for the Knockouts.';
  end if;
  if (select array_agg((x->>'seed')::integer order by (x->>'seed')::integer) from jsonb_array_elements(p_seeds) x)
     is distinct from (select array_agg(g) from generate_series(1, v_n) g) then
    raise exception 'The seed list has to be numbered 1 to % with no gaps.', v_n;
  end if;
  if (select count(distinct x->>'dj_id') from jsonb_array_elements(p_seeds) x) <> v_n then
    raise exception 'A DJ is in the seed list twice.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_seeds) x
      left join public.djs d on d.id = (x->>'dj_id')::uuid
     where d.id is null or d.season is distinct from p_season or d.status <> 'active'
  ) then
    raise exception 'Everyone seeded has to be a Season % DJ who is still in. Reload and look again.', p_season;
  end if;
  select string_agg(d.stage_name, ', ') into v_missing
    from public.djs d
   where d.season = p_season and d.status = 'active'
     and not exists (select 1 from jsonb_array_elements(p_seeds) x where (x->>'dj_id')::uuid = d.id);
  if v_missing is not null then
    raise exception 'Still in but not in the seed list: %. Reload and look again.', v_missing;
  end if;

  if c.season is null then
    insert into public.challenger_seasons (season) values (p_season) returning * into c;
  end if;
  delete from public.challenger_battles where season = p_season;
  delete from public.challenger_seeds where season = p_season;

  insert into public.challenger_seeds (season, seed, dj_id, event_id, place, votes)
  select p_season, (x->>'seed')::integer, (x->>'dj_id')::uuid, nullif(x->>'event_id', '')::uuid,
         (x->>'place')::integer, (x->>'votes')::integer
    from jsonb_array_elements(p_seeds) x;

  -- Odd field: the three lowest seeds play one three-way battle, the rest
  -- pair top v bottom. No bye.
  v_hi := case when v_n % 2 = 1 then v_n - 3 else v_n end;
  while v_lo < v_hi loop
    v_pos := v_pos + 1;
    insert into public.challenger_battles (season, event_id, position, seed_a, dj_a, seed_b, dj_b)
    select p_season, null, v_pos, v_lo, sa.dj_id, v_hi, sb.dj_id
      from public.challenger_seeds sa, public.challenger_seeds sb
     where sa.season = p_season and sa.seed = v_lo and sb.season = p_season and sb.seed = v_hi;
    v_lo := v_lo + 1;
    v_hi := v_hi - 1;
  end loop;
  if v_n % 2 = 1 then
    v_pos := v_pos + 1;
    insert into public.challenger_battles (season, event_id, position, seed_a, dj_a, seed_b, dj_b, seed_c, dj_c)
    select p_season, null, v_pos, v_n - 2, sa.dj_id, v_n - 1, sb.dj_id, v_n, sc.dj_id
      from public.challenger_seeds sa, public.challenger_seeds sb, public.challenger_seeds sc
     where sa.season = p_season and sa.seed = v_n - 2
       and sb.season = p_season and sb.seed = v_n - 1
       and sc.season = p_season and sc.seed = v_n;
  end if;

  update public.challenger_seasons
     set locked_at = v_now, locked_by = p_by, tie_order = coalesce(p_tie_order, '[]'::jsonb),
         confirmed_at = null, confirmed_by = null
   where season = p_season;
  return jsonb_build_object('seeds', v_n, 'battles', v_n / 2, 'bye', false, 'three_way', v_n % 2 = 1, 'locked_at', v_now);
end;
$$;

-- --------------------------------------------------------------- confirm

create or replace function public.challenger_confirm(p_season integer, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  v_now timestamptz := now();
  v_bad integer;
  e uuid;
begin
  c := public.challenger_lock_season(p_season, true);
  if c.confirmed_at is not null then
    raise exception 'The schedule is already confirmed.';
  end if;
  select count(*) into v_bad from public.challenger_battles where season = p_season and dj_b is not null and event_id is null;
  if v_bad > 0 then
    raise exception '% battle% still need a night. Put every battle on a night first.', v_bad, case when v_bad = 1 then '' else 's' end;
  end if;
  for e in select distinct event_id from public.challenger_battles where season = p_season and event_id is not null loop
    perform public.challenger_lock_night(e, p_season);
  end loop;
  update public.challenger_seasons set confirmed_at = v_now, confirmed_by = p_by where season = p_season;
  return jsonb_build_object('confirmed_at', v_now,
    'djs', (select count(*) + count(dj_b) + count(dj_c) from public.challenger_battles where season = p_season));
end;
$$;

-- ---------------------------------------------------------------- result

drop function if exists public.challenger_set_result(uuid, integer, uuid, numeric, numeric);

/**
 * The winner of one battle (null clears it) and the judges' totals: all of
 * them or none. With every total in, the winner has to have the highest
 * total; when two share it, the pick decides between them.
 */
create or replace function public.challenger_set_result(
  p_battle uuid,
  p_season integer,
  p_winner uuid,
  p_score_a numeric,
  p_score_b numeric,
  p_score_c numeric default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  b public.challenger_battles;
  ev public.events;
  v_three boolean;
  v_c numeric;
  v_max numeric;
begin
  c := public.challenger_lock_season(p_season, true);
  select * into b from public.challenger_battles where id = p_battle and season = p_season for update;
  if not found then
    raise exception 'That battle isn''t one of this season''s. Reload the page.';
  end if;
  if b.dj_b is null then
    raise exception 'That''s the bye: there''s nothing to decide.';
  end if;
  if b.event_id is null then
    raise exception 'Put this battle on a night first.';
  end if;
  ev := public.challenger_lock_night(b.event_id, p_season);
  if ev.results_published_at is not null or b.published_at is not null then
    raise exception 'Tonight''s results are published. Undo the publish first to change anything.';
  end if;
  v_three := b.dj_c is not null;
  v_c := case when v_three then p_score_c else null end;
  if p_winner is not null and p_winner is distinct from b.dj_a and p_winner is distinct from b.dj_b
     and (not v_three or p_winner is distinct from b.dj_c) then
    raise exception 'The winner has to be one of the DJs in this battle.';
  end if;
  if p_winner is not null and (
       (not v_three and (p_score_a is null) <> (p_score_b is null))
    or (v_three and not ((p_score_a is null and p_score_b is null and v_c is null)
                      or (p_score_a is not null and p_score_b is not null and v_c is not null)))
  ) then
    raise exception 'Enter every judges'' total, or leave them all blank.';
  end if;
  if p_winner is not null and p_score_a is not null and p_score_b is not null and (not v_three or v_c is not null) then
    v_max := greatest(p_score_a, p_score_b, coalesce(v_c, p_score_a));
    -- The winner has to have the top total; a tie at the top is the pick's.
    if (case when p_winner = b.dj_a then p_score_a when p_winner = b.dj_b then p_score_b else v_c end) <> v_max then
      raise exception 'The judges'' totals say another DJ wins (top total %).', v_max;
    end if;
  end if;
  update public.challenger_battles
     set winner = p_winner, score_a = p_score_a, score_b = p_score_b, score_c = v_c
   where id = b.id;
end;
$$;

-- ------------------------------------------------------- publish / undo

create or replace function public.challenger_publish_night(p_event uuid, p_season integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  ev public.events;
  v_now timestamptz := now();
  v_bad text;
  v_out uuid[];
  v_through uuid[];
begin
  c := public.challenger_lock_season(p_season, true);
  ev := public.challenger_lock_night(p_event, p_season);
  if ev.results_published_at is not null then
    raise exception 'Already published.';
  end if;
  if not exists (select 1 from public.challenger_battles where season = p_season and event_id = p_event and dj_b is not null) then
    raise exception 'No battles on this night.';
  end if;
  select string_agg(da.stage_name || ' vs ' || db.stage_name || coalesce(' vs ' || dc.stage_name, ''), ', ' order by b.position) into v_bad
    from public.challenger_battles b
    join public.djs da on da.id = b.dj_a
    join public.djs db on db.id = b.dj_b
    left join public.djs dc on dc.id = b.dj_c
   where b.season = p_season and b.event_id = p_event and b.winner is null;
  if v_bad is not null then
    raise exception 'Pick a winner for every battle first: %.', v_bad;
  end if;

  -- Lock the losers (one per battle, two in the three-way) before reading them.
  perform 1 from public.djs d
    join (
      select l.dj_id
        from public.challenger_battles b
        cross join lateral unnest(array[b.dj_a, b.dj_b, b.dj_c]) as l(dj_id)
       where b.season = p_season and b.event_id = p_event and b.dj_b is not null
         and l.dj_id is not null and l.dj_id <> b.winner
    ) x on x.dj_id = d.id
     for update of d;

  update public.challenger_battles b
     set losers_prior = (
           select jsonb_object_agg(d.id::text, d.status::text)
             from unnest(array[b.dj_a, b.dj_b, b.dj_c]) as l(dj_id)
             join public.djs d on d.id = l.dj_id
            where l.dj_id <> b.winner and d.status = 'active'
         )
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null;
  update public.challenger_battles b
     set loser_prior_status = case when b.losers_prior is null then null else 'active' end
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null;

  with changed as (
    update public.djs d
       set status = 'eliminated'
      from public.challenger_battles b
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null
       and b.losers_prior ? d.id::text
       and d.status = 'active'
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_out from changed;

  update public.challenger_battles set published_at = v_now
   where season = p_season and event_id = p_event and dj_b is not null;
  select coalesce(array_agg(winner), '{}') into v_through
    from public.challenger_battles where season = p_season and event_id = p_event and dj_b is not null;
  update public.events set results_published_at = v_now where id = p_event;

  return jsonb_build_object('eliminated', to_jsonb(v_out), 'through', to_jsonb(v_through), 'published_at', v_now);
end;
$$;

create or replace function public.challenger_unpublish_night(p_event uuid, p_season integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  ev public.events;
  v_restored uuid[];
  v_left uuid[];
begin
  c := public.challenger_lock_season(p_season, true);
  ev := public.challenger_lock_night(p_event, p_season);
  if ev.results_published_at is null
     or not exists (select 1 from public.challenger_battles where season = p_season and event_id = p_event and published_at is not null and dj_b is not null) then
    raise exception 'This night isn''t published.';
  end if;

  perform 1 from public.djs d
    join public.challenger_battles b on b.losers_prior ? d.id::text
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null
     for update of d;

  select coalesce(array_agg(d.id), '{}') into v_left
    from public.challenger_battles b
    join public.djs d on b.losers_prior ? d.id::text
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null
     and d.status <> 'eliminated';

  with restored as (
    update public.djs d
       set status = (b.losers_prior ->> d.id::text)::public.dj_status
      from public.challenger_battles b
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null
       and b.losers_prior ? d.id::text
       and d.status = 'eliminated'
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_restored from restored;

  update public.challenger_battles
     set published_at = null, loser_prior_status = null, losers_prior = null
   where season = p_season and event_id = p_event and dj_b is not null;
  update public.events set results_published_at = null where id = p_event;

  return jsonb_build_object('restored', to_jsonb(v_restored), 'left_alone', to_jsonb(v_left));
end;
$$;

-- Unlock is refused once any battle has a result; a three-way total counts too.
create or replace function public.challenger_unlock(p_season integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
begin
  c := public.challenger_lock_season(p_season, true);
  if c.confirmed_at is not null then
    raise exception 'The schedule is confirmed and the DJs have been emailed, so the battles can''t be unlocked.';
  end if;
  if exists (
    select 1 from public.challenger_battles b
     where b.season = p_season and b.dj_b is not null
       and (b.winner is not null or b.published_at is not null or b.score_a is not null or b.score_b is not null or b.score_c is not null)
  ) then
    raise exception 'A battle already has a result, so the battles can''t be unlocked.';
  end if;
  delete from public.challenger_battles where season = p_season;
  delete from public.challenger_seeds where season = p_season;
  update public.challenger_seasons set locked_at = null, locked_by = null where season = p_season;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_lock(integer, jsonb, jsonb, text)',
    'public.challenger_unlock(integer)',
    'public.challenger_confirm(integer, text)',
    'public.challenger_set_result(uuid, integer, uuid, numeric, numeric, numeric)',
    'public.challenger_publish_night(uuid, integer)',
    'public.challenger_unpublish_night(uuid, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ------------------------------------------------------------ public view

-- The same columns as before, then the third DJ of the three-way battle
-- (null on every other battle).
create or replace view public.public_challenger_battles with (security_invoker = false) as
select
  c.season,
  c.locked_at,
  (c.confirmed_at is not null) as confirmed,
  b.id            as battle_id,
  b.position,
  (b.dj_b is null) as is_bye,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else b.event_id end   as event_id,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else e.label end      as event_label,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else e.starts_at end  as event_starts_at,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else e.doors_at end   as event_doors_at,
  b.seed_a,
  b.dj_a          as a_id,
  da.slug         as a_slug,
  da.stage_name   as a_name,
  da.photo_url    as a_photo_url,
  (da.press_photo_url is not null) as a_has_press_photo,
  da.default_photo_id as a_default_photo_id,
  b.seed_b,
  b.dj_b          as b_id,
  db.slug         as b_slug,
  db.stage_name   as b_name,
  db.photo_url    as b_photo_url,
  (db.press_photo_url is not null) as b_has_press_photo,
  db.default_photo_id as b_default_photo_id,
  case when b.dj_b is null or b.published_at is not null then b.winner end as winner_id,
  case when b.dj_b is null then null else b.published_at end as published_at,
  b.seed_c,
  b.dj_c          as c_id,
  dc.slug         as c_slug,
  dc.stage_name   as c_name,
  dc.photo_url    as c_photo_url,
  (dc.press_photo_url is not null) as c_has_press_photo,
  dc.default_photo_id as c_default_photo_id
from public.challenger_seasons c
join public.challenger_battles b on b.season = c.season
left join public.events e on e.id = b.event_id
join public.djs da on da.id = b.dj_a
left join public.djs db on db.id = b.dj_b
left join public.djs dc on dc.id = b.dj_c
where c.locked_at is not null;

grant select on public.public_challenger_battles to anon, authenticated;
