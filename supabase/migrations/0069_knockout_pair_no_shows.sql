-- Knockouts on the night: two battles each missing a DJ become one.
--
-- Battle 1 is A vs B and B didn't show; battle 2 is C vs D and D didn't show.
-- The manager wants A vs C. Before this it took two steps (B out, A joins
-- battle 2 as a three-way; then D out). challenger_pair_no_shows does it in
-- one: B and D are out (eliminated), A and C battle in battle 1 (higher seed
-- first, door tickets with them), and battle 2 is removed.
--
-- Same rules as challenger_no_show: both battles head-to-head, no judges'
-- scores or result, the nights not published.

create or replace function public.challenger_pair_no_shows(p_season integer, p_out1 uuid, p_out2 uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  t public.challenger_battles;
  k1 uuid; k1_seed integer; k1_tix integer;
  k2 uuid; k2_seed integer; k2_tix integer;
begin
  if p_out1 = p_out2 then raise exception 'Pick two different DJs.'; end if;
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;

  select * into s from public.challenger_battles where season = p_season and p_out1 in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'That DJ isn''t in a Knockout battle.'; end if;
  select * into t from public.challenger_battles where season = p_season and p_out2 in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'The other DJ who didn''t show isn''t in a Knockout battle.'; end if;
  if s.id = t.id then raise exception 'Those two are in the same battle. Pick the no-show from a different battle.'; end if;
  if s.dj_b is null or t.dj_b is null or s.dj_c is not null or t.dj_c is not null then
    raise exception 'Both battles need to be head-to-heads (two DJs). For a three-way, use Didn''t show up.';
  end if;
  if s.winner is not null or s.published_at is not null or s.score_a is not null or s.score_b is not null
     or t.winner is not null or t.published_at is not null or t.score_a is not null or t.score_b is not null then
    raise exception 'One of those battles already has judges'' scores or a result. Clear them on Run the battles first.';
  end if;
  if s.event_id is not null then perform public.challenger_lock_night(s.event_id, p_season); end if;
  if t.event_id is not null and t.event_id is distinct from s.event_id then perform public.challenger_lock_night(t.event_id, p_season); end if;
  if exists (select 1 from public.events e where e.id in (s.event_id, t.event_id) and e.results_published_at is not null) then
    raise exception 'That night''s results are published already.';
  end if;

  if p_out1 = s.dj_a then k1 := s.dj_b; k1_seed := s.seed_b; k1_tix := s.tickets_b;
  else k1 := s.dj_a; k1_seed := s.seed_a; k1_tix := s.tickets_a; end if;
  if p_out2 = t.dj_a then k2 := t.dj_b; k2_seed := t.seed_b; k2_tix := t.tickets_b;
  else k2 := t.dj_a; k2_seed := t.seed_a; k2_tix := t.tickets_a; end if;

  delete from public.challenger_battles where id = t.id;
  if coalesce(k1_seed, 999) <= coalesce(k2_seed, 999) then
    update public.challenger_battles
       set dj_a = k1, seed_a = k1_seed, tickets_a = k1_tix, dj_b = k2, seed_b = k2_seed, tickets_b = k2_tix, judge_scores = null
     where id = s.id;
  else
    update public.challenger_battles
       set dj_a = k2, seed_a = k2_seed, tickets_a = k2_tix, dj_b = k1, seed_b = k1_seed, tickets_b = k1_tix, judge_scores = null
     where id = s.id;
  end if;

  update public.djs set status = 'eliminated' where id in (p_out1, p_out2) and status = 'active';
  return jsonb_build_object('battle', s.id, 'removed', t.id, 'pair', jsonb_build_array(k1, k2));
end;
$$;

revoke all on function public.challenger_pair_no_shows(integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.challenger_pair_no_shows(integer, uuid, uuid) to service_role;
