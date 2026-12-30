-- Judges' saves on Knockout nights (Season 2's one-battle stage, internally
-- "challenger").
--
-- On each Knockout night the judges can save up to 3 DJs who lost their
-- battle: a saved DJ stays in and goes through to the Quarter Finals with the
-- winners. The battle's result itself stands (the winner still won it).
-- Quarter and Semi Finals already have saves (season_rounds.saves_max); the
-- Final never does.
--
-- challenger_battles.saved lists the battle's saved losers. A save counts only
-- while that DJ is still in the battle and isn't its winner.
--
-- challenger_save_dj saves (or unsaves) one DJ on a night, under the same
-- locks as everything else here, before or after the night is published:
--   * before publish: it's only noted, and publish leaves them in;
--   * after publish: they're put back to what they were before publish, and
--     taken out of losers_prior, so an unpublish leaves them alone.
-- Unsaving after publish marks them out again, as publish would have.
--
-- challenger_publish_night is unchanged except that saved losers aren't
-- marked out, and they're counted with the winners in "through".
-- public_challenger_battles gains saved_ids (published only).

alter table public.challenger_battles add column if not exists saved uuid[] not null default '{}';

-- The saves that count on one battle: still in it, and not its winner.
create or replace function public.challenger_saves_of(b public.challenger_battles)
returns uuid[]
language sql
immutable
as $$
  select coalesce(array_agg(s), '{}')
    from unnest(b.saved) as s
   where b.winner is not null
     and s is distinct from b.winner
     and s in (b.dj_a, b.dj_b, b.dj_c);
