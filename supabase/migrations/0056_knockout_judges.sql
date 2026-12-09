-- Knockout nights: a set number of judges, each scoring every DJ.
--
-- events.knockout_judges is how many judges score that Knockout night (3 when
-- unset), changed with + / - on Run the night. challenger_battles.judge_scores
-- keeps each judge's score for each DJ ({"a":[9,8,9],"b":[7,8,8],"c":[...]})
-- so one can be corrected later; score_a/b/c stay the totals everything else
-- reads. Judges' scores are now required to decide a battle: a DJ's points
-- are their judges' total plus 2 a door ticket, and the top score wins (a tie
-- at the top is the judges' pick).
--
-- Additive and safe to run twice.

alter table public.events add column if not exists knockout_judges smallint;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_knockout_judges') then
    alter table public.events add constraint events_knockout_judges check (knockout_judges is null or knockout_judges between 1 and 9);
  end if;
end $$;

alter table public.challenger_battles add column if not exists judge_scores jsonb;

/** How many judges score a Knockout night. Refused once its results are published. */
create or replace function public.challenger_set_judges(p_event uuid, p_season integer, p_judges integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  ev public.events;
begin
  if p_judges is null or p_judges < 1 or p_judges > 9 then
    raise exception 'A night has between 1 and 9 judges.';
  end if;
  ev := public.challenger_lock_night(p_event, p_season);
  if ev.results_published_at is not null then
    raise exception 'Tonight''s results are published. Undo the publish first to change the judges.';
  end if;
  update public.events set knockout_judges = p_judges where id = p_event;
  return p_judges;
end;
$$;

drop function if exists public.challenger_set_result(uuid, integer, uuid, numeric, numeric, numeric);

/**
 * The winner of one battle (null clears it), the judges' totals and, when
 * given, each judge's score. Totals are required to pick a winner. Each DJ's
 * points are their total plus 2 a door ticket; the winner has to have the
 * top points, and a tie at the top is the pick's.
 */
create or replace function public.challenger_set_result(
  p_battle uuid,
  p_season integer,
  p_winner uuid,
  p_score_a numeric,
  p_score_b numeric,
  p_score_c numeric default null,
  p_judge_scores jsonb default null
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
  end if;
  update public.challenger_battles
     set winner = p_winner, score_a = p_score_a, score_b = p_score_b, score_c = v_c,
         judge_scores = coalesce(p_judge_scores, judge_scores)
   where id = b.id;
end;
$$;

-- Publish re-checks every decided battle: totals in, and the winner still on top.
create or replace function public.challenger_check_scores(p_event uuid, p_season integer)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select b.position, da.stage_name as an, db.stage_name as bn, dc.stage_name as cn,
           (b.score_a is not null and b.score_b is not null and (b.dj_c is null or b.score_c is not null)) as totals,
           case when b.winner = b.dj_a then b.score_a + 2 * b.tickets_a
                when b.winner = b.dj_b then b.score_b + 2 * b.tickets_b
                else b.score_c + 2 * b.tickets_c end as win_score,
           greatest(b.score_a + 2 * b.tickets_a, b.score_b + 2 * b.tickets_b,
                    coalesce(b.score_c + 2 * b.tickets_c, b.score_a + 2 * b.tickets_a)) as top_score
      from public.challenger_battles b
      join public.djs da on da.id = b.dj_a
      join public.djs db on db.id = b.dj_b
      left join public.djs dc on dc.id = b.dj_c
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null and b.winner is not null
  )
  select string_agg(an || ' vs ' || bn || coalesce(' vs ' || cn, ''), ', ' order by position)
    from s
   where not totals or win_score <> top_score;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_set_judges(uuid, integer, integer)',
    'public.challenger_set_result(uuid, integer, uuid, numeric, numeric, numeric, jsonb)',
    'public.challenger_check_scores(uuid, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
