-- Knockouts: reschedule a DJ who can't make their night.
--
-- challenger_reschedule_dj(p_season, p_dj, p_target, p_fill, p_walkover):
-- the DJ joins p_target (a head-to-head on another night) as its third DJ,
-- keeping their seed, so it becomes a three-way. Their old battle:
--   * a three-way: the other two play head to head;
--   * a head-to-head: either p_fill (a DJ from a three-way) takes their place,
--     or, with p_walkover, their opponent goes straight through to the Quarter
--     Finals (the battle becomes a bye: one DJ, already the winner).
-- Nothing involved can have started (a winner, scores, tickets or a
-- published night). The DJs whose night or opponents change are emailed by
-- the email run; a walkover DJ gets "You're straight through".

create or replace function public.challenger_reschedule_dj(
  p_season integer,
  p_dj uuid,
  p_target uuid,
  p_fill uuid default null,
  p_walkover boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  t public.challenger_battles;
  f public.challenger_battles;
  v_seed integer;
  v_opp uuid;
  v_opp_seed integer;
  v_fill_seed integer;
begin
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;

  select * into s from public.challenger_battles where season = p_season and p_dj in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'That DJ isn''t in a Knockout battle.'; end if;
  select * into t from public.challenger_battles where id = p_target and season = p_season for update;
  if not found then raise exception 'That battle isn''t there any more. Reload the page.'; end if;
  if s.id = t.id then raise exception 'They''re already in that battle.'; end if;
  if t.dj_b is null then raise exception 'Pick a battle with two DJs in it.'; end if;
  if t.dj_c is not null then raise exception 'That battle is already a three-way. Pick a head-to-head.'; end if;
  if s.dj_b is null then raise exception 'That DJ has a bye: there''s no battle to reschedule.'; end if;

  if s.winner is not null or t.winner is not null or s.published_at is not null or t.published_at is not null
     or s.score_a is not null or s.score_b is not null or s.score_c is not null
     or t.score_a is not null or t.score_b is not null
     or s.tickets_a + s.tickets_b + s.tickets_c + t.tickets_a + t.tickets_b > 0 then
    raise exception 'One of those battles has started (scores, tickets or a result). Clear them first.';
  end if;
  if s.event_id is not null then perform public.challenger_lock_night(s.event_id, p_season); end if;
  if t.event_id is not null and t.event_id is distinct from s.event_id then perform public.challenger_lock_night(t.event_id, p_season); end if;
  if exists (select 1 from public.events e where e.id in (s.event_id, t.event_id) and e.results_published_at is not null) then
    raise exception 'That night''s results are published already.';
  end if;

  v_seed := case p_dj when s.dj_a then s.seed_a when s.dj_b then s.seed_b else s.seed_c end;

  if s.dj_c is not null then
    -- Out of a three-way: the other two stay, higher seed first.
    if p_dj = s.dj_c then
      update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    elsif p_dj = s.dj_b then
      update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    else
      update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    end if;
  else
    v_opp := case when p_dj = s.dj_a then s.dj_b else s.dj_a end;
    v_opp_seed := case when p_dj = s.dj_a then s.seed_b else s.seed_a end;
    if p_fill is not null then
      -- Someone from a three-way takes the spot.
      select * into f from public.challenger_battles where season = p_season and p_fill in (dj_a, dj_b, dj_c) for update;
      if not found then raise exception 'The DJ taking their place isn''t in a Knockout battle.'; end if;
      if f.dj_c is null then raise exception 'The DJ taking their place has to come from a three-way.'; end if;
      if f.id in (s.id, t.id) then raise exception 'Pick someone from a different battle to take their place.'; end if;
      if f.winner is not null or f.published_at is not null or f.score_a is not null or f.score_b is not null or f.score_c is not null
         or f.tickets_a + f.tickets_b + f.tickets_c > 0 then
        raise exception 'The three-way they''d come from has started. Pick someone else.';
      end if;
      if f.event_id is not null and f.event_id is distinct from s.event_id and f.event_id is distinct from t.event_id then
        perform public.challenger_lock_night(f.event_id, p_season);
      end if;
      v_fill_seed := case p_fill when f.dj_a then f.seed_a when f.dj_b then f.seed_b else f.seed_c end;
      if p_fill = f.dj_c then
        update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = f.id;
      elsif p_fill = f.dj_b then
        update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = f.id;
      else
        update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = f.id;
      end if;
      -- The higher seed first.
      if coalesce(v_opp_seed, 999) <= coalesce(v_fill_seed, 999) then
        update public.challenger_battles set dj_a = v_opp, seed_a = v_opp_seed, dj_b = p_fill, seed_b = v_fill_seed, judge_scores = null where id = s.id;
      else
        update public.challenger_battles set dj_a = p_fill, seed_a = v_fill_seed, dj_b = v_opp, seed_b = v_opp_seed, judge_scores = null where id = s.id;
      end if;
    elsif p_walkover then
      -- Their opponent goes straight through: the battle becomes a bye.
      update public.challenger_battles
         set dj_a = v_opp, seed_a = v_opp_seed, dj_b = null, seed_b = null, winner = v_opp, judge_scores = null
       where id = s.id;
    else
      raise exception 'Choose what happens to their opponent: someone takes their place, or the opponent goes straight through.';
    end if;
  end if;

  update public.challenger_battles set dj_c = p_dj, seed_c = v_seed, tickets_c = 0, judge_scores = null where id = t.id;
  return jsonb_build_object('from', s.id, 'to', t.id);
end;
$$;

revoke all on function public.challenger_reschedule_dj(integer, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.challenger_reschedule_dj(integer, uuid, uuid, uuid, boolean) to service_role;