$$;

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
  v_bad := public.challenger_check_scores(p_event, p_season);
  if v_bad is not null then
    raise exception 'Door tickets changed after these were decided. Check the totals and pick again: %.', v_bad;
  end if;

  perform 1 from public.djs d
    join (
      select l.dj_id
        from public.challenger_battles b
        cross join lateral unnest(array[b.dj_a, b.dj_b, b.dj_c]) as l(dj_id)
       where b.season = p_season and b.event_id = p_event and b.dj_b is not null
         and l.dj_id is not null and l.dj_id <> b.winner
    ) x on x.dj_id = d.id
     for update of d;

  -- Losers still active are marked out, except the judges' saves.
  update public.challenger_battles b
     set losers_prior = (
           select jsonb_object_agg(d.id::text, d.status::text)
             from unnest(array[b.dj_a, b.dj_b, b.dj_c]) as l(dj_id)
             join public.djs d on d.id = l.dj_id
            where l.dj_id <> b.winner and d.status = 'active'
              and not (l.dj_id = any(public.challenger_saves_of(b)))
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
  select coalesce(array_agg(x), '{}') into v_through
    from (
      select b.winner as x from public.challenger_battles b
       where b.season = p_season and b.event_id = p_event and b.dj_b is not null
      union all
      select s from public.challenger_battles b
       cross join lateral unnest(public.challenger_saves_of(b)) as s
       where b.season = p_season and b.event_id = p_event and b.dj_b is not null
    ) t;
  update public.events set results_published_at = v_now where id = p_event;

  return jsonb_build_object('eliminated', to_jsonb(v_out), 'through', to_jsonb(v_through), 'published_at', v_now);
end;
$$;

create or replace function public.challenger_save_dj(p_event uuid, p_season integer, p_dj uuid, p_save boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  ev public.events;
  b public.challenger_battles;
  d public.djs;
  v_used integer;
  v_max constant integer := 3;
  v_published boolean;
  v_prior text;
begin
  c := public.challenger_lock_season(p_season, true);
  ev := public.challenger_lock_night(p_event, p_season);
  v_published := ev.results_published_at is not null;

  select * into b from public.challenger_battles
   where season = p_season and event_id = p_event and dj_b is not null
     and p_dj in (dj_a, dj_b, dj_c)
     for update;
  if not found then
    raise exception 'That DJ isn''t in a battle on this night.';
  end if;
  select * into d from public.djs where id = p_dj for update;

  if p_save then
    if b.winner is null then
      raise exception 'Pick the winner of %''s battle first. Only a DJ who lost can be saved.', d.stage_name;
    end if;
    if b.winner = p_dj then
      raise exception '% won their battle, so they''re already through.', d.stage_name;
    end if;
    if p_dj = any(public.challenger_saves_of(b)) then
      return jsonb_build_object('saved', true, 'published', v_published, 'changed', false);
    end if;
    select count(*) into v_used
      from public.challenger_battles x
      cross join lateral unnest(public.challenger_saves_of(x)) as s
     where x.season = p_season and x.event_id = p_event and x.dj_b is not null;
    if v_used >= v_max then
      raise exception 'All % saves on this night are used. Unsave someone first.', v_max;
    end if;
    if v_published then
      if d.status = 'eliminated' and b.losers_prior ? p_dj::text then
        v_prior := b.losers_prior ->> p_dj::text;
      elsif d.status <> 'active' then
        raise exception '% is marked %, so they can''t be saved here.', d.stage_name, d.status;
      end if;
    elsif d.status <> 'active' then
      raise exception '% is marked %, so they can''t be saved here.', d.stage_name, d.status;
    end if;

    update public.challenger_battles
       set saved = array_append(array_remove(saved, p_dj), p_dj),
           losers_prior = case when v_prior is null then losers_prior else nullif(losers_prior - p_dj::text, '{}'::jsonb) end
     where id = b.id
    returning * into b;
    update public.challenger_battles
       set loser_prior_status = case when losers_prior is null then null else 'active' end
     where id = b.id;
    if v_prior is not null then
      update public.djs set status = v_prior::public.dj_status where id = p_dj;
    end if;
    return jsonb_build_object('saved', true, 'published', v_published, 'changed', true, 'back_in', v_prior is not null);
  end if;

  -- Unsave.
  if not (p_dj = any(b.saved)) then
    return jsonb_build_object('saved', false, 'published', v_published, 'changed', false);
  end if;
  update public.challenger_battles set saved = array_remove(saved, p_dj) where id = b.id;
  if v_published and b.winner is not null and b.winner <> p_dj and d.status = 'active' then
    update public.challenger_battles
       set losers_prior = coalesce(losers_prior, '{}'::jsonb) || jsonb_build_object(p_dj::text, 'active'),
           loser_prior_status = 'active'
     where id = b.id;
    update public.djs set status = 'eliminated' where id = p_dj;
    return jsonb_build_object('saved', false, 'published', v_published, 'changed', true, 'out_again', true);
  end if;
  return jsonb_build_object('saved', false, 'published', v_published, 'changed', true);
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_publish_night(uuid, integer)',
    'public.challenger_save_dj(uuid, integer, uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Pure, and the public view calls it, so anyone reading the view needs it.
grant execute on function public.challenger_saves_of(public.challenger_battles) to anon, authenticated, service_role;

-- The public view: unchanged, plus saved_ids once the battle is published.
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
  dc.default_photo_id as c_default_photo_id,
  case when b.published_at is not null then b.score_a end as score_a,
  case when b.published_at is not null then b.score_b end as score_b,
  case when b.published_at is not null then b.score_c end as score_c,
  case when b.published_at is not null then b.tickets_a end as tickets_a,
  case when b.published_at is not null then b.tickets_b end as tickets_b,
  case when b.published_at is not null and b.dj_c is not null then b.tickets_c end as tickets_c,
  case when b.published_at is not null then public.challenger_saves_of(b) else '{}'::uuid[] end as saved_ids
from public.challenger_seasons c
join public.challenger_battles b on b.season = c.season
left join public.events e on e.id = b.event_id
join public.djs da on da.id = b.dj_a
left join public.djs db on db.id = b.dj_b
left join public.djs dc on dc.id = b.dj_c
where c.confirmed_at is not null;

grant select on public.public_challenger_battles to anon, authenticated;

-- SaaS: ported from the Tavern site (its migration 0072). The functions above
-- were written as security definer, which skips the venue rule (0073); here
-- they run as the caller again, so a venue's publish touches only its own
-- battles. supabase/test/definer_functions.test.sql fails if any function
-- outside the short list below is ever left as security definer.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and p.proname not in ('is_admin', 'is_superadmin', 'dj_voting_open', 'billing_locked', 'call_hourly_check')
  loop
    execute format('alter function %s security invoker', f);
  end loop;
end $$;

-- The view above was rebuilt to read as its owner (security_invoker = false),
-- which skips the venue rule, and its join matches battles to seasons by
-- season number alone: two venues' Season 2s would mix. As the caller, each
-- venue sees only its own seasons and battles. And browsers read nothing
-- directly (0074), so its public grant goes.
alter view public.public_challenger_battles set (security_invoker = true);
revoke all on public.public_challenger_battles from anon, authenticated;
