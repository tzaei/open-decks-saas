-- Knockouts on the night: a DJ who doesn't show up, and door tickets that
-- follow their DJ.
--
-- challenger_no_show(p_season, p_dj, p_mode, p_target):
--   the DJ is out of the competition (status 'eliminated'; their door tickets
--   don't count). Their battle:
--   * a three-way: the other two play head to head (their tickets kept);
--   * a head-to-head, p_mode 'through': the opponent goes straight through
--     to the Quarter Finals (the battle becomes a bye, already won);
--   * a head-to-head, p_mode 'join': the opponent joins p_target (another
--     head-to-head) as its third DJ, a three-way, with their door tickets;
--     the empty battle is removed.
--   Allowed with door tickets in (they're the night's), not once a battle has
--   judges' scores, a winner or a published night.
--
-- challenger_swap_djs: door tickets now go with their DJ, so a swap works
-- after doors open (still not once judges' scores are in).

create or replace function public.challenger_no_show(p_season integer, p_dj uuid, p_mode text, p_target uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  t public.challenger_battles;
  v_opp uuid;
  v_opp_seed integer;
  v_opp_tix integer;
begin
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;

  select * into s from public.challenger_battles where season = p_season and p_dj in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'That DJ isn''t in a Knockout battle.'; end if;
  if s.dj_b is null then raise exception 'That DJ is already straight through.'; end if;
  if s.winner is not null or s.published_at is not null or s.score_a is not null or s.score_b is not null or s.score_c is not null then
    raise exception 'That battle already has judges'' scores or a result. Clear them on Run the battles first.';
  end if;
  if s.event_id is not null then perform public.challenger_lock_night(s.event_id, p_season); end if;
  if exists (select 1 from public.events e where e.id = s.event_id and e.results_published_at is not null) then
    raise exception 'That night''s results are published already.';
  end if;

  if s.dj_c is not null then
    -- Out of a three-way; the other two (and their tickets) stay, higher seed first.
    if p_dj = s.dj_c then
      update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    elsif p_dj = s.dj_b then
      update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, tickets_b = tickets_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    else
      update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, tickets_a = tickets_b, dj_b = dj_c, seed_b = seed_c, tickets_b = tickets_c,
        dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    end if;
  else
    v_opp := case when p_dj = s.dj_a then s.dj_b else s.dj_a end;
    v_opp_seed := case when p_dj = s.dj_a then s.seed_b else s.seed_a end;
    v_opp_tix := case when p_dj = s.dj_a then s.tickets_b else s.tickets_a end;
    if p_mode = 'through' then
      update public.challenger_battles
         set dj_a = v_opp, seed_a = v_opp_seed, tickets_a = v_opp_tix, dj_b = null, seed_b = null, tickets_b = 0,
             winner = v_opp, judge_scores = null
       where id = s.id;
    elsif p_mode = 'join' then
      select * into t from public.challenger_battles where id = p_target and season = p_season for update;
      if not found then raise exception 'That battle isn''t there any more. Reload the page.'; end if;
      if t.id = s.id then raise exception 'Pick a different battle.'; end if;
      if t.dj_b is null or t.dj_c is not null then raise exception 'Pick a head-to-head battle.'; end if;
      if t.winner is not null or t.published_at is not null or t.score_a is not null or t.score_b is not null then
        raise exception 'That battle already has judges'' scores or a result. Pick another.';
      end if;
      if t.event_id is not null and t.event_id is distinct from s.event_id then perform public.challenger_lock_night(t.event_id, p_season); end if;
      update public.challenger_battles set dj_c = v_opp, seed_c = v_opp_seed, tickets_c = v_opp_tix, judge_scores = null where id = t.id;
      delete from public.challenger_battles where id = s.id;
    else
      raise exception 'Choose what happens to their opponent.';
    end if;
  end if;

  update public.djs set status = 'eliminated' where id = p_dj and status = 'active';
  return jsonb_build_object('battle', s.id);
end;
$$;

revoke all on function public.challenger_no_show(integer, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.challenger_no_show(integer, uuid, text, uuid) to service_role;

-- Swaps carry each DJ's door tickets with them.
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
  tix_x integer;
  tix_y integer;
begin
  if p_dj_a is null or p_dj_b is null or p_dj_a = p_dj_b then
    raise exception 'Pick two different DJs.';
  end if;
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;

  select * into x from public.challenger_battles where season = p_season and p_dj_a in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'The first DJ isn''t in a Knockout battle.'; end if;
  select * into y from public.challenger_battles where season = p_season and p_dj_b in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'The second DJ isn''t in a Knockout battle.'; end if;
  if x.id = y.id then raise exception 'Those two are in the same battle already.'; end if;
  if x.dj_b is null or y.dj_b is null then raise exception 'One of those DJs is already straight through.'; end if;
  if x.winner is not null or y.winner is not null or x.published_at is not null or y.published_at is not null then
    raise exception 'One of those battles is already decided. Undo its result first.';
  end if;
  if x.score_a is not null or x.score_b is not null or x.score_c is not null
     or y.score_a is not null or y.score_b is not null or y.score_c is not null then
    raise exception 'One of those battles already has judges'' scores. Clear them first.';
  end if;
  if x.event_id is not null then perform public.challenger_lock_night(x.event_id, p_season); end if;
  if y.event_id is not null and y.event_id is distinct from x.event_id then perform public.challenger_lock_night(y.event_id, p_season); end if;
  if exists (select 1 from public.events e where e.id in (x.event_id, y.event_id) and e.results_published_at is not null) then
    raise exception 'That night''s results are published already.';
  end if;

  sx := case p_dj_a when x.dj_a then 'a' when x.dj_b then 'b' else 'c' end;
  sy := case p_dj_b when y.dj_a then 'a' when y.dj_b then 'b' else 'c' end;
  seed_x := case sx when 'a' then x.seed_a when 'b' then x.seed_b else x.seed_c end;
  seed_y := case sy when 'a' then y.seed_a when 'b' then y.seed_b else y.seed_c end;
  tix_x := case sx when 'a' then x.tickets_a when 'b' then x.tickets_b else x.tickets_c end;
  tix_y := case sy when 'a' then y.tickets_a when 'b' then y.tickets_b else y.tickets_c end;

  update public.challenger_battles set
    dj_a = case when sx = 'a' then p_dj_b else dj_a end, seed_a = case when sx = 'a' then seed_y else seed_a end,
    tickets_a = case when sx = 'a' then tix_y else tickets_a end,
    dj_b = case when sx = 'b' then p_dj_b else dj_b end, seed_b = case when sx = 'b' then seed_y else seed_b end,
    tickets_b = case when sx = 'b' then tix_y else tickets_b end,
    dj_c = case when sx = 'c' then p_dj_b else dj_c end, seed_c = case when sx = 'c' then seed_y else seed_c end,
    tickets_c = case when sx = 'c' then tix_y else tickets_c end,
    judge_scores = null
   where id = x.id;
  update public.challenger_battles set
    dj_a = case when sy = 'a' then p_dj_a else dj_a end, seed_a = case when sy = 'a' then seed_x else seed_a end,
    tickets_a = case when sy = 'a' then tix_x else tickets_a end,
    dj_b = case when sy = 'b' then p_dj_a else dj_b end, seed_b = case when sy = 'b' then seed_x else seed_b end,
    tickets_b = case when sy = 'b' then tix_x else tickets_b end,
    dj_c = case when sy = 'c' then p_dj_a else dj_c end, seed_c = case when sy = 'c' then seed_x else seed_c end,
    tickets_c = case when sy = 'c' then tix_x else tickets_c end,
    judge_scores = null
   where id = y.id;

  return jsonb_build_object('battle_a', x.id, 'battle_b', y.id);
end;
$$;
