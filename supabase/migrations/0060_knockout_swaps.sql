-- Knockouts: change who's battling after the schedule is set, for when
-- somebody can't make their night.
--
--   challenger_swap_djs(p_season, p_dj_a, p_dj_b): two DJs in two different
--     battles trade places (each keeps their own seed). Their opponents stay
--     put. Works across nights. Everyone whose night or opponent changed gets
--     the "Your battle moved" email from the hourly check.
--   challenger_drop_from_three_way(p_season, p_dj): takes one DJ out of the
--     three-way battle, which becomes a normal head-to-head. The DJ is marked
--     out of the competition (status 'eliminated', still on the public site).
--
-- Both refuse a battle that has started: a winner, judges' scores, door
-- tickets, or a published night. Additive and safe to run twice.

-- "A DJ is in one battle" stays, but is checked at the end of a change rather
-- than row by row, so two DJs can trade places in one go.
alter table public.challenger_battles drop constraint if exists challenger_battles_season_dj_a_key;
alter table public.challenger_battles
  add constraint challenger_battles_season_dj_a_key unique (season, dj_a) deferrable initially immediate;
drop index if exists public.challenger_battles_dj_b_idx;
alter table public.challenger_battles drop constraint if exists challenger_battles_season_dj_b_key;
alter table public.challenger_battles
  add constraint challenger_battles_season_dj_b_key unique (season, dj_b) deferrable initially immediate;
drop index if exists public.challenger_battles_dj_c_idx;
alter table public.challenger_battles drop constraint if exists challenger_battles_season_dj_c_key;
alter table public.challenger_battles
  add constraint challenger_battles_season_dj_c_key unique (season, dj_c) deferrable initially immediate;

create or replace function public.challenger_swap_djs(p_season integer, p_dj_a uuid, p_dj_b uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  x public.challenger_battles;
  y public.challenger_battles;
  sx text;
  sy text;
  seed_x integer;
  seed_y integer;
begin
  if p_dj_a is null or p_dj_b is null or p_dj_a = p_dj_b then
    raise exception 'Pick two different DJs.';
  end if;
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;

  select * into x from public.challenger_battles
   where season = p_season and p_dj_a in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'The first DJ isn''t in a Knockout battle.'; end if;
  select * into y from public.challenger_battles
   where season = p_season and p_dj_b in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'The second DJ isn''t in a Knockout battle.'; end if;
  if x.id = y.id then
    raise exception 'Those two are in the same battle already.';
  end if;

  -- Neither battle can have started.
  if x.winner is not null or y.winner is not null
     or x.published_at is not null or y.published_at is not null then
    raise exception 'One of those battles is already decided. Undo its result first.';
  end if;
  if x.score_a is not null or x.score_b is not null or x.score_c is not null
     or y.score_a is not null or y.score_b is not null or y.score_c is not null then
    raise exception 'One of those battles already has judges'' scores. Clear them first.';
  end if;
  if x.tickets_a + x.tickets_b + coalesce(x.tickets_c, 0) + y.tickets_a + y.tickets_b + coalesce(y.tickets_c, 0) > 0 then
    raise exception 'One of those battles already has door tickets. Take them off the Door sheet first.';
  end if;
  if x.event_id is not null then perform public.challenger_lock_night(x.event_id, p_season); end if;
  if y.event_id is not null and y.event_id is distinct from x.event_id then
    perform public.challenger_lock_night(y.event_id, p_season);
  end if;
  if exists (select 1 from public.events e where e.id in (x.event_id, y.event_id) and e.results_published_at is not null) then
    raise exception 'That night''s results are published already.';
  end if;

  sx := case p_dj_a when x.dj_a then 'a' when x.dj_b then 'b' else 'c' end;
  sy := case p_dj_b when y.dj_a then 'a' when y.dj_b then 'b' else 'c' end;
  seed_x := case sx when 'a' then x.seed_a when 'b' then x.seed_b else x.seed_c end;
  seed_y := case sy when 'a' then y.seed_a when 'b' then y.seed_b else y.seed_c end;

  update public.challenger_battles set
    dj_a = case when sx = 'a' then p_dj_b else dj_a end, seed_a = case when sx = 'a' then seed_y else seed_a end,
    dj_b = case when sx = 'b' then p_dj_b else dj_b end, seed_b = case when sx = 'b' then seed_y else seed_b end,
    dj_c = case when sx = 'c' then p_dj_b else dj_c end, seed_c = case when sx = 'c' then seed_y else seed_c end,
    judge_scores = null
   where id = x.id;
  update public.challenger_battles set
    dj_a = case when sy = 'a' then p_dj_a else dj_a end, seed_a = case when sy = 'a' then seed_x else seed_a end,
    dj_b = case when sy = 'b' then p_dj_a else dj_b end, seed_b = case when sy = 'b' then seed_x else seed_b end,
    dj_c = case when sy = 'c' then p_dj_a else dj_c end, seed_c = case when sy = 'c' then seed_x else seed_c end,
    judge_scores = null
   where id = y.id;

  return jsonb_build_object('battle_a', x.id, 'battle_b', y.id);
end;
$$;

create or replace function public.challenger_drop_from_three_way(p_season integer, p_dj uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  b public.challenger_battles;
begin
  c := public.challenger_lock_season(p_season, true);
  select * into b from public.challenger_battles
   where season = p_season and p_dj in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'That DJ isn''t in a Knockout battle.'; end if;
  if b.dj_c is null then
    raise exception 'That battle isn''t the three-way. To replace someone in a head-to-head, swap them with another DJ.';
  end if;
  if b.winner is not null or b.published_at is not null
     or b.score_a is not null or b.score_b is not null or b.score_c is not null
     or b.tickets_a + b.tickets_b + coalesce(b.tickets_c, 0) > 0 then
    raise exception 'That battle has started (scores, tickets or a result). Clear them first.';
  end if;
  if b.event_id is not null then perform public.challenger_lock_night(b.event_id, p_season); end if;

  if p_dj = b.dj_c then
    update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = b.id;
  elsif p_dj = b.dj_b then
    update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = b.id;
  else
    -- Keep the higher seed in front.
    update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = b.id;
  end if;

  update public.djs set status = 'eliminated' where id = p_dj and status = 'active';
  return jsonb_build_object('battle', b.id);
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_swap_djs(integer, uuid, uuid)',
    'public.challenger_drop_from_three_way(integer, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- A swap emails the DJs straight away: the app starts the email run itself
-- (it is idempotent: nothing is ever sent twice) instead of waiting for :05.
grant execute on function public.call_hourly_check() to service_role;
