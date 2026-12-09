-- Knockouts: a tie at the top is only ever settled by the judges' pick.
--
-- Before this, a winner decided on the scores alone (A 30, B 28) stayed the
-- winner when a corrected score or a late door ticket made it a tie (30 v 30),
-- and publish let it through because the winner was still "on top". Now each
-- battle remembers whether its winner was the judges' pick
-- (challenger_battles.winner_picked):
--
--   * challenger_set_result takes p_picked. A winner in a tie at the top is
--     refused unless it is the judges' pick.
--   * challenger_check_scores (run by publish) flags a battle tied at the top
--     whose winner wasn't picked, so publish refuses it until someone taps
--     the judges' pick.
--
-- Additive and safe to run twice.

alter table public.challenger_battles add column if not exists winner_picked boolean not null default false;

drop function if exists public.challenger_set_result(uuid, integer, uuid, numeric, numeric, numeric, jsonb);

create or replace function public.challenger_set_result(
  p_battle uuid,
  p_season integer,
  p_winner uuid,
  p_score_a numeric,
  p_score_b numeric,
  p_score_c numeric default null,
  p_judge_scores jsonb default null,
  p_picked boolean default false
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
  v_ta numeric;
  v_tb numeric;
  v_tc numeric;
  v_max numeric;
  v_at_top integer;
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
  if p_winner is not null and (p_score_a is null or p_score_b is null or (v_three and v_c is null)) then
    raise exception 'Type every DJ''s judges'' scores first: the winner is the top score.';
  end if;
  if p_winner is not null then
    v_ta := p_score_a + 2 * b.tickets_a;
    v_tb := p_score_b + 2 * b.tickets_b;
    v_tc := case when v_three then v_c + 2 * b.tickets_c else null end;
    v_max := greatest(v_ta, v_tb, coalesce(v_tc, v_ta));
    if (case when p_winner = b.dj_a then v_ta when p_winner = b.dj_b then v_tb else v_tc end) <> v_max then
      raise exception 'With door tickets added, another DJ has the top score (%).', v_max;
    end if;
    v_at_top := (v_ta = v_max)::int + (v_tb = v_max)::int + coalesce((v_tc = v_max)::int, 0);
    if v_at_top > 1 and not coalesce(p_picked, false) then
      raise exception 'Tied at %: tap the DJ the judges picked.', v_max;
    end if;
  end if;
  update public.challenger_battles
     set winner = p_winner, score_a = p_score_a, score_b = p_score_b, score_c = v_c,
         judge_scores = coalesce(p_judge_scores, judge_scores),
         winner_picked = (p_winner is not null and coalesce(p_picked, false))
   where id = b.id;
end;
$$;

-- Publish re-checks every decided battle: totals in, the winner still on top,
-- and a tie at the top settled by the judges' pick.
create or replace function public.challenger_check_scores(p_event uuid, p_season integer)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with p as (
    select b.position, b.dj_c, b.winner, b.winner_picked,
           da.stage_name as an, db.stage_name as bn, dc.stage_name as cn,
           (b.score_a is not null and b.score_b is not null and (b.dj_c is null or b.score_c is not null)) as totals,
           b.score_a + 2 * b.tickets_a as ta,
           b.score_b + 2 * b.tickets_b as tb,
           case when b.dj_c is not null then b.score_c + 2 * b.tickets_c end as tc,
           b.dj_a, b.dj_b
      from public.challenger_battles b
      join public.djs da on da.id = b.dj_a
      join public.djs db on db.id = b.dj_b
      left join public.djs dc on dc.id = b.dj_c
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null and b.winner is not null
  ), s as (
    select p.*,
           case when winner = dj_a then ta when winner = dj_b then tb else tc end as win_score,
           greatest(ta, tb, coalesce(tc, ta)) as top_score
      from p
  )
  select string_agg(an || ' vs ' || bn || coalesce(' vs ' || cn, ''), ', ' order by position)
    from s
   where not totals
      or win_score <> top_score
      or (not winner_picked
          and (ta = top_score)::int + (tb = top_score)::int + coalesce((tc = top_score)::int, 0) > 1);
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_set_result(uuid, integer, uuid, numeric, numeric, numeric, jsonb, boolean)',
    'public.challenger_check_scores(uuid, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
