-- Knockout nights: a walk-in DJ takes a no-show's spot.
--
-- On the night, a DJ who never signed up (no account, nothing in the system)
-- turns up, and the manager puts them in the battle of someone who didn't
-- show. One step: the walk-in gets a DJ record (just a stage name), takes the
-- no-show's place in that battle (their seed, no door tickets yet), is checked
-- in, and the no-show is out (eliminated), as with "Didn't show up".
--
-- Same rules as challenger_no_show: not once the battle has judges' scores or
-- a result, nor once the night's results are published.

create or replace function public.challenger_walk_in(p_season integer, p_dj uuid, p_name text, p_by text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_base text;
  v_slug text;
  v_n integer := 1;
  v_new uuid;
begin
  if length(v_name) < 1 or length(v_name) > 60 then
    raise exception 'Type the walk-in DJ''s name (up to 60 characters).';
  end if;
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
  if exists (select 1 from public.djs d where d.season = p_season and d.status = 'active' and lower(d.stage_name) = lower(v_name)) then
    raise exception 'There''s already a DJ called "%" this season. If it''s them, use Swap or Reschedule instead; otherwise add something to the name.', v_name;
  end if;

  v_base := btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '-');
  if v_base = '' then v_base := 'walk-in'; end if;
  v_slug := v_base;
  while exists (select 1 from public.djs where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  insert into public.djs (slug, stage_name, season, status, entered_at)
  values (v_slug, v_name, p_season, 'active', now())
  returning id into v_new;

  if p_dj = s.dj_a then
    update public.challenger_battles set dj_a = v_new, tickets_a = 0, judge_scores = null where id = s.id;
  elsif p_dj = s.dj_b then
    update public.challenger_battles set dj_b = v_new, tickets_b = 0, judge_scores = null where id = s.id;
  else
    update public.challenger_battles set dj_c = v_new, tickets_c = 0, judge_scores = null where id = s.id;
  end if;

  update public.djs set status = 'eliminated' where id = p_dj and status = 'active';

  -- They're standing there: checked in for the night.
  if s.event_id is not null then
    insert into public.challenger_arrivals (season, event_id, dj_id, checked_in_by)
    values (p_season, s.event_id, v_new, p_by)
    on conflict (event_id, dj_id) do nothing;
  end if;

  return jsonb_build_object('battle', s.id, 'dj', v_new, 'slug', v_slug);
end;
$function$;

revoke all on function public.challenger_walk_in(integer, uuid, text, text) from public, anon, authenticated;
grant execute on function public.challenger_walk_in(integer, uuid, text, text) to service_role;
