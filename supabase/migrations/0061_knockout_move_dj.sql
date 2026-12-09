-- Knockouts: move one DJ into another battle, which becomes a three-way.
--
-- challenger_move_dj(p_season, p_dj, p_target): the DJ leaves their battle
-- and joins p_target as its third DJ (keeping their seed). Their old battle
-- has to stay a battle, so they can only leave a three-way (it becomes a
-- head-to-head); to take someone out of a head-to-head, swap them instead.
-- The target can't already be a three-way. Neither battle can have started
-- (a winner, judges' scores, door tickets or a published night).
-- The DJs whose night or opponents change are emailed by the email run.

create or replace function public.challenger_move_dj(p_season integer, p_dj uuid, p_target uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  t public.challenger_battles;
  v_seed integer;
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
  if s.dj_c is null then
    raise exception 'Moving them would leave their opponent with nobody to battle. Swap them with another DJ instead.';
  end if;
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
  -- Out of the old three-way; the other two stay, higher seed first.
  if p_dj = s.dj_c then
    update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
  elsif p_dj = s.dj_b then
    update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
  else
    update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, dj_b = dj_c, seed_b = seed_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
  end if;
  -- Into the target as its third DJ.
  update public.challenger_battles set dj_c = p_dj, seed_c = v_seed, tickets_c = 0, judge_scores = null where id = t.id;
  return jsonb_build_object('from', s.id, 'to', t.id);
end;
$$;

revoke all on function public.challenger_move_dj(integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.challenger_move_dj(integer, uuid, uuid) to service_role;
